// The built editor and the bundled fonts.
import { existsSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError, isMissing } from './errors';
import { contentType, sendFile } from './http';

/** The folder with package.json, wherever the bundle was started from. */
export const appRoot = (() => {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(dir, 'package.json')) && dirname(dir) !== dir) dir = dirname(dir);
  return dir;
})();

const NOT_THERE = 'There is nothing at this address.';
/** With these two the page may use shared memory between threads. Everything it loads comes from here anyway. */
const ISOLATION = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

async function sendFrom(req: IncomingMessage, res: ServerResponse, folder: string, parts: string[], cache: 'forever' | 'check') {
  // Names only, so an address can never lead out of the folder.
  if (!parts.length || parts.some((p) => !p || p.startsWith('.') || /[/\\\0]/.test(p))) throw new HttpError(404, NOT_THERE);
  try {
    await sendFile(req, res, join(folder, ...parts), { type: contentType(extname(parts.at(-1)!).slice(1)), cache, headers: ISOLATION });
  } catch (e) {
    if (isMissing(e) || (e as NodeJS.ErrnoException).code === 'ENOTDIR') throw new HttpError(404, NOT_THERE);
    throw e;
  }
}

export const sendFont = (req: IncomingMessage, res: ServerResponse, name: string) => sendFrom(req, res, join(appRoot, 'assets/fonts'), [name], 'forever');

export async function sendEditor(req: IncomingMessage, res: ServerResponse, parts: string[]) {
  const folder = join(appRoot, 'dist/client');
  if (parts.length) return sendFrom(req, res, folder, parts, parts[0] === 'assets' ? 'forever' : 'check');
  try { await sendFrom(req, res, folder, ['index.html'], 'check'); } catch (e) {
    if (e instanceof HttpError) throw new HttpError(404, 'The editor has not been built yet. Run ./setup.sh first.');
    throw e;
  }
}
