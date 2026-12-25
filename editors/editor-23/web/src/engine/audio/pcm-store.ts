// Decoded sound of the media files, fetched in blocks with range requests and kept in a
// least-recently-used cache with a memory limit. Used inside the mixing worker.
import type { PcmSource, SourceRange } from '../../../../shared/audio/types.ts';
import { SAMPLE_RATE } from '../../../../shared/types.ts';

/** samples per channel in one cached block (256 KB as s16 stereo) */
export const BLOCK = 1 << 16;
const BYTES_PER_SAMPLE = 4;
/** blocks per range request */
const RUN = 8;
const RETRY_MS = 1000;

export class PcmStore {
  private blocks = new Map<string, Int16Array>();
  private pending = new Map<string, Promise<void>>();
  private lengths = new Map<string, number>();
  private missing = new Map<string, number>(); // media id -> try again after
  private sources = new Map<string, PcmSource>();
  private bytes = 0;
  private limit: number;
  private base: string;
  /** called when a file that could not be read before can be read now */
  onRecovered: (() => void) | null = null;

  constructor(base: string, limitBytes = 256 * 1024 * 1024) {
    this.base = base;
    this.limit = limitBytes;
  }

  get size(): number {
    return this.bytes;
  }

  /** ids of files that could not be read and should be asked for again */
  waiting(): string[] {
    return [...this.missing.keys()];
  }

  /** forget that a file was missing, e.g. because it finished processing */
  retryNow(mediaId: string): void {
    this.missing.delete(mediaId);
  }

  private url(mediaId: string): string {
    return new URL(`/api/media/${encodeURIComponent(mediaId)}/audio`, this.base).href;
  }

  /** make sure the ranges are cached; false when some of them could not be read */
  async ensure(ranges: SourceRange[]): Promise<boolean> {
    const jobs: Promise<void>[] = [];
    const wanted: string[] = [];
    for (const { mediaId, from, to } of ranges) {
      const retry = this.missing.get(mediaId);
      if (retry !== undefined && performance.now() < retry) return this.ensureRest(ranges, mediaId);
      const length = this.lengths.get(mediaId) ?? Infinity;
      const first = Math.floor(Math.max(0, from) / BLOCK);
      const last = Math.ceil(Math.min(to, length) / BLOCK) - 1;
      let run = -1;
      for (let b = first; b <= last + 1; b++) {
        const key = `${mediaId}:${b}`;
        const need = b <= last && !this.blocks.has(key) && !this.pending.has(key);
        if (b <= last) wanted.push(key);
        if (need && run < 0) run = b;
        if (run >= 0 && (!need || b - run + 1 >= RUN)) {
          const end = need ? b + 1 : b;
          jobs.push(this.fetchRun(mediaId, run, end));
          run = -1;
        }
      }
    }
    for (const key of wanted) {
      const p = this.pending.get(key);
      if (p) jobs.push(p);
      else this.touch(key);
    }
    await Promise.all(jobs);
    return wanted.every((key) => this.blocks.has(key));
  }

  /** load what can be loaded when one file is known to be unavailable */
  private async ensureRest(ranges: SourceRange[], without: string): Promise<boolean> {
    await this.ensure(ranges.filter((r) => r.mediaId !== without));
    return false;
  }

  private touch(key: string): void {
    const block = this.blocks.get(key);
    if (!block) return;
    this.blocks.delete(key);
    this.blocks.set(key, block);
  }

  private fetchRun(mediaId: string, first: number, end: number): Promise<void> {
    const job = this.load(mediaId, first, end).finally(() => {
      for (let b = first; b < end; b++) this.pending.delete(`${mediaId}:${b}`);
    });
    for (let b = first; b < end; b++) this.pending.set(`${mediaId}:${b}`, job);
    return job;
  }

  private async load(mediaId: string, first: number, end: number): Promise<void> {
    try {
      const from = first * BLOCK * BYTES_PER_SAMPLE;
      const to = end * BLOCK * BYTES_PER_SAMPLE - 1;
      const res = await fetch(this.url(mediaId), { headers: { range: `bytes=${from}-${to}` }, signal: AbortSignal.timeout(10000) });
      const total = /\/(\d+)\s*$/.exec(res.headers.get('content-range') ?? '')?.[1];
      if (res.status === 416) {
        // the range starts past the end of the file: there is only silence there
        if (total) this.lengths.set(mediaId, Number(total) / BYTES_PER_SAMPLE);
        for (let b = first; b < end; b++) this.put(`${mediaId}:${b}`, new Int16Array(0));
        this.recovered(mediaId);
        return;
      }
      if (res.status !== 206 && res.status !== 200) throw new Error(`audio ${res.status}`);
      const data = await res.arrayBuffer();
      let start = first;
      if (res.status === 200) {
        start = 0;
        this.lengths.set(mediaId, Math.floor(data.byteLength / BYTES_PER_SAMPLE));
      } else if (total) this.lengths.set(mediaId, Number(total) / BYTES_PER_SAMPLE);
      const stop = res.status === 200 ? Math.max(end, Math.ceil(data.byteLength / (BLOCK * BYTES_PER_SAMPLE))) : end;
      for (let b = start; b < stop; b++) {
        const at = (b - start) * BLOCK * BYTES_PER_SAMPLE;
        const length = Math.max(0, Math.min(BLOCK * BYTES_PER_SAMPLE, data.byteLength - at));
        const block = length ? new Int16Array(data.slice(at, at + length - (length % BYTES_PER_SAMPLE))) : new Int16Array(0);
        this.put(`${mediaId}:${b}`, block);
      }
      this.recovered(mediaId);
    } catch {
      this.missing.set(mediaId, performance.now() + RETRY_MS);
    }
  }

  private recovered(mediaId: string): void {
    if (this.missing.delete(mediaId)) this.onRecovered?.();
  }

  private put(key: string, block: Int16Array): void {
    this.bytes += block.byteLength - (this.blocks.get(key)?.byteLength ?? 0);
    this.blocks.delete(key);
    this.blocks.set(key, block);
    for (const [old, data] of this.blocks) {
      if (this.bytes <= this.limit || old === key) break;
      this.blocks.delete(old);
      this.bytes -= data.byteLength;
    }
  }

  /** ask again for a missing file; resolves true when it can be read now */
  async probe(mediaId: string): Promise<boolean> {
    try {
      const res = await fetch(this.url(mediaId), { headers: { range: 'bytes=0-3' }, signal: AbortSignal.timeout(5000) });
      await res.arrayBuffer();
      if (res.status !== 206 && res.status !== 200 && res.status !== 416) return false;
      this.recovered(mediaId);
      return true;
    } catch {
      return false;
    }
  }

  /** drop everything about one file */
  forget(mediaId: string): void {
    for (const [key, data] of this.blocks) {
      if (!key.startsWith(`${mediaId}:`)) continue;
      this.blocks.delete(key);
      this.bytes -= data.byteLength;
    }
    this.lengths.delete(mediaId);
    this.missing.delete(mediaId);
  }

  /** the file as the mixer reads it; null while it is not available */
  source(mediaId: string, duration: number | null): PcmSource | null {
    if (this.missing.has(mediaId)) return null;
    let source = this.sources.get(mediaId);
    if (!source) {
      const store = this;
      source = {
        get length() {
          return store.lengths.get(mediaId) ?? Math.round((duration ?? 0) * SAMPLE_RATE);
        },
        read(start, count, l, r) {
          store.read(mediaId, start, count, l, r);
        },
      };
      this.sources.set(mediaId, source);
    }
    return source;
  }

  private read(mediaId: string, start: number, count: number, l: Float32Array, r: Float32Array): void {
    l.fill(0, 0, count);
    r.fill(0, 0, count);
    let at = Math.max(0, start);
    const end = start + count;
    while (at < end) {
      const b = Math.floor(at / BLOCK);
      const stop = Math.min(end, (b + 1) * BLOCK);
      const block = this.blocks.get(`${mediaId}:${b}`);
      if (block) {
        let j = (at - b * BLOCK) * 2;
        for (let i = at - start, n = stop - start; i < n && j < block.length; i++, j += 2) {
          l[i] = block[j] / 32768;
          r[i] = block[j + 1] / 32768;
        }
      }
      at = stop;
    }
  }
}
