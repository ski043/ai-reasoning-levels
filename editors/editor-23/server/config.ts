// Process-wide paths and settings.
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

export const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
export const PORT = Number(process.env.PORT) || 3000;

export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const EXPORT_DIR = path.join(DATA_DIR, 'exports');
export const CACHE_DIR = path.join(DATA_DIR, 'cache');
/** fonts people upload; the bundled ones are in FONT_DIR */
export const USER_FONT_DIR = path.join(DATA_DIR, 'fonts');
export const DB_PATH = path.join(DATA_DIR, 'db.sqlite');

export const FONT_DIR = path.join(ROOT, 'assets', 'fonts');
export const MODEL_DIR = path.join(ROOT, 'models');
/** The built web app. WEB_DIST overrides it so a test can serve its own build. */
export const WEB_DIST = process.env.WEB_DIST ? path.resolve(process.env.WEB_DIST) : path.join(ROOT, 'web', 'dist');

export const MAX_UPLOAD_BYTES = 2 * 1024 ** 3;
export const CPUS = Math.max(2, os.availableParallelism());
