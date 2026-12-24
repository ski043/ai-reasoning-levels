import { open } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { HttpError } from '../errors.ts';

export const FOREVER = 'private, max-age=31536000, immutable';

export function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const text = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': text.length, 'Cache-Control': 'no-store', ...headers });
  res.end(text);
}

export function sendError(res: ServerResponse, error: unknown): void {
  const known = error instanceof HttpError ? error : null;
  if (res.headersSent) {
    res.destroy();
    return;
  }
  sendJson(res, known?.status ?? 500, { error: known?.message ?? 'Something went wrong on the server. Please try again.', ...known?.extra });
}

export function sendEmpty(res: ServerResponse, status = 204): void {
  res.writeHead(status, { 'Cache-Control': 'no-store' });
  res.end();
}

export function sendBytes(res: ServerResponse, bytes: Buffer | Uint8Array, type: string, cache = 'no-store', headers: Record<string, string> = {}): void {
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.length, 'Cache-Control': cache, ...headers });
  res.end(bytes);
}

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml', wasm: 'application/wasm', ttf: 'font/ttf', woff2: 'font/woff2', ico: 'image/x-icon', txt: 'text/plain; charset=utf-8', map: 'application/json',
  webmanifest: 'application/manifest+json',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo', ts: 'video/mp2t', mts: 'video/mp2t', mpg: 'video/mpeg', mpeg: 'video/mpeg', ogv: 'video/ogg', flv: 'video/x-flv', wmv: 'video/x-ms-wmv', '3gp': 'video/3gpp',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', aif: 'audio/aiff', aiff: 'audio/aiff', wma: 'audio/x-ms-wma', caf: 'audio/x-caf',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff',
};
export const typeOf = (file: string): string => TYPES[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream';

/** "attachment" header that also works for names with umlauts and emoji. */
export function downloadAs(name: string): string {
  const plain = name.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '').trim() || 'video';
  return `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

interface Range {
  start: number;
  end: number;
}

/** Null: no (usable) range asked. "bad": the range lies outside the file. */
function parseRange(header: string | undefined, size: number): Range | null | 'bad' {
  const m = /^bytes=(\d*)-(\d*)$/.exec((header ?? '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) {
    const last = Number(m[2]);
    return last === 0 || size === 0 ? 'bad' : { start: Math.max(0, size - last), end: size - 1 };
  }
  const start = Number(m[1]);
  const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (m[2] && Number(m[2]) < start) return null;
  return start >= size ? 'bad' : { start, end };
}

export interface FileOptions {
  type?: string;
  cache?: string;
  headers?: Record<string, string>;
}

/** Sends a file, or the asked part of it. */
export async function sendFile(req: IncomingMessage, res: ServerResponse, file: string, options: FileOptions = {}): Promise<void> {
  // The file stays open, so it may be replaced or deleted while it is sent.
  const handle = await open(file).catch(() => null);
  const info = await handle?.stat();
  if (!handle || !info?.isFile()) {
    await handle?.close();
    throw new HttpError(404, 'This file does not exist.');
  }
  let streaming = false;
  try {
    const tag = `"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
    const headers: Record<string, string | number> = {
      'Content-Type': options.type ?? typeOf(file), 'Accept-Ranges': 'bytes', ETag: tag, 'Last-Modified': info.mtime.toUTCString(),
      'Cache-Control': options.cache ?? 'private, no-cache', ...options.headers,
    };
    if (!req.headers.range && (req.headers['if-none-match'] ?? '').split(',').some((t) => t.trim().replace(/^W\//, '') === tag)) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    const condition = req.headers['if-range'];
    const fresh = !condition || condition === tag || condition === info.mtime.toUTCString();
    const range = fresh ? parseRange(req.headers.range, info.size) : null;
    if (range === 'bad') {
      sendJson(res, 416, { error: 'This part lies outside the file.' }, { 'Content-Range': `bytes */${info.size}` });
      return;
    }
    const { start, end } = range ?? { start: 0, end: info.size - 1 };
    headers['Content-Length'] = Math.max(0, end - start + 1);
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD' || info.size === 0) {
      res.end();
      return;
    }
    // The reader often leaves early, for example when a player jumps, and sometimes even before this
    // point. Then the pipeline does not touch the file, so it is closed here in any case.
    const stream = handle.createReadStream({ start, end, highWaterMark: 1 << 18 });
    streaming = true;
    await pipeline(stream, res).catch(() => res.destroy());
    stream.destroy();
  } finally {
    if (!streaming) await handle.close();
  }
}

/** Reads a JSON body. An empty body gives undefined. */
export async function readJson(req: IncomingMessage, limit = 64 << 20): Promise<unknown> {
  const bytes = await readBody(req, limit);
  const text = bytes.toString('utf8').trim();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'The request is not valid JSON.');
  }
}

export async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size <= limit) parts.push(part);
  }
  if (size > limit) throw new HttpError(413, 'This request is too large.');
  return Buffer.concat(parts);
}
