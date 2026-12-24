import { mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, import.meta.dirname.endsWith('dist/server') ? '../..' : '..');

export const config = {
  root,
  port: Number(process.env.PORT) || 3000,
  dataDir: path.resolve(process.env.DATA_DIR || path.join(root, 'data')),
  webDir: path.join(root, 'dist/web'),
  fontsDir: path.join(root, 'assets/fonts'),
  soundsDir: path.join(root, 'assets/sounds'),
  wasmDir: path.join(root, 'node_modules/canvaskit-wasm/bin'),
  cores: Math.max(2, os.availableParallelism()),
};

export const dirs = {
  media: path.join(config.dataDir, 'media'),
  uploads: path.join(config.dataDir, 'uploads'),
  /** Everything in here can be made again from the originals. */
  cache: path.join(config.dataDir, 'cache'),
  exports: path.join(config.dataDir, 'exports'),
  /** Small pictures of projects for the start screen. */
  covers: path.join(config.dataDir, 'covers'),
};

export function prepareDirs(): void {
  for (const dir of [config.dataDir, ...Object.values(dirs)]) mkdirSync(dir, { recursive: true });
}

const now = (): string => new Date().toLocaleTimeString('en-GB');
export const log = (...parts: unknown[]): void => console.log(now(), ...parts);
export const warn = (...parts: unknown[]): void => console.warn(now(), 'WARN', ...parts);
