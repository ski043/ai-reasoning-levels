import { mkdirSync, openSync, fsyncSync, closeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = resolve(process.env.DATA_DIR || join(ROOT, 'data'));
export const MEDIA_DIR = join(DATA_DIR, 'media');
export const EXPORT_DIR = join(DATA_DIR, 'exports');
export const TMP_DIR = join(DATA_DIR, 'tmp');
export const PORT = Number(process.env.PORT || 3000);
export const MAX_UPLOAD = 2 * 1024 ** 3;

export function ensureDirs(): void {
  for (const d of [DATA_DIR, MEDIA_DIR, EXPORT_DIR, TMP_DIR]) mkdirSync(d, { recursive: true });
}

/** Flushes a file or directory to disk, so it survives a crash. */
export function fsyncPath(path: string): void {
  const fd = openSync(path, 'r');
  try { fsyncSync(fd); } finally { closeSync(fd); }
}
