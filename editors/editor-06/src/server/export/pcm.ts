// Reads decoded sound from the disk in pages, for the mixer.
import { closeSync, openSync, readSync } from 'node:fs';
import type { PcmReader } from '@shared/audio/index';

/** Samples in a page, and bytes of one stereo sample. */
const PAGE = 1 << 16, FRAME = 4;
const PAGES = 256;

export class PcmFiles implements PcmReader {
  readonly #files = new Map<string, number>();
  /** Used last at the end. */
  readonly #pages = new Map<string, Int16Array>();

  /** `paths`: s16le stereo files by media id. */
  constructor(private readonly paths: Record<string, string>) {}

  get(mediaId: string, start: number, count: number): Int16Array | null {
    if (!(mediaId in this.paths)) return null;
    const first = Math.floor(start / PAGE), at = start - first * PAGE;
    if (at + count <= PAGE) return this.#page(mediaId, first).subarray(at * 2, (at + count) * 2);
    const out = new Int16Array(count * 2);
    for (let done = 0; done < count;) {
      const n = Math.floor((start + done) / PAGE), from = start + done - n * PAGE, size = Math.min(PAGE - from, count - done);
      out.set(this.#page(mediaId, n).subarray(from * 2, (from + size) * 2), done * 2);
      done += size;
    }
    return out;
  }

  #page(mediaId: string, n: number): Int16Array {
    const key = `${mediaId} ${n}`;
    let page = this.#pages.get(key);
    if (page) this.#pages.delete(key); else page = this.#read(mediaId, n);
    this.#pages.set(key, page);
    if (this.#pages.size > PAGES) this.#pages.delete(this.#pages.keys().next().value!);
    return page;
  }

  /** What lies outside the file stays silent. */
  #read(mediaId: string, n: number): Int16Array {
    const page = new Int16Array(PAGE * 2);
    if (n < 0) return page;
    let file = this.#files.get(mediaId);
    if (file === undefined) this.#files.set(mediaId, file = openSync(this.paths[mediaId], 'r'));
    const bytes = new Uint8Array(page.buffer);
    for (let done = 0; done < bytes.length;) {
      const got = readSync(file, bytes, done, bytes.length - done, n * PAGE * FRAME + done);
      if (!got) break;
      done += got;
    }
    return page;
  }

  close(): void {
    for (const f of this.#files.values()) closeSync(f);
    this.#files.clear();
    this.#pages.clear();
  }
}
