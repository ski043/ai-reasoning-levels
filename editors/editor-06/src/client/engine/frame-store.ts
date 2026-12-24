// Decoded video frames as bitmaps. The ones used last are kept; the rest is given back to the graphics memory.
import type { Picture } from '@shared/render/index';

const LIMIT = 260 * 1024 * 1024;

interface Kept extends Picture { image: ImageBitmap; mediaId: string; frame: number; bytes: number }

export class FrameStore {
  bytes = 0;
  #byMedia = new Map<string, Map<number, Kept>>();
  /** Longest unused first. */
  #order = new Set<Kept>();

  constructor(private readonly limit = LIMIT) {}

  get size(): number { return this.#order.size; }
  has(mediaId: string, frame: number): boolean { return !!this.#byMedia.get(mediaId)?.has(frame); }

  /** Marks the frame as used. */
  get(mediaId: string, frame: number): Picture | undefined {
    const hit = this.#byMedia.get(mediaId)?.get(frame);
    if (hit) { this.#order.delete(hit); this.#order.add(hit); }
    return hit;
  }

  /** The frame closest to `frame` that is at most `reach` away. */
  nearest(mediaId: string, frame: number, reach: number): Picture | undefined {
    let best: Kept | undefined, distance = reach + 1;
    for (const k of this.#byMedia.get(mediaId)?.values() ?? []) {
      const d = Math.abs(k.frame - frame);
      if (d < distance) { best = k; distance = d; }
    }
    return best;
  }

  add(mediaId: string, frame: number, image: ImageBitmap): void {
    if (this.has(mediaId, frame)) { image.close(); return; }
    const kept: Kept = { image, width: image.width, height: image.height, mediaId, frame, bytes: image.width * image.height * 4 };
    let frames = this.#byMedia.get(mediaId);
    if (!frames) this.#byMedia.set(mediaId, (frames = new Map()));
    frames.set(frame, kept);
    this.#order.add(kept);
    this.bytes += kept.bytes;
    for (const old of this.#order) {
      if (this.bytes <= this.limit || old === kept) break;
      this.#drop(old);
    }
  }

  clear(): void { for (const k of [...this.#order]) this.#drop(k); }

  #drop(k: Kept): void {
    k.image.close();
    this.#order.delete(k);
    this.bytes -= k.bytes;
    const frames = this.#byMedia.get(k.mediaId)!;
    frames.delete(k.frame);
    if (!frames.size) this.#byMedia.delete(k.mediaId);
  }
}
