import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// When bundled to dist/server/index.mjs, root is ../../
// When running from server/config.ts, root is ../
function resolveAppRoot(): string {
  const candidate1 = path.resolve(__dirname, '../..');
  if (fs.existsSync(path.join(candidate1, 'package.json'))) {
    return candidate1;
  }
  const candidate2 = path.resolve(__dirname, '..');
  if (fs.existsSync(path.join(candidate2, 'package.json'))) {
    return candidate2;
  }
  return process.cwd();
}

export const APP_ROOT = resolveAppRoot();
export const PUBLIC_DIR = path.join(APP_ROOT, 'dist', 'public');
export const FONTS_DIR = path.join(APP_ROOT, 'assets', 'fonts');

export const PORT = (() => {
  const raw = process.env.PORT;
  if (!raw) return 3000;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 3000;
})();

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(APP_ROOT, 'data'));
export const DB_PATH = path.join(DATA_DIR, 'editor.db');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const EXPORTS_DIR = path.join(DATA_DIR, 'exports');
export const CACHE_DIR = path.join(DATA_DIR, 'cache');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
export const EXPORT_CONCURRENCY = Math.max(2, Math.min(4, Math.floor(os.cpus().length / 2) || 2));

export function ensureDataDirectories(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  fs.mkdirSync(EXPORTS_DIR, { recursive: true });
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });
}
