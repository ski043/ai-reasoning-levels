import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = resolve(process.env.DATA_DIR || join(ROOT, 'data'));
export const MEDIA = join(DATA, 'media');
export const EXPORTS = join(DATA, 'exports');
export const TMP = join(DATA, 'tmp');
export const MODELS = join(ROOT, 'models');
export const PORT = Number(process.env.PORT || 3000);
export const MAX_UPLOAD = 2 * 1024 ** 3 + 16 * 1024 ** 2;

export function makeDirs() {
  for (const d of [DATA, MEDIA, EXPORTS, TMP]) mkdirSync(d, { recursive: true });
}
