import fs from 'node:fs';
import path from 'node:path';

export const PORT = Number(process.env.PORT || 3000);
export const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');

export const PATHS = {
  dataDir: DATA_DIR,
  dbPath: path.join(DATA_DIR, 'editor.db'),
  mediaDir: path.join(DATA_DIR, 'media'),
  exportsDir: path.join(DATA_DIR, 'exports'),
  cacheDir: path.join(DATA_DIR, 'cache'),
  tmpDir: path.join(DATA_DIR, 'tmp'),
};

export function ensureDataDirs(): void {
  for (const dir of [
    PATHS.dataDir,
    PATHS.mediaDir,
    PATHS.exportsDir,
    PATHS.cacheDir,
    PATHS.tmpDir,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
