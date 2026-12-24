import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
export const PORT = Number(process.env.PORT || 3000);

export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const EXPORT_DIR = path.join(DATA_DIR, 'exports');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');
export const CACHE_DIR = path.join(DATA_DIR, 'cache');

export const WEB_DIR = path.join(ROOT, 'dist');
export const FONT_DIR = path.join(ROOT, 'assets', 'fonts');
export const MODEL_DIR = path.join(ROOT, 'models');

export const MAX_UPLOAD = 2 * 1024 ** 3;
