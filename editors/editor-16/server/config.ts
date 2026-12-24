import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Works whether running from server/ or dist/server/
const projectRoot = fs.existsSync(path.resolve(__dirname, '../package.json'))
  ? path.resolve(__dirname, '..')
  : path.resolve(__dirname, '../..');

export const PORT = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.resolve(projectRoot, 'data'));

export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const CACHE_DIR = path.join(DATA_DIR, 'cache');
export const EXPORTS_DIR = path.join(DATA_DIR, 'exports');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');
export const DB_PATH = path.join(DATA_DIR, 'editor.sqlite');

export const CLIENT_DIST_DIR = path.join(projectRoot, 'dist', 'client');
export const FONTS_DIR = fs.existsSync(path.join(projectRoot, 'assets', 'fonts'))
  ? path.join(projectRoot, 'assets', 'fonts')
  : path.join(CLIENT_DIST_DIR, 'fonts');

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

export function ensureDataDirs(): void {
  for (const dir of [DATA_DIR, MEDIA_DIR, CACHE_DIR, EXPORTS_DIR, TMP_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
