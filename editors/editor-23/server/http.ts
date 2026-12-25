// Small HTTP helpers: errors, JSON in and out, and files with range requests.
import { open } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';

/** an error whose message is meant for the person using the app */
export class HttpError extends Error {
  status: number;
  headers: Record<string, string>;
  constructor(status: number, message: string, headers: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

export const badRequest = (message: string) => new HttpError(400, message);
export const notFound = (message = 'That does not exist.') => new HttpError(404, message);
export const conflict = (message: string) => new HttpError(409, message);

export function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  if (res.headersSent || res.destroyed) return;
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(data.length),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  res.end(res.req.method === 'HEAD' ? undefined : data);
}

export function sendEmpty(res: ServerResponse, status = 204): void {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { 'cache-control': 'no-store' });
  res.end();
}

/**
 * Answer before the request body has been read (a refused upload). The answer is complete for
 * the client, but the response is only ended once the rest of the body has been thrown away:
 * ending it earlier would reset the connection under a client that is still sending.
 */
export function refuse(req: IncomingMessage, res: ServerResponse, status: number, message: string): void {
  if (res.headersSent || res.destroyed) return;
  const data = Buffer.from(JSON.stringify({ error: message }));
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(data.length),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    connection: 'close',
  });
  res.write(data);
  // a client that sends forever does not get to keep the connection
  const timer = setTimeout(() => req.socket.destroy(), 15000);
  timer.unref();
  const finish = () => {
    clearTimeout(timer);
    res.end();
  };
  req.on('error', () => {});
  if (req.complete) finish();
  else {
    req.once('end', finish);
    req.once('close', finish);
    req.resume();
  }
}

export function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const tooBig = new HttpError(413, 'The request body is too large.', { connection: 'close' });
    if (Number(req.headers['content-length'] ?? 0) > limit) {
      req.resume();
      reject(tooBig);
      return;
    }
    const parts: Buffer[] = [];
    let size = 0;
    req.on('data', (d: Buffer) => {
      size += d.length;
      if (size > limit) {
        parts.length = 0;
        reject(tooBig);
      } else parts.push(d);
    });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
    req.on('close', () => {
      if (!req.complete) reject(new HttpError(400, 'The request was interrupted.'));
    });
  });
}

/** the parsed JSON body; `optional` allows an empty one and returns undefined */
export async function readJson(req: IncomingMessage, o: { limit?: number; optional?: boolean } = {}): Promise<unknown> {
  const body = await readBody(req, o.limit ?? 32 * 1024 * 1024);
  const text = body.toString('utf8').replace(/^\uFEFF/, '');
  if (!text.trim()) {
    if (o.optional) return undefined;
    throw badRequest('The request body is missing. Send JSON.');
  }
  try {
    return JSON.parse(text);
  } catch {
    throw badRequest('The request body is not valid JSON.');
  }
}

export function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

type Range = { start: number; end: number } | 'unsatisfiable' | null;

/** a single byte range; null means "send the whole file" (no header, or one we ignore) */
export function parseRange(header: string | undefined, size: number): Range {
  const m = header?.match(/^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/i);
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    const n = Number(m[2]);
    if (n === 0 || size === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(m[1]);
  const last = m[2] === '' ? Infinity : Number(m[2]);
  if (last < start) return null;
  if (start >= size) return 'unsatisfiable';
  return { start, end: Math.min(last, size - 1) };
}

export interface FileOptions {
  type: string;
  /** Cache-Control value */
  cache?: string;
  /** suggested file name; `attachment` makes the browser save it */
  filename?: string;
  attachment?: boolean;
}

function contentDisposition(name: string, attachment: boolean): string {
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const utf8 = encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `${attachment ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

/** GET or HEAD of a file, with a single byte range, ETag and 304 */
export async function sendFile(req: IncomingMessage, res: ServerResponse, file: string, o: FileOptions): Promise<void> {
  let handle;
  try {
    handle = await open(file, 'r');
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'EISDIR' || code === 'ENAMETOOLONG') throw notFound('That file does not exist.');
    throw e;
  }
  let streaming = false;
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw notFound('That file does not exist.');
    const size = stat.size;
    const etag = `"${size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`;
    const headers: Record<string, string> = {
      'content-type': o.type,
      'accept-ranges': 'bytes',
      etag,
      'last-modified': stat.mtime.toUTCString(),
      'cache-control': o.cache ?? 'no-cache',
      'x-content-type-options': 'nosniff',
    };
    if (o.filename !== undefined) headers['content-disposition'] = contentDisposition(o.filename, !!o.attachment);
    if (res.destroyed) return;
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    const ifRange = req.headers['if-range'];
    // Range only means something for GET
    let range: Range = req.method === 'GET' && (!ifRange || ifRange === etag) ? parseRange(req.headers.range, size) : null;
    if (range === 'unsatisfiable') {
      sendJson(res, 416, { error: 'That part of the file does not exist.' }, { 'content-range': `bytes */${size}`, 'accept-ranges': 'bytes' });
      return;
    }
    const status = range ? 206 : 200;
    if (range) headers['content-range'] = `bytes ${range.start}-${range.end}/${size}`;
    range ??= { start: 0, end: size - 1 };
    const length = size === 0 ? 0 : range.end - range.start + 1;
    headers['content-length'] = String(length);
    res.writeHead(status, headers);
    if (req.method === 'HEAD' || length === 0) {
      res.end();
      return;
    }
    streaming = true;
    const stream = handle.createReadStream({ start: range.start, end: range.end, highWaterMark: 256 * 1024 });
    // a client that goes away mid-download is normal (seeking does it all the time)
    await pipeline(stream, res).catch(() => {});
  } finally {
    if (!streaming) await handle.close().catch(() => {});
  }
}
