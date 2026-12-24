import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
export const PORT = Number(process.env.PORT || 3000);
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const EXPORT_DIR = path.join(DATA_DIR, 'exports');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');
export const MODEL_DIR = path.join(ROOT, 'models');
export const FONT_DIR = path.join(ROOT, 'node_modules', '@expo-google-fonts');
export const MAX_UPLOAD = 2 * 1024 ** 3;
export const CPUS = Math.max(2, os.availableParallelism?.() ?? os.cpus().length);

export function ensureDirs(): void {
  for (const d of [DATA_DIR, MEDIA_DIR, EXPORT_DIR, TMP_DIR]) fs.mkdirSync(d, { recursive: true });
}

export const mediaDir = (id: string) => path.join(MEDIA_DIR, id);
export const mediaFile = (id: string, name: string) => path.join(MEDIA_DIR, id, name);
