// Where things live. All data is under DATA_DIR; the app's own files are found
// relative to the built server bundle.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
/** The project folder (dist/server/ -> two levels up). */
export const APP_DIR = path.resolve(here, '..', '..');
export const WEB_DIR = path.join(APP_DIR, 'dist', 'web');
export const FONTS_DIR = path.join(APP_DIR, 'dist', 'fonts');
export const MODELS_DIR = path.join(APP_DIR, 'models');

export const PORT = Number(process.env.PORT || 3000);
export const HOST = process.env.HOST || '';
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(APP_DIR, 'data'));

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024;
export const CPUS = Math.max(1, os.availableParallelism?.() ?? os.cpus().length);

export const dirs = {
  media: path.join(DATA_DIR, 'media'),
  uploads: path.join(DATA_DIR, 'uploads'),
  exports: path.join(DATA_DIR, 'exports'),
  tmp: path.join(DATA_DIR, 'tmp'),
  luts: path.join(DATA_DIR, 'luts'),
};

export function ensureDirs(): void {
  for (const d of [DATA_DIR, ...Object.values(dirs)]) fs.mkdirSync(d, { recursive: true });
}

export const mediaDir = (id: string): string => path.join(dirs.media, id);
export const mediaFile = (id: string, name: string): string => path.join(dirs.media, id, name);
