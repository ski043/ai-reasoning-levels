// Pictures that do not move: images, and the small posters that stand in for videos that take long to arrive.
import type { Picture } from '@shared/render/index';
import { urls } from '../state/api';
import { isAway } from './segment-store';

const PARALLEL = 2;
const TRIES = 3;

interface Kept extends Picture { image: ImageBitmap; bytes: number }

/** Loads pictures by id. The same id always gives the same Picture object as long as it is kept. */
class StillStore {
  bytes = 0;
  #kept = new Map<string, Kept>();
  #loading = new Set<string>();
  #tries = new Map<string, number>();
  #wanted: string[] = [];

  /** `longest`: larger pictures are scaled down to that. */
  constructor(private readonly address: (id: string) => string, private readonly arrived: () => void, private readonly longest: number, private readonly limit: number) {}

  get(id: string): Picture | undefined {
    const hit = this.#kept.get(id);
    if (hit) { this.#kept.delete(id); this.#kept.set(id, hit); }
    return hit;
  }
  has(id: string): boolean { return this.#kept.has(id); }
  isLost(id: string): boolean { return (this.#tries.get(id) ?? 0) >= TRIES; }
  forgive(id: string): void { this.#tries.delete(id); }

  want(ids: string[]): void {
    this.#wanted = ids;
    for (const id of ids) {
      if (this.#loading.size >= PARALLEL) return;
      if (!this.#kept.has(id) && !this.#loading.has(id) && !this.isLost(id)) void this.#load(id);
    }
  }

  clear(): void { for (const k of this.#kept.values()) k.image.close(); this.#kept.clear(); this.bytes = 0; }

  async #load(id: string): Promise<void> {
    this.#loading.add(id);
    try {
      const res = await fetch(this.address(id));
      if (isAway(res.status)) throw new Error('The server is away');
      if (!res.ok) this.#tries.set(id, res.status < 500 ? TRIES : (this.#tries.get(id) ?? 0) + 1);
      else this.#keep(id, await this.#decode(await res.blob()).catch((e: unknown) => { this.#tries.set(id, TRIES); throw e; }));
    } catch (e) {
      // No answer: the server is away for a moment.
      if (!this.isLost(id)) await new Promise((r) => setTimeout(r, 700)); else console.warn(`Picture ${id} cannot be shown`, e);
    }
    this.#loading.delete(id);
    this.want(this.#wanted);
    this.arrived();
  }

  async #decode(file: Blob): Promise<ImageBitmap> {
    const full = await createImageBitmap(file), side = Math.max(full.width, full.height);
    if (side <= this.longest) return full;
    const k = this.longest / side;
    try { return await createImageBitmap(full, { resizeWidth: Math.round(full.width * k), resizeHeight: Math.round(full.height * k), resizeQuality: 'high' }); } finally { full.close(); }
  }

  #keep(id: string, image: ImageBitmap): void {
    const kept: Kept = { image, width: image.width, height: image.height, bytes: image.width * image.height * 4 };
    this.#kept.set(id, kept);
    this.#tries.delete(id);
    this.bytes += kept.bytes;
    for (const [old, k] of this.#kept) {
      if (this.bytes <= this.limit) break;
      if (old === id || this.#wanted.includes(old)) continue;
      this.#kept.delete(old);
      this.bytes -= k.bytes;
      k.image.close();
    }
  }
}

/** The posters and images of the server. */
export const imageStore = (arrived: () => void) => new StillStore(urls.image, arrived, 2560, 160 * 1024 * 1024);
export const posterStore = (arrived: () => void) => new StillStore(urls.poster, arrived, 640, 16 * 1024 * 1024);
