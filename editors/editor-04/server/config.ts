import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const PORT = Number(process.env.PORT || 3000)
export const DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'))
export const CORES = os.availableParallelism()

export const dirs = {
  media: path.join(DATA, 'media'),
  exports: path.join(DATA, 'exports'),
  luts: path.join(DATA, 'luts'),
  tmp: path.join(DATA, 'tmp'),
}
export const MAX_UPLOAD = 2 * 1024 ** 3 + 16 * 1024 ** 2
export const MODELS = path.join(ROOT, 'models')
export const FONT_DIR = path.join(ROOT, 'assets/fonts')
/** Frames in one piece of an export. A restart loses at most the pieces being made. */
export const PIECE_SECONDS = 4
/** How many pieces are rendered at the same time, for all exports together. */
export const RENDERERS = Math.max(1, Math.min(6, Math.floor(CORES / 2)))
