// Finished chunks that a later export of the same project can use again. They are links to the files in the folder of an
// export, so they take no room of their own while that export runs. All of them may be deleted at any time.
import { link, mkdir, readdir, rm, stat, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { codeOf, isMissing, logError } from '../errors';

/** All of them together, in bytes. */
const LIMIT = 6e9;
/** So much is deleted in one go when the disk gets full. */
const DROP = 500e6;

export class SpareChunks {
  readonly #root: string;
  constructor(dataDir: string) { this.#root = join(dataDir, 'parts'); }

  #path(projectId: string, key: string): string { return join(this.#root, projectId, `${key}.mp4`); }

  /** Puts the chunk with that content at `to`. False when there is none. */
  async take(projectId: string, key: string, to: string): Promise<boolean> {
    const from = this.#path(projectId, key), now = new Date();
    try {
      // First, so that nobody deletes it in the meantime as the one that was not used for the longest time.
      await utimes(from, now, now);
      await link(from, to);
      return true;
    } catch (e) { return codeOf(e) === 'EEXIST'; }
  }

  /** Remembers a finished chunk. It replaces one with the same content, which may have been damaged. */
  async keep(projectId: string, key: string, file: string): Promise<void> {
    const to = this.#path(projectId, key);
    try {
      await mkdir(join(this.#root, projectId), { recursive: true });
      await rm(to, { force: true });
      await link(file, to);
    } catch { /* This kind of disk has no links, or the export is over already. The next one starts from the beginning. */ }
  }

  async forget(projectId: string): Promise<void> {
    await rm(join(this.#root, projectId), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch((e) => logError('deleting spare chunks', e));
  }

  /** Deletes what was not used for the longest time until the rest is small enough. */
  async trim(limit = LIMIT): Promise<void> {
    const files = await this.#files();
    let total = files.reduce((sum, f) => sum + f.size, 0);
    for (const f of files) {
      if (total <= limit) break;
      await rm(f.path, { force: true });
      total -= f.size;
    }
  }

  /** Makes room on the disk. False when there is nothing left that would. */
  async drop(): Promise<boolean> {
    let freed = 0;
    for (const f of await this.#alone()) {
      if (freed >= DROP) break;
      await rm(f.path, { force: true });
      freed += f.size;
    }
    return freed > 0;
  }

  /** The room that drop() can make. */
  async bytes(): Promise<number> { return (await this.#alone()).reduce((sum, f) => sum + f.size, 0); }

  /** The others belong to an export that is still running, so deleting them here makes no room. */
  async #alone() { return (await this.#files()).filter((f) => !f.shared); }

  /** The one that was not used for the longest time comes first. */
  async #files(): Promise<{ path: string; size: number; used: number; shared: boolean }[]> {
    const files = [];
    for (const path of await readdir(this.#root, { recursive: true }).catch((e) => { if (isMissing(e)) return []; throw e; })) {
      if (!path.endsWith('.mp4')) continue;
      const s = await stat(join(this.#root, path)).catch(() => null);
      if (s) files.push({ path: join(this.#root, path), size: s.size, used: s.mtimeMs, shared: s.nlink > 1 });
    }
    return files.sort((a, b) => a.used - b.used);
  }
}
