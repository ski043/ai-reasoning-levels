// Plain HTTP helpers: JSON in and out, errors, and files with range requests.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { open } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import type { Duplex } from 'node:stream';
import { codeOf, DISK_FULL, HttpError, isAbort, isDiskFull, isMissing, logError } from './errors';

export const JSON_LIMIT = 32 * 1024 * 1024;

export function sendJson(res: ServerResponse, status: number, body: unknown) { sendText(res, status, JSON.stringify(body)); }

export function sendText(res: ServerResponse, status: number, json: string, headers: Record<string, string> = {}) {
  const body = Buffer.from(json);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

/** Turns anything thrown into a response. Never throws. */
export function sendError(req: IncomingMessage, res: ServerResponse, e: unknown) {
  if (isAbort(e) || res.destroyed) { res.destroy(); return; }
  let status = 500, message = 'Something went wrong on the server. Please try again.';
  if (e instanceof HttpError) ({ status, message } = e);
  else if (isDiskFull(e)) { status = 507; message = DISK_FULL; }
  else logError(`${req.method} ${req.url}`, e);
  if (res.headersSent) { res.destroy(); return; }
  if (unread(req) < SMALL) {
    // The rest of the body has to go, or the next request on this connection would wait behind it.
    req.resume();
    sendText(res, status, JSON.stringify({ error: message }));
    return;
  }
  // A big body is still on its way. Answer now and let the client read it before the connection closes: closing
  // while data is arriving would make the answer disappear.
  const body = Buffer.from(JSON.stringify({ error: message }));
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', Connection: 'close' });
  res.write(body);
  const close = () => { clearTimeout(timer); res.end(); req.socket.destroySoon(); };
  const timer = setTimeout(close, LINGER);
  req.once('end', close);
  req.once('error', close);
  let seen = 0;
  req.on('data', (b: Buffer) => { seen += b.length; if (seen > LINGER_BYTES) close(); });
  req.resume();
}

/** Answers what is not even a complete HTTP request, which otherwise gets an empty 400. */
export function answerBrokenRequest(e: NodeJS.ErrnoException, socket: Duplex) {
  if (codeOf(e) === 'ECONNRESET' || !socket.writable) { socket.destroy(); return; }
  const [status, message] = BROKEN[codeOf(e) ?? ''] ?? ['400 Bad Request', 'This is not a valid HTTP request.'];
  const body = JSON.stringify({ error: message });
  socket.end(`HTTP/1.1 ${status}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`);
}
const BROKEN: Record<string, [status: string, message: string]> = {
  HPE_INVALID_URL: ['400 Bad Request', 'This address contains characters that must be percent-encoded, for example %C3%BC instead of ü.'],
  HPE_INVALID_EOF_STATE: ['400 Bad Request', 'The connection ended before the whole request had arrived.'],
  HPE_HEADER_OVERFLOW: ['431 Request Header Fields Too Large', 'The address or the headers of this request are too long.'],
  ERR_HTTP_REQUEST_TIMEOUT: ['408 Request Timeout', 'The request took too long to arrive.'],
};

const SMALL = 1 << 20;
const LINGER = 1500;
const LINGER_BYTES = 64 << 20;
/** Bytes of the request body that may still come. */
const unread = (req: IncomingMessage) => {
  if (req.complete) return 0;
  const length = req.headers['content-length'];
  return length !== undefined ? Number(length) : req.headers['transfer-encoding'] ? Infinity : 0;
};

/** The body as JSON. `optional`: an empty body is undefined instead of an error. */
export async function readJson(req: IncomingMessage, optional = false): Promise<unknown> {
  const tooBig = () => new HttpError(413, 'The request is too large.');
  if (Number(req.headers['content-length']) > JSON_LIMIT) throw tooBig();
  const parts: Buffer[] = [];
  let size = 0;
  await new Promise<void>((resolve, reject) => {
    req.on('data', (b: Buffer) => {
      size += b.length;
      if (size > JSON_LIMIT) { req.pause(); req.removeAllListeners('data'); reject(tooBig()); } else parts.push(b);
    });
    req.once('end', resolve);
    req.once('error', reject);
    req.once('close', () => reject(new DOMException('The client went away', 'AbortError')));
  });
  if (!size) {
    if (optional) return undefined;
    throw new HttpError(400, 'The request needs a JSON body.');
  }
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)); } catch { throw new HttpError(400, 'The request body is not UTF-8 text.'); }
  if (optional && !text.trim()) return undefined;
  try { return JSON.parse(text) as unknown; } catch { throw new HttpError(400, 'The request body is not valid JSON.'); }
}

// ---------------------------------------------------------------- files

const TYPES: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
  ts: 'video/mp2t', mts: 'video/mp2t', m2ts: 'video/mp2t', mpg: 'video/mpeg', mpeg: 'video/mpeg', '3gp': 'video/3gpp', ogv: 'video/ogg', flv: 'video/x-flv', wmv: 'video/x-ms-wmv',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', aif: 'audio/aiff', aiff: 'audio/aiff', weba: 'audio/webm',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', apng: 'image/apng', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif',
  tif: 'image/tiff', tiff: 'image/tiff', bmp: 'image/bmp', svg: 'image/svg+xml', ico: 'image/x-icon', jxl: 'image/jxl',
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json', map: 'application/json; charset=utf-8', txt: 'text/plain; charset=utf-8', wasm: 'application/wasm',
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf',
};
export const contentType = (ext: string) => TYPES[ext.toLowerCase()] ?? 'application/octet-stream';

/** Type of an uploaded file. Only media types, whatever the file is called, so it can never run as a page or script. */
export function mediaContentType(ext: string, kind: 'video' | 'audio' | 'image'): string {
  const type = contentType(ext);
  if (type.startsWith('image/') || type.startsWith(`${kind}/`)) return type;
  if (kind === 'audio' && /^video\/(mp4|webm|ogg|3gpp|quicktime)$/.test(type)) return type === 'video/quicktime' ? 'audio/mp4' : type.replace('video/', 'audio/');
  if (kind === 'video' && type === 'audio/ogg') return 'video/ogg';
  return 'application/octet-stream';
}

export interface FileOptions {
  type: string;
  /** forever: the file never changes under this address. check: ask again every time. */
  cache: 'forever' | 'check';
  /** Name for saving. */
  name?: string;
  /** Save instead of show. */
  download?: boolean;
  headers?: Record<string, string>;
}

/** RFC 6266 and 5987: a plain name for old clients, the real one in UTF-8. */
export function contentDisposition(kind: 'inline' | 'attachment', name: string): string {
  const plain = name.replace(/[^\x20-\x7e]|["\\%]/g, '_');
  const full = encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${kind}; filename="${plain}"${plain === name ? '' : `; filename*=UTF-8''${full}`}`;
}

/** One range of `size` bytes as [first, last]; undefined: send everything; null: cannot be satisfied. */
export function parseRange(header: string | undefined, size: number): [number, number] | null | undefined {
  // Several ranges at once are allowed to be answered with the whole file.
  const m = header && /^bytes=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(header);
  if (!m || (!m[1] && !m[2])) return undefined;
  if (!m[1]) {
    const count = Number(m[2]);
    return count === 0 || size === 0 ? null : [Math.max(0, size - count), size - 1];
  }
  const first = Number(m[1]), last = m[2] ? Number(m[2]) : size - 1;
  if (m[2] && last < first) return undefined;
  return first >= size ? null : [first, Math.min(last, size - 1)];
}

const sameTag = (list: string, tag: string) => list.split(',').some((t) => t.trim() === '*' || t.trim().replace(/^W\//, '') === tag);

/** Sends a file, a part of it, or "not modified". Throws ENOENT when it is missing. */
export async function sendFile(req: IncomingMessage, res: ServerResponse, path: string, opts: FileOptions) {
  const file = await open(path, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw Object.assign(new Error(`${path} is not a file`), { code: 'ENOENT' });
    const tag = `"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`;
    const modified = new Date(Math.floor(stat.mtimeMs / 1000) * 1000);
    const headers: Record<string, string | number> = {
      'Content-Type': opts.type, 'Accept-Ranges': 'bytes', ETag: tag, 'Last-Modified': modified.toUTCString(),
      'Cache-Control': opts.cache === 'forever' ? 'public, max-age=31536000, immutable' : 'no-cache',
      ...(opts.name ? { 'Content-Disposition': contentDisposition(opts.download ? 'attachment' : 'inline', opts.name) } : {}),
      ...opts.headers,
    };

    const noneMatch = req.headers['if-none-match'], since = req.headers['if-modified-since'];
    if (noneMatch ? sameTag(noneMatch, tag) : since !== undefined && modified.getTime() <= Date.parse(since)) {
      delete headers['Content-Type'];
      res.writeHead(304, headers).end();
      return;
    }

    const ifRange = req.headers['if-range'] as string | undefined;
    const rangeHolds = !ifRange || ifRange === tag || Date.parse(ifRange) === modified.getTime();
    // Ranges are only defined for GET.
    const range = req.method === 'GET' && rangeHolds ? parseRange(req.headers.range, stat.size) : undefined;
    if (range === null) {
      sendText(res, 416, JSON.stringify({ error: 'This part of the file does not exist.' }), { 'Content-Range': `bytes */${stat.size}`, 'Accept-Ranges': 'bytes' });
      return;
    }
    const [first, last] = range ?? [0, stat.size - 1];
    headers['Content-Length'] = last - first + 1;
    if (range) headers['Content-Range'] = `bytes ${first}-${last}/${stat.size}`;
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD' || last < first) { res.end(); return; }
    // pipeline closes the file as soon as the client goes away.
    await pipeline(file.createReadStream({ start: first, end: last, highWaterMark: 256 * 1024, autoClose: false }), res).catch((e: unknown) => {
      if (isMissing(e) || !res.destroyed) logError(`sending ${path}`, e);
    });
  } finally {
    await file.close().catch(() => {});
  }
}
