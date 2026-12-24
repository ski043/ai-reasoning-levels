import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export const notFound = (what = 'Not found.') => new HttpError(404, what);

export function json(res: ServerResponse, status: number, body: unknown) {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': data.length, 'cache-control': 'no-store' });
  res.end(data);
}

export async function readJson(req: IncomingMessage, optional = false): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size <= 20 * 1024 * 1024) chunks.push(c);
  }
  if (size > 20 * 1024 * 1024) throw new HttpError(400, 'The request is too large.');
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim() && optional) return {};
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'The request is not valid JSON.'); }
}

/** Sends a file, honouring range requests. */
export async function sendFile(req: IncomingMessage, res: ServerResponse, path: string, type: string, headers: Record<string, string> = {}) {
  let size: number;
  try {
    const s = await stat(path);
    if (!s.isFile()) throw new Error();
    size = s.size;
  } catch { throw notFound('That file does not exist.'); }
  let start = 0, end = size - 1, status = 200;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (range && (range[1] || range[2])) {
    if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); }
    else start = Math.max(0, size - Number(range[2]));
    if (start > end || start >= size) {
      res.writeHead(416, { 'content-range': `bytes */${size}` });
      return res.end();
    }
    status = 206;
    headers['content-range'] = `bytes ${start}-${end}/${size}`;
  }
  res.writeHead(status, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size ? end - start + 1 : 0, 'x-content-type-options': 'nosniff', ...headers });
  if (req.method === 'HEAD' || size === 0) return res.end();
  const stream = createReadStream(path, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}
