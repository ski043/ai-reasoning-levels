// Compressed preview segments: loads what is wanted, most urgent first, and keeps what was used last.
import { urls } from '../state/api';
import { h264Setup, splitH264, splitJpeg } from './bitstream';

export type PreviewCodec = 'h264' | 'mjpeg';
export interface SegmentRef { mediaId: string; codec: PreviewCodec; n: number }
export interface Segment {
  frames: Uint8Array[];
  bytes: number;
  /** h264 only */
  setup: { codec: string; parameters: string } | null;
}

/** The browser allows six connections in all; the live events, sound and pictures of the interface need some too. */
const PARALLEL = 3;
const LIMIT = 200 * 1024 * 1024;
const TRIES = 3;

const keyOf = (r: SegmentRef) => `${r.mediaId}/${r.codec}/${r.n}`;

/** Nobody answered (0), or a proxy says that the server behind it does not: it is away for a moment. */
export const isAway = (status: number): boolean => status === 0 || (status >= 502 && status <= 504);

interface Trouble { tries: number; /** performance.now() of the next try; Infinity: it is of no use. */ again: number }

export class SegmentStore {
  bytes = 0;
  #kept = new Map<string, Segment>();
  #loading = new Map<string, AbortController>();
  #trouble = new Map<string, Trouble>();
  #wanted: SegmentRef[] = [];

  constructor(private readonly arrived: () => void, private readonly limit = LIMIT) {}

  get(ref: SegmentRef): Segment | undefined {
    const key = keyOf(ref), hit = this.#kept.get(key);
    if (hit) { this.#kept.delete(key); this.#kept.set(key, hit); }
    return hit;
  }
  /** The server cannot make this one. */
  isLost(ref: SegmentRef): boolean { return this.#trouble.get(keyOf(ref))?.again === Infinity; }

  /** Everything that is needed now, most urgent first. */
  want(refs: SegmentRef[]): void {
    this.#wanted = refs;
    this.#load();
  }

  /** The file changed, so what did not work may work now. */
  forgive(mediaId: string): void {
    for (const key of this.#trouble.keys()) if (key.startsWith(`${mediaId}/`)) this.#trouble.delete(key);
  }

  #load(): void {
    const now = performance.now();
    const open = this.#wanted.filter((r) => { const k = keyOf(r); return !this.#kept.has(k) && (this.#trouble.get(k)?.again ?? 0) <= now; });
    // Scrubbing leaves requests behind that nobody needs any more; they only go when their place is needed.
    const next = open.slice(0, PARALLEL).filter((r) => !this.#loading.has(keyOf(r)));
    const needed = new Set(open.map(keyOf));
    for (const [key, stop] of this.#loading) {
      if (this.#loading.size + next.length <= PARALLEL) break;
      if (!needed.has(key)) { stop.abort(); this.#loading.delete(key); }
    }
    for (const r of next) if (this.#loading.size < PARALLEL) void this.#fetch(r);
  }

  async #fetch(ref: SegmentRef): Promise<void> {
    const key = keyOf(ref), stop = new AbortController();
    this.#loading.set(key, stop);
    try {
      const res = await fetch(urls.segment(ref.mediaId, ref.codec, ref.n), { signal: stop.signal, priority: 'high' });
      if (!res.ok) { await res.body?.cancel(); this.#failed(key, res.status); } else {
        const data = new Uint8Array(await res.arrayBuffer());
        this.#keep(key, ref.codec === 'h264'
          ? { frames: splitH264(data), bytes: data.byteLength, setup: h264Setup(data) }
          : { frames: splitJpeg(data), bytes: data.byteLength, setup: null });
      }
    } catch {
      if (!stop.signal.aborted) this.#failed(key, 0);
    }
    if (this.#loading.get(key) === stop) this.#loading.delete(key);
    if (stop.signal.aborted) return;
    this.#load();
    this.arrived();
  }

  /** While the server is away, this is tried until it is back. */
  #failed(key: string, status: number): void {
    const tries = (this.#trouble.get(key)?.tries ?? 0) + (isAway(status) ? 0 : 1);
    const lost = (status >= 400 && status < 500) || tries >= TRIES;
    this.#trouble.set(key, { tries, again: lost ? Infinity : performance.now() + 700 });
    if (!lost) setTimeout(() => { this.#load(); this.arrived(); }, 750);
  }

  #keep(key: string, segment: Segment): void {
    this.#trouble.delete(key);
    this.#kept.set(key, segment);
    this.bytes += segment.bytes;
    const needed = new Set(this.#wanted.map(keyOf));
    for (const [old, s] of this.#kept) {
      if (this.bytes <= this.limit) break;
      if (needed.has(old)) continue;
      this.#kept.delete(old);
      this.bytes -= s.bytes;
    }
  }
}
