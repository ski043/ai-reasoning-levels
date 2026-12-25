// Everything outside /api: the built web app from web/dist and the fonts.
import { existsSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { FONT_DIR, WEB_DIST } from './config.ts';
import { HttpError, notFound, sendFile } from './http.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.otf': 'font/otf', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
};

/** the file a request path means inside `root`, or null when it leads anywhere else */
function inside(root: string, relative: string): string | null {
  if (relative.includes('\0') || relative.includes('\\')) return null;
  const full = path.resolve(root, '.' + path.posix.normalize('/' + relative));
  return full === root || full.startsWith(root + path.sep) ? full : null;
}

const isFile = (file: string) => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

export async function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw notFound();
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw notFound();
  }

  if (decoded.startsWith('/fonts/')) {
    const name = decoded.slice('/fonts/'.length);
    const full = /^[\w-]+(\.[\w-]+)*$/.test(name) ? inside(FONT_DIR, name) : null;
    if (!full || !isFile(full)) throw notFound('There is no such font.');
    await sendFile(req, res, full, { type: TYPES[path.extname(full)] ?? 'application/octet-stream', cache: 'public, max-age=86400' });
    return;
  }

  const page = decoded === '/' || decoded === '/index.html';
  const full = inside(WEB_DIST, page ? 'index.html' : decoded);
  if (page && !existsSync(path.join(WEB_DIST, 'index.html'))) {
    throw new HttpError(503, 'The app has not been built yet. Run ./setup.sh, then start it again.');
  }
  if (!full || !isFile(full)) throw notFound('There is no such page.');
  // Vite puts a content hash into the names under assets/
  const cache = decoded.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
  await sendFile(req, res, full, { type: TYPES[path.extname(full).toLowerCase()] ?? 'application/octet-stream', cache });
}
