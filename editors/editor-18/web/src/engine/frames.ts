/**
 * Frame-exact access to a video's preview stream with WebCodecs. The stream has a
 * key frame every few frames, so jumping anywhere only decodes a handful.
 */
interface Index { width: number; height: number; fps: number; offsets: number[]; keys: number[]; codec: string }

const indexes = new Map<string, Promise<Index>>();
function loadIndex(mediaId: string): Promise<Index> {
  let p = indexes.get(mediaId);
  if (!p) {
    p = fetch(`/api/media/${mediaId}/proxy.json`).then((r) => { if (!r.ok) throw new Error('not ready'); return r.json(); });
    p.catch(() => setTimeout(() => indexes.delete(mediaId), 1000));
    indexes.set(mediaId, p);
  }
  return p;
}

const BLOCK = 1 << 20;
const blocks = new Map<string, Uint8Array | Promise<Uint8Array>>();
let blockBytes = 0;

function block(mediaId: string, n: number): Uint8Array | Promise<Uint8Array> {
  const key = `${mediaId}:${n}`;
  const hit = blocks.get(key);
  if (hit) {
    if (hit instanceof Uint8Array) { blocks.delete(key); blocks.set(key, hit); }
    return hit;
  }
  const p = fetch(`/api/media/${mediaId}/proxy`, { headers: { range: `bytes=${n * BLOCK}-${(n + 1) * BLOCK - 1}` } })
    .then(async (r) => {
      if (!r.ok) throw new Error('range failed');
      const data = new Uint8Array(await r.arrayBuffer());
      blocks.set(key, data);
      blockBytes += data.length;
      for (const [k, v] of blocks) {
        if (blockBytes < 160 * BLOCK) break;
        if (v instanceof Uint8Array && k !== key) { blocks.delete(k); blockBytes -= v.length; }
      }
      return data;
    });
  p.catch(() => blocks.delete(key));
  blocks.set(key, p);
  return p;
}

async function bytes(mediaId: string, from: number, to: number): Promise<Uint8Array> {
  const out = new Uint8Array(to - from);
  for (let n = Math.floor(from / BLOCK); n * BLOCK < to; n++) {
    const data = await block(mediaId, n);
    const a = Math.max(from, n * BLOCK), b = Math.min(to, n * BLOCK + data.length);
    if (b > a) out.set(data.subarray(a - n * BLOCK, b - n * BLOCK), a - from);
  }
  return out;
}

const KEEP = 36;
const AHEAD = 10;

export class VideoSource {
  mediaId: string;
  lastUsed = 0;
  private frames = new Map<number, ImageBitmap>();
  private decoder: VideoDecoder | null = null;
  private index: Index | null = null;
  private target = 0;
  private fed = -1; // last frame given to the decoder, -1 = needs a key frame
  private running = false;
  private closed = false;
  private onFrame: () => void;
  private errors = 0;

  constructor(mediaId: string, onFrame: () => void) {
    this.mediaId = mediaId;
    this.onFrame = onFrame;
  }

  /** The frame at `index` if decoded. Otherwise starts decoding and returns a close earlier one. */
  get(index: number): { bitmap: ImageBitmap; index: number } | null {
    this.target = index;
    if (!this.frames.has(index) || (this.index && !this.frames.has(Math.min(index + 4, this.index.offsets.length - 2)))) void this.pump();
    const exact = this.frames.get(index);
    if (exact) return { bitmap: exact, index };
    let best = -1, later = -1;
    for (const k of this.frames.keys()) {
      if (k < index && k > best) best = k;
      if (k > index && (later < 0 || k < later)) later = k;
    }
    const pick = best >= 0 && index - best < 60 ? best : later >= 0 ? later : best;
    return pick >= 0 ? { bitmap: this.frames.get(pick)!, index: pick } : null;
  }

  private configure() {
    const idx = this.index!;
    this.decoder?.state !== 'closed' && this.decoder?.close();
    this.decoder = new VideoDecoder({
      output: (frame) => {
        const n = frame.timestamp;
        createImageBitmap(frame).then((bmp) => {
          if (this.closed) return bmp.close();
          this.frames.get(n)?.close();
          this.frames.set(n, bmp);
          this.evict();
          this.errors = 0;
          this.onFrame();
        }, () => {}).finally(() => frame.close());
      },
      error: (e) => { console.warn('decoder', e); this.fed = -1; this.decoder = null; this.errors++; },
    });
    this.decoder.configure({ codec: idx.codec, codedWidth: idx.width, codedHeight: idx.height, optimizeForLatency: true });
    this.fed = -1;
  }

  private evict() {
    if (this.frames.size <= KEEP) return;
    const far = [...this.frames.keys()].sort((a, b) => Math.abs(b - this.target) - Math.abs(a - this.target));
    for (const k of far.slice(0, this.frames.size - KEEP)) { this.frames.get(k)!.close(); this.frames.delete(k); }
  }

  private async pump() {
    if (this.running || this.closed || this.errors > 3) return;
    this.running = true;
    try {
      this.index ??= await loadIndex(this.mediaId);
      const count = this.index.offsets.length - 1;
      for (let guard = 0; guard < 500 && !this.closed; guard++) {
        const target = Math.min(this.target, count - 1);
        const goal = Math.min(count - 1, target + AHEAD);
        if (!this.decoder || this.decoder.state === 'closed') this.configure();
        let next = this.fed + 1;
        const haveTarget = this.frames.has(target);
        const key = this.keyBefore(target);
        // jump when the decoder is behind a key frame or already past a frame we no longer hold
        const restart = this.fed < 0 || (!haveTarget && (target <= this.fed - 6 || key > this.fed + 1));
        if (restart) {
          if (haveTarget) {
            let n = target;
            while (n < goal && this.frames.has(n + 1)) n++;
            if (n >= goal) break;
            next = this.keyBefore(n + 1);
          } else next = key;
        }
        if (!restart && next > goal) break;
        await this.feed(next);
        while (this.decoder && this.decoder.decodeQueueSize > 6) await new Promise((r) => setTimeout(r, 2));
      }
      // make the decoder hand out what it still holds
      const t = Math.min(this.target, count - 1);
      if (!this.frames.has(t) && this.fed >= t && this.decoder?.state === 'configured') {
        await new Promise((r) => setTimeout(r, 30));
        if (!this.frames.has(Math.min(this.target, count - 1))) {
          await this.decoder.flush().catch(() => {});
          this.fed = -1;
        }
      }
    } catch (e) {
      this.errors++;
      setTimeout(() => { this.errors = 0; this.onFrame(); }, 1000);
    } finally {
      this.running = false;
    }
  }

  private keyBefore(n: number): number {
    const keys = this.index!.keys;
    let lo = 0, hi = keys.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (keys[mid] <= n) lo = mid; else hi = mid - 1;
    }
    return keys[lo] ?? 0;
  }

  private async feed(n: number) {
    const idx = this.index!;
    const data = await bytes(this.mediaId, idx.offsets[n], idx.offsets[n + 1]);
    if (this.closed || !this.decoder || this.decoder.state !== 'configured') return;
    const isKey = this.keyBefore(n) === n;
    this.decoder.decode(new EncodedVideoChunk({ type: isKey ? 'key' : 'delta', timestamp: n, data }));
    this.fed = n;
  }

  close() {
    this.closed = true;
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    for (const f of this.frames.values()) f.close();
    this.frames.clear();
  }
}
