import type { MediaItem } from '../../../shared/model/types.ts';

/**
 * Loads the preview videos piece by piece. Every piece holds about two seconds
 * and can be decoded on its own. The most urgent ones are loaded first.
 */

export type Tier = 'hi' | 'lo' | 'jpeg';

export interface Piece {
  /** Compressed pictures, one after the other. */
  units: Uint8Array<ArrayBuffer>[];
  bytes: number;
  used: number;
  /** False while the server is still making it, and more pictures will come. */
  done: boolean;
}

const MOST_BYTES = 256 << 20;
/** A browser opens six connections to a server. One stays free for everything else. */
const AT_ONCE = 3;
const MOST_AT_ONCE = 5;

export const pieceKey = (media: string, tier: Tier, index: number): string => `${media}/${tier}/${index}`;

function parse(buffer: ArrayBuffer): Uint8Array<ArrayBuffer>[] {
  const view = new DataView(buffer);
  const count = view.getUint32(0, true);
  const units: Uint8Array<ArrayBuffer>[] = [];
  let at = 4 + count * 4;
  for (let i = 0; i < count; i++) {
    const size = view.getUint32(4 + i * 4, true);
    units.push(new Uint8Array(buffer, at, size));
    at += size;
  }
  return units;
}

/** Takes pictures out of a stream, each one with its size in front. */
class Unpacker {
  private rest = new Uint8Array(0);

  push(chunk: Uint8Array): Uint8Array<ArrayBuffer>[] {
    const all = new Uint8Array(this.rest.length + chunk.length);
    all.set(this.rest);
    all.set(chunk, this.rest.length);
    const view = new DataView(all.buffer);
    const units: Uint8Array<ArrayBuffer>[] = [];
    let at = 0;
    while (at + 4 <= all.length) {
      const size = view.getUint32(at, true);
      if (at + 4 + size > all.length) break;
      units.push(all.slice(at + 4, at + 4 + size));
      at += 4 + size;
    }
    this.rest = all.subarray(at);
    return units;
  }

  get empty(): boolean { return this.rest.length === 0; }
}

export class Pieces {
  private have = new Map<string, Piece>();
  private loading = new Map<string, AbortController>();
  private failed = new Map<string, { until: number; tries: number }>();
  /** Pieces the server had not made yet, and when it is worth asking again. */
  private absent = new Map<string, number>();
  private wishes = { main: new Set<string>(), aside: new Set<string>() };
  private bytes = 0;
  private clock = 0;
  private changed: () => void;

  constructor(changed: () => void) {
    this.changed = changed;
  }

  get(media: MediaItem, tier: Tier, index: number): Piece | null {
    const piece = this.have.get(pieceKey(media.id, tier, index));
    if (piece) piece.used = ++this.clock;
    return piece ?? null;
  }

  private put(key: string, piece: Piece, units: Uint8Array<ArrayBuffer>[], bytes: number): void {
    // Something that is still growing may have been pushed out meanwhile.
    if (this.have.get(key) !== piece) {
      this.drop(key);
      this.have.set(key, piece);
      this.bytes += piece.bytes;
    }
    piece.units.push(...units);
    piece.bytes += bytes;
    piece.used = ++this.clock;
    this.bytes += bytes;
    this.trim();
  }

  private drop(key: string): void {
    this.bytes -= this.have.get(key)?.bytes ?? 0;
    this.have.delete(key);
  }

  /**
   * Loads what is missing, in this order. Loads nobody asks for any more give way to it. Work on
   * the side (`aside`), like a picture for the cover, takes free places only and never cancels
   * anything. With `ready` the server only sends what it has, and does not start to make the rest. `extra` more are
   * loaded at once if several videos are shown together.
   */
  want(keys: readonly string[], { aside = false, ready = false, extra = 0 } = {}): void {
    this.wishes[aside ? 'aside' : 'main'] = new Set(keys);
    const now = performance.now();
    for (const key of new Set(keys)) {
      if (this.have.has(key) || this.loading.has(key) || (this.failed.get(key)?.until ?? 0) >= now) continue;
      if (ready && (this.absent.get(key) ?? 0) >= now) continue;
      if (this.loading.size >= Math.min(MOST_AT_ONCE, AT_ONCE + extra)) {
        const loading = [...this.loading.keys()].filter((k) => !this.wishes.main.has(k));
        const useless = aside ? undefined : loading.find((k) => !this.wishes.aside.has(k)) ?? loading[0];
        if (!useless) break;
        this.loading.get(useless)!.abort();
        this.loading.delete(useless);
      }
      void this.load(key, ready);
    }
  }

  /** Goes on with these pieces if they are on their way already, but asks for nothing new. */
  hold(keys: ReadonlySet<string>): void {
    this.wishes.main = new Set(keys);
    for (const [key, abort] of this.loading) {
      if (keys.has(key) || this.wishes.aside.has(key)) continue;
      abort.abort();
      this.loading.delete(key);
    }
  }

  private async load(key: string, ready: boolean): Promise<void> {
    const abort = new AbortController();
    this.loading.set(key, abort);
    const piece: Piece = { units: [], bytes: 0, used: 0, done: false };
    try {
      const [media, tier, index] = key.split('/');
      const res = await fetch(`/api/media/${media}/proxy/${tier}/${index}${ready ? '?ready' : '?live'}`, { signal: abort.signal, priority: 'high' } as RequestInit);
      if (!res.ok) throw new Error(String(res.status));
      if (res.headers.has('X-Live')) {
        // It is made right now. Every picture can be used as soon as it is here.
        const reader = res.body!.getReader();
        const unpacker = new Unpacker();
        for (let part = await reader.read(); !part.done; part = await reader.read()) {
          if (abort.signal.aborted) throw abort.signal.reason;
          const units = unpacker.push(part.value);
          if (units.length === 0) continue;
          this.put(key, piece, units, units.reduce((sum, u) => sum + u.length, 0));
          this.changed();
        }
        if (!unpacker.empty) throw new Error('incomplete');
        piece.done = true;
      } else {
        const buffer = await res.arrayBuffer();
        if (abort.signal.aborted) return;
        if (res.status === 204) this.absent.set(key, performance.now() + 2000);
        else {
          piece.done = true;
          this.put(key, piece, parse(buffer), buffer.byteLength);
        }
      }
      this.failed.delete(key);
    } catch {
      if (!piece.done && this.have.get(key) === piece) this.drop(key);
      if (abort.signal.aborted) return;
      const tries = (this.failed.get(key)?.tries ?? 0) + 1;
      this.failed.set(key, { tries, until: performance.now() + Math.min(20000, 500 * 2 ** tries) });
      setTimeout(this.changed, 500 * 2 ** Math.min(5, tries) + 20);
    } finally {
      if (this.loading.get(key) === abort) this.loading.delete(key);
    }
    this.changed();
  }

  private trim(): void {
    if (this.bytes <= MOST_BYTES) return;
    for (const [key] of [...this.have].sort((a, b) => a[1].used - b[1].used)) {
      if (this.bytes <= MOST_BYTES * 0.8) break;
      this.drop(key);
    }
  }

  get busy(): boolean {
    return this.loading.size > 0;
  }
}
