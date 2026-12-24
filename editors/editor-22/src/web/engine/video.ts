// Frame-accurate access to the preview proxies: each frame is fetched by byte
// range and decoded with WebCodecs, so jumping anywhere takes a fraction of a
// second and what is shown is exactly the frame the export would use.
import { urls } from '../api.ts';

export interface ProxyIndex {
  fps: number;
  width: number;
  height: number;
  alpha?: boolean;
  codec: string;
  description: string;
  offsets: number[];
  sizes: number[];
  keys: number[];
}

const BLOCK = 512 * 1024;
const MAX_BLOCK_BYTES = 160 * 1024 * 1024;

const blocks = new Map<string, Uint8Array>();
const pending = new Map<string, Promise<Uint8Array>>();
let blockBytes = 0;

function block(mediaId: string, n: number): Promise<Uint8Array> {
  const key = `${mediaId}|${n}`;
  const hit = blocks.get(key);
  if (hit) {
    blocks.delete(key);
    blocks.set(key, hit);
    return Promise.resolve(hit);
  }
  let p = pending.get(key);
  if (!p) {
    p = fetch(urls.proxy(mediaId), { headers: { Range: `bytes=${n * BLOCK}-${(n + 1) * BLOCK - 1}` } })
      .then(async (res) => {
        if (!res.ok) throw new Error(`proxy ${res.status}`);
        const data = new Uint8Array(await res.arrayBuffer());
        blocks.set(key, data);
        blockBytes += data.byteLength;
        for (const [k, v] of blocks) {
          if (blockBytes <= MAX_BLOCK_BYTES) break;
          blocks.delete(k);
          blockBytes -= v.byteLength;
        }
        return data;
      })
      .finally(() => pending.delete(key));
    pending.set(key, p);
  }
  return p;
}

async function sampleBytes(mediaId: string, offset: number, size: number): Promise<Uint8Array> {
  const first = Math.floor(offset / BLOCK);
  const last = Math.floor((offset + size - 1) / BLOCK);
  if (first === last) {
    const data = await block(mediaId, first);
    return data.subarray(offset - first * BLOCK, offset - first * BLOCK + size);
  }
  const out = new Uint8Array(size);
  for (let n = first; n <= last; n++) {
    const data = await block(mediaId, n);
    const start = Math.max(0, offset - n * BLOCK);
    const end = Math.min(data.length, offset + size - n * BLOCK);
    out.set(data.subarray(start, end), n * BLOCK + start - offset);
  }
  return out;
}

const indexes = new Map<string, Promise<ProxyIndex>>();

export function proxyIndex(mediaId: string): Promise<ProxyIndex> {
  let p = indexes.get(mediaId);
  if (!p) {
    p = fetch(urls.proxyIndex(mediaId)).then((r) => {
      if (!r.ok) throw new Error('not ready');
      return r.json() as Promise<ProxyIndex>;
    });
    p.catch(() => indexes.delete(mediaId));
    indexes.set(mediaId, p);
  }
  return p;
}

function bytesFromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface Picture {
  image: ImageBitmap;
  /** Index of the frame the picture shows. */
  frame: number;
}

/**
 * Decoder for one clip. Ask for a frame with want(); get() returns the closest
 * picture available right now, and onFrame fires when more arrive.
 */
export class VideoStream {
  readonly mediaId: string;
  index: ProxyIndex | null = null;
  private decoder: VideoDecoder | null = null;
  private frames = new Map<number, ImageBitmap>();
  /** Frames handed to the decoder but not yet turned into bitmaps. */
  private inFlight = new Set<number>();
  private fed = 0;
  private target = 0;
  private reversed = false;
  private generation = 0;
  private pumping = false;
  private closed = false;
  private failed = false;
  private hardware: HardwareAcceleration = 'no-preference';
  private onFrame: () => void;
  lastUsed = 0;

  constructor(mediaId: string, onFrame: () => void) {
    this.mediaId = mediaId;
    this.onFrame = onFrame;
    void proxyIndex(mediaId).then(
      (index) => {
        if (this.closed) return;
        this.index = index;
        this.configure();
        this.pump();
      },
      () => (this.failed = true),
    );
  }

  get broken(): boolean {
    return this.failed;
  }

  private configure(): void {
    const index = this.index!;
    this.decoder?.state !== 'closed' && this.decoder?.close();
    const generation = ++this.generation;
    this.decoder = new VideoDecoder({
      output: (frame) => this.output(frame, generation),
      error: () => {
        if (generation !== this.generation) return;
        // Some machines refuse hardware decoding of a stream: retry in software.
        if (this.hardware === 'no-preference') {
          this.hardware = 'prefer-software';
          this.reset(this.keyBefore(this.target));
        } else this.failed = true;
      },
    });
    this.decoder.configure({
      codec: index.codec,
      codedWidth: index.width,
      codedHeight: index.alpha ? index.height * 2 : index.height,
      description: bytesFromBase64(index.description),
      optimizeForLatency: true,
      hardwareAcceleration: this.hardware,
    });
  }

  private output(frame: VideoFrame, generation: number): void {
    const k = frame.timestamp;
    if (generation !== this.generation || k < this.target - this.keepBehind() || this.frames.has(k)) {
      this.inFlight.delete(k);
      frame.close();
      return;
    }
    createImageBitmap(frame).then(
      (bitmap) => {
        frame.close();
        this.inFlight.delete(k);
        if (generation !== this.generation || this.closed) {
          bitmap.close();
          return;
        }
        this.frames.set(k, bitmap);
        this.onFrame();
        this.pump();
      },
      () => {
        frame.close();
        this.inFlight.delete(k);
      },
    );
  }

  private keepBehind(): number {
    return this.reversed ? 40 : 3;
  }

  private keepAhead(): number {
    return this.reversed ? 0 : 10;
  }

  private keyBefore(k: number): number {
    const keys = this.index!.keys;
    let lo = 0;
    let hi = keys.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (keys[mid] <= k) lo = mid;
      else hi = mid - 1;
    }
    return keys[lo] ?? 0;
  }

  private dropFrames(): void {
    for (const b of this.frames.values()) b.close();
    this.frames.clear();
    this.inFlight.clear();
  }

  private reset(from: number): void {
    if (!this.index || this.closed) return;
    this.configure();
    this.inFlight.clear();
    this.fed = from;
    this.pump();
  }

  /** Makes sure frame `k` (and the ones after it) get decoded. */
  want(k: number, reversed = false): void {
    this.reversed = reversed;
    if (!this.index) {
      this.target = k;
      return;
    }
    k = Math.max(0, Math.min(k, this.index.offsets.length - 1));
    this.target = k;
    for (const [n, bitmap] of this.frames) {
      if (n < k - this.keepBehind() || n > k + 40) {
        bitmap.close();
        this.frames.delete(n);
      }
    }
    if (!this.frames.has(k) && !this.inFlight.has(k)) {
      const key = this.keyBefore(k);
      // Go back when the frame was passed; jump ahead when a later key frame is closer.
      if (k < this.fed || key > this.fed + 2) {
        if (k < this.fed) for (const [n, b] of this.frames) if (n > k) (b.close(), this.frames.delete(n));
        this.reset(key);
        return;
      }
    }
    this.pump();
  }

  private async pump(): Promise<void> {
    if (this.pumping || !this.index || this.closed || this.failed) return;
    this.pumping = true;
    try {
      const index = this.index;
      for (;;) {
        const decoder = this.decoder!;
        const generation = this.generation;
        const last = Math.min(index.offsets.length - 1, this.target + this.keepAhead() + 2);
        if (this.fed > last || this.closed) break;
        if (decoder.decodeQueueSize > 4 || this.inFlight.size > 14) {
          await new Promise((r) => setTimeout(r, 4));
          continue;
        }
        const i = this.fed;
        const data = await sampleBytes(this.mediaId, index.offsets[i], index.sizes[i]);
        if (generation !== this.generation || this.closed) continue;
        if (i !== this.fed) continue;
        this.fed++;
        const isKey = this.keyBefore(i) === i;
        // Frames before the target are only needed to build later ones.
        this.inFlight.add(i);
        this.decoder!.decode(new EncodedVideoChunk({ type: isKey ? 'key' : 'delta', timestamp: i, data }));
        if (this.fed > last && this.fed >= index.offsets.length) await this.decoder!.flush().catch(() => {});
      }
    } catch {
      // The proxy could not be fetched; try again on the next request.
    } finally {
      this.pumping = false;
    }
  }

  /** The picture for frame `k`, or the closest earlier (else later) one. */
  get(k: number): Picture | null {
    if (this.index) k = Math.max(0, Math.min(k, this.index.offsets.length - 1));
    const exact = this.frames.get(k);
    if (exact) return { image: exact, frame: k };
    let best = -1;
    for (const n of this.frames.keys()) {
      if (best < 0) best = n;
      else if (n <= k && (best > k || n > best)) best = n;
      else if (n > k && best > k && n < best) best = n;
    }
    return best < 0 ? null : { image: this.frames.get(best)!, frame: best };
  }

  /** True once frame `k` itself is available. */
  has(k: number): boolean {
    if (!this.index) return false;
    return this.frames.has(Math.max(0, Math.min(k, this.index.offsets.length - 1)));
  }

  close(): void {
    this.closed = true;
    this.generation++;
    this.dropFrames();
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
  }
}
