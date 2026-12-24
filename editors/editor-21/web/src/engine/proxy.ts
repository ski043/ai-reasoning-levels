// Access to a video's preview proxy: the frame index and the bytes, fetched in blocks as needed.
// The proxy can be played while the server is still making it.

export interface ProxyInfo {
  codec: string;
  width: number;
  height: number;
  fps: [number, number];
  frames: number;
  complete: boolean;
}

const BLOCK = 1 << 19;
const MAX_BLOCKS = 96;

export class ProxyStream {
  info: ProxyInfo | null = null;
  failed = false;
  private offsets: number[] = [0];
  private keys: number[] = [];
  private blocks = new Map<number, Uint8Array>();
  private pending = new Map<number, Promise<void>>();
  private indexing: Promise<void> | null = null;
  private indexedAt = 0;
  private id: string;

  constructor(id: string) {
    this.id = id;
  }

  /** Frames that can be read now. */
  get available(): number {
    return this.offsets.length - 1;
  }

  /** Fetch or refresh the index. Cheap to call often. */
  refresh(): Promise<void> {
    if (this.info?.complete || this.failed) return Promise.resolve();
    this.indexing ??= (async () => {
      const wait = this.indexedAt + 400 - performance.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      try {
        const res = await fetch(`/api/media/${this.id}/index?from=${this.available}`);
        if (res.status === 404) this.failed = true;
        const data = await res.json();
        if (data.pending) this.failed = data.failed;
        else if (res.ok) {
          const from: number = data.from;
          this.offsets.length = from;
          for (const o of data.offsets) this.offsets.push(o);
          for (const k of data.keys) if (!this.keys.length || k > this.keys[this.keys.length - 1]!) this.keys.push(k);
          this.info = { codec: data.codec, width: data.width, height: data.height, fps: data.fps, frames: data.frames, complete: data.complete };
        }
      } catch {
        // Try again on the next call.
      }
      this.indexedAt = performance.now();
      this.indexing = null;
    })();
    return this.indexing;
  }

  isKey(n: number): boolean {
    return this.keyBefore(n) === n;
  }

  /** The last key frame at or before n. */
  keyBefore(n: number): number {
    const k = this.keys;
    let lo = 0;
    let hi = k.length - 1;
    let found = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (k[mid]! <= n) (found = k[mid]!), (lo = mid + 1);
      else hi = mid - 1;
    }
    return found;
  }

  /** The encoded frame n if its bytes are here, else null (and they are requested). */
  chunk(n: number): Uint8Array | null {
    const from = this.offsets[n];
    const to = this.offsets[n + 1];
    if (from === undefined || to === undefined) return null;
    const first = Math.floor(from / BLOCK);
    const last = Math.floor((to - 1) / BLOCK);
    let ready = true;
    for (let b = first; b <= last; b++) {
      const block = this.blocks.get(b);
      if (!block || block.length < Math.min(BLOCK, to - b * BLOCK)) {
        ready = false;
        void this.fetchBlock(b);
      }
    }
    if (!ready) return null;
    // Read a little ahead.
    if (to % BLOCK > BLOCK * 0.6 && this.offsets[this.available]! > (last + 1) * BLOCK && !this.blocks.has(last + 1)) void this.fetchBlock(last + 1);
    if (first === last) {
      const block = this.blocks.get(first)!;
      return block.subarray(from - first * BLOCK, to - first * BLOCK);
    }
    const out = new Uint8Array(to - from);
    for (let b = first; b <= last; b++) {
      const block = this.blocks.get(b)!;
      const start = Math.max(from, b * BLOCK);
      const end = Math.min(to, (b + 1) * BLOCK);
      out.set(block.subarray(start - b * BLOCK, end - b * BLOCK), start - from);
    }
    return out;
  }

  /** Resolves when something new has arrived that may make chunk(n) work. */
  wait(n: number): Promise<unknown> {
    if (n >= this.available) return this.refresh();
    const from = this.offsets[n]!;
    const to = this.offsets[n + 1]!;
    const wanted: Promise<void>[] = [];
    for (let b = Math.floor(from / BLOCK); b <= Math.floor((to - 1) / BLOCK); b++) wanted.push(this.fetchBlock(b));
    return Promise.all(wanted);
  }

  private fetchBlock(b: number): Promise<void> {
    let p = this.pending.get(b);
    if (p) return p;
    const have = this.blocks.get(b);
    if (have && have.length === BLOCK) return Promise.resolve();
    p = (async () => {
      try {
        const res = await fetch(`/api/media/${this.id}/proxy`, { headers: { range: `bytes=${b * BLOCK}-${(b + 1) * BLOCK - 1}` } });
        if (res.status === 206) {
          this.blocks.delete(b);
          this.blocks.set(b, new Uint8Array(await res.arrayBuffer()));
          while (this.blocks.size > MAX_BLOCKS) this.blocks.delete(this.blocks.keys().next().value!);
        } else await new Promise((r) => setTimeout(r, 300));
      } catch {
        await new Promise((r) => setTimeout(r, 500));
      }
      this.pending.delete(b);
    })();
    this.pending.set(b, p);
    return p;
  }
}

const streams = new Map<string, ProxyStream>();

export function proxyFor(mediaId: string): ProxyStream {
  let s = streams.get(mediaId);
  if (!s) {
    s = new ProxyStream(mediaId);
    streams.set(mediaId, s);
  }
  return s;
}

export function forgetProxy(mediaId: string): void {
  streams.delete(mediaId);
}
