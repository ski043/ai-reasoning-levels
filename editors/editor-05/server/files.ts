import { existsSync } from 'node:fs';
import { open, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';

/** Makes sure a file or folder entry is on the disk, not only in memory. */
export async function flush(target: string): Promise<void> {
  const handle = await open(target, 'r');
  try { await handle.sync(); } catch { /* some systems cannot do this for folders */ } finally { await handle.close(); }
}

/** Moves a finished file to its place, so it exists completely or not at all. */
export async function commitFile(temp: string, target: string): Promise<void> {
  await flush(temp);
  await rename(temp, target);
  await flush(path.dirname(target));
}

export const removeQuietly = async (target: string): Promise<void> => {
  if (existsSync(target)) await rm(target, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
};

export const listDir = async (dir: string): Promise<string[]> => readdir(dir).catch(() => []);
