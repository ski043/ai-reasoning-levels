// Files are written under tmp/, flushed, then renamed into place, so a file under its final name is always complete.
import { access, mkdir, open, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { isMissing, logError } from './errors';

/** What people delete can be brought back for at least this long, in ms. */
export const KEEP_DELETED = 24 * 3_600_000;

/** `m3f9…`: 64 random bits, safe in paths, URLs and selectors. */
export const newId = (prefix: string) => prefix + randomBytes(8).toString('hex');

export const exists = (path: string) => access(path).then(() => true, () => false);

/** The room a folder takes on the disk. */
export async function bytesIn(folder: string): Promise<number> {
  let sum = 0;
  for (const name of await readdir(folder, { recursive: true }).catch(() => [])) sum += await stat(join(folder, name)).then((s) => s.blocks * 512, () => 0);
  return sum;
}

export async function syncPath(path: string) {
  const f = await open(path, 'r');
  try { await f.sync(); } finally { await f.close(); }
}

export class TempFiles {
  constructor(readonly folder: string) {}
  path(name: string) { return join(this.folder, `${randomBytes(6).toString('hex')}-${name}`); }
  /** Empties the folder: whatever a killed server left behind. */
  async clean() {
    // A helper of the killed server may still be writing, so the old folder is moved away first and deleted in peace.
    const parent = dirname(this.folder), old = `${basename(this.folder)}-old-`;
    await rename(this.folder, `${join(parent, old)}${randomBytes(6).toString('hex')}`).catch((e) => { if (!isMissing(e)) throw e; });
    await mkdir(this.folder, { recursive: true });
    for (const name of await readdir(parent)) {
      if (name.startsWith(old)) rm(join(parent, name), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch((e) => logError('cleaning up', e));
    }
  }
  async write(data: Uint8Array, path: string) {
    const tmp = this.path('data');
    try { await writeFile(tmp, data, { flush: true }); await mkdir(dirname(path), { recursive: true }); await rename(tmp, path); } catch (e) { await rm(tmp, { force: true }); throw e; }
  }
}
