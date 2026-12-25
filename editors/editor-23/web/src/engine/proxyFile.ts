// The preview file of one video: its frame index and its bytes, fetched in blocks with
// range requests. All readers of the same file share one ProxyFile and one byte budget.
import { api } from '../api.ts';
import type { FrameIndex } from '../../../server/types.ts';

const BLOCK = 384 * 1024;
const BUDGET = 192 * 1024 * 1024;

/** blocks of every proxy file, least recently used first */
const blocks = new Map<string, Uint8Array>();
let held = 0;

function store(key: string, data: Uint8Array) {
  const old = blocks.get(key);
  if (old) held -= old.length;
  blocks.delete(key);
  blocks.set(key, data);
  held += data.length;
  for (const [k, v] of blocks) {
    if (held <= BUDGET) break;
    if (k === key) continue;
    blocks.delete(k);
    held -= v.length;
  }
}

function lookup(key: string): Uint8Array | undefined {
  const v = blocks.get(key);
  if (v) {
    blocks.delete(key);
    blocks.set(key, v);
  }
  return v;
}

/** the preview file does not hold what its index promises; asking again will not help */
export class BrokenProxy extends Error {}

/** 'missing': not made yet (try again later); 'failed': this browser cannot use it */
export type ProxyState = 'loading' | 'ready' | 'missing' | 'failed';

export class ProxyFile {
  readonly mediaId: string;
  state: ProxyState = 'loading';
  /** when a 'missing' index may be asked for again (performance.now) */
  retryAt = 0;
  frames = 0;
  config: VideoDecoderConfig | null = null;
  private index: FrameIndex | null = null;
  private keyFlags = new Uint8Array(0);
  private loading = new Map<number, Promise<void>>();
  private abort = new AbortController();
  private changed: () => void;

  constructor(mediaId: string, changed: () => void) {
    this.mediaId = mediaId;
    this.changed = changed;
    void this.open();
  }

  async open(): Promise<void> {
    this.state = 'loading';
    try {
      const res = await fetch(api.mediaUrl(this.mediaId, 'index'), { signal: this.abort.signal });
      if (!res.ok) throw new Error(`index ${res.status}`);
      const index = (await res.json()) as FrameIndex;
      if (!index.frames || index.offsets.length < index.frames || index.sizes.length < index.frames) throw new Error('empty index');
      const config: VideoDecoderConfig = {
        codec: index.codec,
        description: Uint8Array.from(atob(index.description), (c) => c.charCodeAt(0)),
        codedWidth: index.width,
        codedHeight: index.height,
        optimizeForLatency: true,
      };
      const support = await VideoDecoder.isConfigSupported(config);
      if (!support.supported) {
        this.state = 'failed';
      } else {
        this.index = index;
        this.config = config;
        this.frames = index.frames;
        this.keyFlags = new Uint8Array(index.frames);
        for (const k of index.keys) if (k < index.frames) this.keyFlags[k] = 1;
        this.keyFlags[0] = 1;
        this.state = 'ready';
      }
    } catch (e) {
      if (this.abort.signal.aborted) return;
      console.warn(`preview index of ${this.mediaId} not available`, e);
      this.state = 'missing';
      this.retryAt = performance.now() + 2000;
    }
    this.changed();
  }

  fail() {
    if (this.state === 'failed') return;
    this.state = 'failed';
    this.changed();
  }

  isKey(i: number): boolean {
    return this.keyFlags[i] === 1;
  }

  /** the key frame decoding of frame `i` has to start at */
  keyBefore(i: number): number {
    let k = Math.max(0, Math.min(this.frames - 1, i));
    while (k > 0 && !this.keyFlags[k]) k--;
    return k;
  }

  /** the encoded bytes of one frame when they are in memory */
  sample(i: number): Uint8Array | null {
    const index = this.index!;
    const from = index.offsets[i], to = from + index.sizes[i];
    const first = Math.floor(from / BLOCK), last = Math.floor((to - 1) / BLOCK);
    if (first === last) {
      const block = lookup(`${this.mediaId}:${first}`);
      if (!block || block.length < to - first * BLOCK) return null;
      return block.subarray(from - first * BLOCK, to - first * BLOCK);
    }
    const out = new Uint8Array(to - from);
    for (let b = first; b <= last; b++) {
      const block = lookup(`${this.mediaId}:${b}`);
      const start = Math.max(from, b * BLOCK), end = Math.min(to, (b + 1) * BLOCK);
      if (!block || block.length < end - b * BLOCK) return null;
      out.set(block.subarray(start - b * BLOCK, end - b * BLOCK), start - from);
    }
    return out;
  }

  /** forget what was fetched for a frame, so it is asked for again */
  forget(i: number) {
    const index = this.index!;
    for (let b = Math.floor(index.offsets[i] / BLOCK); b <= Math.floor((index.offsets[i] + index.sizes[i] - 1) / BLOCK); b++) {
      const key = `${this.mediaId}:${b}`;
      held -= blocks.get(key)?.length ?? 0;
      blocks.delete(key);
    }
  }

  /** fetch the blocks that hold frames from..to (inclusive) */
  load(from: number, to: number): Promise<void> {
    const index = this.index!;
    const first = Math.floor(index.offsets[from] / BLOCK);
    const last = Math.floor((index.offsets[to] + index.sizes[to] - 1) / BLOCK);
    const waits: Promise<void>[] = [];
    let run = -1;
    const fetchRun = (end: number) => {
      if (run < 0) return;
      const start = run;
      run = -1;
      const p = this.fetchBlocks(start, end).finally(() => {
        for (let b = start; b <= end; b++) this.loading.delete(b);
      });
      for (let b = start; b <= end; b++) this.loading.set(b, p);
      waits.push(p);
    };
    for (let b = first; b <= last; b++) {
      const pending = this.loading.get(b);
      if (pending || blocks.has(`${this.mediaId}:${b}`)) {
        fetchRun(b - 1);
        if (pending) waits.push(pending);
      } else if (run < 0) run = b;
    }
    fetchRun(last);
    return Promise.all(waits).then(() => {});
  }

  private async fetchBlocks(first: number, last: number): Promise<void> {
    const start = first * BLOCK;
    const res = await fetch(api.mediaUrl(this.mediaId, 'proxy'), {
      headers: { Range: `bytes=${start}-${(last + 1) * BLOCK - 1}` },
      signal: this.abort.signal,
    });
    if (res.status === 404 || res.status === 416) throw new BrokenProxy(`preview ${res.status}`);
    if (!res.ok) throw new Error(`preview ${res.status}`);
    let data = new Uint8Array(await res.arrayBuffer());
    // a server that ignores Range sends the whole file
    if (res.status === 200) data = data.subarray(start, (last + 1) * BLOCK);
    for (let b = first; b <= last; b++) {
      const part = data.slice((b - first) * BLOCK, (b - first + 1) * BLOCK);
      if (part.length) store(`${this.mediaId}:${b}`, part);
    }
  }

  dispose() {
    this.abort.abort();
    for (const [k, v] of blocks) {
      if (k.startsWith(`${this.mediaId}:`)) {
        blocks.delete(k);
        held -= v.length;
      }
    }
  }
}
