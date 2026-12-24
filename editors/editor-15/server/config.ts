import fs from 'node:fs';
import path from 'node:path';

export const PORT = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
export const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');
export const EXPORTS_DIR = path.join(DATA_DIR, 'exports');
export const SNAPSHOTS_DIR = path.join(EXPORTS_DIR, 'snapshots');
export const CACHE_DIR = path.join(DATA_DIR, 'cache');
export const THUMBS_DIR = path.join(CACHE_DIR, 'thumbs');
export const WAVEFORMS_DIR = path.join(CACHE_DIR, 'waveforms');
export const DB_PATH = path.join(DATA_DIR, 'editor.db');
export const CLIENT_DIST_DIR = path.resolve(process.cwd(), 'dist', 'client');

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

export function ensureDataDirs(): void {
  for (const dir of [
    DATA_DIR,
    MEDIA_DIR,
    TMP_DIR,
    EXPORTS_DIR,
    SNAPSHOTS_DIR,
    CACHE_DIR,
    THUMBS_DIR,
    WAVEFORMS_DIR,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
