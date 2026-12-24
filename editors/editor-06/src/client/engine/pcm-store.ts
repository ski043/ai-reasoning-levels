// The sound of media files, loaded in blocks. Runs in the mixer worker.
import type { PcmNeed, PcmReader } from '@shared/audio/index';

/** Samples per block (2 s) and bytes per stereo sample. */
const BLOCK = 96_000, FRAME = 4;
const LIMIT = 64 * 1024 * 1024;
const PARALLEL = 3;
const TIMEOUT = 8000;
/** After this many errors a block stays silent for a while. */
const TRIES = 3, SILENCE_MS = 5000;

const address = (mediaId: string) => `/api/media/${encodeURIComponent(mediaId)}/audio`;

export class PcmStore implements PcmReader {
  #blocks = new Map<string, Int16Array>();
  #bytes = 0;
  #loading = new Map<string, Promise<void>>();
  #failed = new Map<string, { tries: number; until: number }>();
  /** Files whose sound is still being made on the server, or is not there at all. */
  #silent = new Set<string>();
  #scratch = new Int16Array(0);

  constructor(private readonly load: (mediaId: string, start: number, count: number) => Promise<Int16Array> = request) {}

  /** Files without sound for now. Taking one off the list makes it heard. */
  setSilent(mediaIds: Iterable<string>): void { this.#silent = new Set(mediaIds); }

  /** The result is only valid until the next call. */
  get(mediaId: string, start: number, count: number): Int16Array | null {
    if (this.#silent.has(mediaId)) return null;
    const first = Math.floor(start / BLOCK), last = Math.floor((start + count - 1) / BLOCK);
    if (first === last) {
      const at = (start - first * BLOCK) * 2;
      return this.#use(mediaId, first)?.subarray(at, at + count * 2) ?? null;
    }
    if (this.#scratch.length < count * 2) this.#scratch = new Int16Array(count * 2);
    const out = this.#scratch.subarray(0, count * 2).fill(0);
    for (let b = first; b <= last; b++) {
      const data = this.#use(mediaId, b), from = Math.max(start, b * BLOCK), to = Math.min(start + count, (b + 1) * BLOCK);
      if (data) out.set(data.subarray((from - b * BLOCK) * 2, (to - b * BLOCK) * 2), (from - start) * 2);
    }
    return out;
  }

  /** Loads what is missing. null when everything is there. */
  prepare(needs: PcmNeed[]): Promise<void> | null {
    const missing: Promise<void>[] = [];
    for (const { mediaId, start, count } of needs) {
      if (this.#silent.has(mediaId)) continue;
      for (let b = Math.floor(start / BLOCK); b * BLOCK < start + count; b++) {
        const key = `${mediaId}/${b}`, trouble = this.#failed.get(key);
        if (this.#blocks.has(key) || (trouble && trouble.tries >= TRIES && trouble.until > Date.now())) continue;
        missing.push(this.#loading.get(key) ?? this.#fetch(mediaId, b, key));
      }
    }
    return missing.length ? Promise.all(missing).then(() => {}) : null;
  }
  /** The same without waiting for it, as long as the connection has room. */
  prefetch(needs: PcmNeed[]): void { if (this.#loading.size < PARALLEL) void this.prepare(needs); }

  #use(mediaId: string, block: number): Int16Array | undefined {
    const key = `${mediaId}/${block}`, hit = this.#blocks.get(key);
    if (hit) { this.#blocks.delete(key); this.#blocks.set(key, hit); }
    return hit;
  }

  #fetch(mediaId: string, block: number, key: string): Promise<void> {
    const job = this.load(mediaId, block * BLOCK, BLOCK).then((data) => {
      this.#failed.delete(key);
      this.#blocks.set(key, data);
      this.#bytes += data.byteLength;
      for (const [old, d] of this.#blocks) {
        if (this.#bytes <= LIMIT || old === key) break;
        this.#blocks.delete(old);
        this.#bytes -= d.byteLength;
      }
    }, async () => {
      const tries = (this.#failed.get(key)?.tries ?? 0) % TRIES + 1;
      this.#failed.set(key, { tries, until: Date.now() + SILENCE_MS });
      if (tries < TRIES) await new Promise((r) => setTimeout(r, 150 * tries));
    }).finally(() => this.#loading.delete(key));
    this.#loading.set(key, job);
    return job;
  }
}

/** Always gives `count` samples; after the end of the file they are silence. */
async function request(mediaId: string, start: number, count: number): Promise<Int16Array> {
  const out = new Int16Array(count * 2);
  const res = await fetch(address(mediaId), { headers: { Range: `bytes=${start * FRAME}-${(start + count) * FRAME - 1}` }, signal: AbortSignal.timeout(TIMEOUT) });
  if (res.status === 416) return out;
  if (!res.ok) throw new Error(`Sound of ${mediaId}: ${res.status}`);
  let bytes = await res.arrayBuffer();
  if (res.status === 200) bytes = bytes.slice(start * FRAME, (start + count) * FRAME);
  out.set(new Int16Array(bytes, 0, Math.min(out.length, bytes.byteLength >> 1)));
  return out;
}
