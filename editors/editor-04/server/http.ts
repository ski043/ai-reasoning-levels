import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { pipeline } from 'node:stream/promises'

export class HttpError extends Error { status: number; constructor(status: number, m: string) { super(m); this.status = status } }
export const bad = (m: string) => new HttpError(400, m)
export const missing = (what: string) => new HttpError(404, `This ${what} does not exist.`)

export function json(res: ServerResponse, status: number, body: unknown) {
  const b = Buffer.from(JSON.stringify(body))
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': b.length, 'cache-control': 'no-store' })
  res.end(b)
}

export async function readJson(req: IncomingMessage, max = 64 * 1024 ** 2): Promise<any> {
  const parts: Buffer[] = []
  let n = 0
  for await (const c of req) { n += c.length; if (n > max) throw new HttpError(413, 'This request is too large.'); parts.push(c) }
  if (!n) return undefined
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')) } catch { throw bad('The request is not valid JSON.') }
}

const TYPES: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo', ts: 'video/mp2t', mts: 'video/mp2t', mpg: 'video/mpeg', '3gp': 'video/3gpp',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', aif: 'audio/aiff', aiff: 'audio/aiff',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', svg: 'image/svg+xml',
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', ttf: 'font/ttf', woff2: 'font/woff2', ico: 'image/x-icon', wasm: 'application/wasm', txt: 'text/plain; charset=utf-8', map: 'application/json',
}
export const typeOf = (name: string) => TYPES[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream'

/** Sends a file. Understands range requests, so players can jump in it. */
export async function sendFile(req: IncomingMessage, res: ServerResponse, file: string, type: string, headers: Record<string, string> = {}) {
  let st: fs.Stats
  try { st = await fs.promises.stat(file) } catch { throw new HttpError(404, 'This file does not exist.') }
  const etag = `"${st.size.toString(16)}-${Math.round(st.mtimeMs).toString(16)}"`
  const base: Record<string, string | number> = { 'content-type': type, 'accept-ranges': 'bytes', etag, 'last-modified': st.mtime.toUTCString(), 'x-content-type-options': 'nosniff', ...headers }
  const wanted = req.headers['if-none-match']
  if (wanted && wanted.split(/\s*,\s*/).includes(etag)) { res.writeHead(304, base); res.end(); return }
  let start = 0, end = st.size - 1, status = 200
  const range = req.headers.range, ifRange = req.headers['if-range']
  if (range && (!ifRange || ifRange === etag || ifRange === base['last-modified'])) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
    if (m && (m[1] || m[2])) {
      if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])) } else start = Math.max(0, st.size - Number(m[2]))
      if (start >= st.size || start > end || (!m[1] && Number(m[2]) === 0)) { res.writeHead(416, { ...base, 'content-range': `bytes */${st.size}`, 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'This part of the file does not exist.' })); return }
      status = 206
      base['content-range'] = `bytes ${start}-${end}/${st.size}`
    }
  }
  res.writeHead(status, { ...base, 'content-length': Math.max(0, end - start + 1) })
  if (req.method === 'HEAD' || !st.size) { res.end(); return }
  try { await pipeline(fs.createReadStream(file, { start, end, highWaterMark: 512 * 1024 }), res) } catch { res.destroy() }   // the reader left
}
