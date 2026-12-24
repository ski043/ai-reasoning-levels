import { randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { type Project } from '../shared/model'
import { HttpError, invalid, missing } from '../shared/validation'
import { analysisPool, analyze } from './analysis'
import { backup } from './backup'
import { frameGrab, stopStills } from './frame'
import { Jobs } from './jobs'
import { MediaService, mimeTypes, proxySuffix } from './media'
import { stopChildren } from './process'
import { addSound, soundFile, starter } from './starter'
import { Storage, original, output, publicMedia, scratch, sidecar } from './storage'
import { speechPool, transcribe } from './transcribe'

const web = resolve('dist/web')
const db = new Storage()
const jobs = new Jobs(db)
const media = new MediaService(db)
const uploadLimit = 2 * 1024 ** 3
function send(res: ServerResponse, code: number, value?: unknown) {
  if (res.destroyed) return
  if (code === 204) {
    res.writeHead(code)
    res.end()
    return
  }
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(value))
}
async function json(req: IncomingMessage, optional = false) {
  const chunks: Buffer[] = []
  let count = 0
  for await (const data of req) {
    count += data.length
    if (count > 32 * 1024 ** 2) throw invalid('The project is too large to save.')
    chunks.push(data)
  }
  if (!count && optional) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw invalid('Please send a valid JSON document.')
  }
}
function safeName(s: string) {
  return s
    .replace(/[\u0000-\u001f\u007f"<>:/\\|?*]/g, '_')
    .trim()
    .slice(0, 240)
}
async function upload(req: IncomingMessage, url: URL) {
  const name = url.searchParams.get('name')?.trim()
  if (!name || name.length > 1024) throw invalid('Please give your media file a name.')
  const path = join(scratch, randomUUID() + '.upload')
  const size = Number(req.headers['content-length'])
  if (size > uploadLimit) throw invalid('The file exceeds the 2 GB limit.')
  let bytes = 0
  // Drain an oversized chunked request without keeping the extra bytes on disk.
  const limiter = new Transform({
    transform(chunk, _encoding, done) {
      bytes += chunk.length
      if (bytes <= uploadLimit) this.push(chunk)
      done()
    },
  })
  try {
    await pipeline(req, limiter, createWriteStream(path, { flags: 'wx' }))
    if (!bytes) throw invalid('This file is empty.')
    if (bytes > uploadLimit) throw invalid('The file exceeds the 2 GB limit.')
    try {
      return publicMedia(await media.ingest(path, name, bytes))
    } catch (e) {
      if (e instanceof HttpError) throw e
      if ((e as NodeJS.ErrnoException).code === 'ENOSPC') throw e
      throw invalid('This file could not be decoded. Choose a playable video, audio file or image.')
    }
  } finally {
    rmSync(path, { force: true })
  }
}
function file(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  mime?: string,
  download?: string,
  cache = false,
) {
  const info = statSync(path, { throwIfNoEntry: false })
  if (!info?.isFile()) throw missing('File')
  const size = info.size
  let start = 0,
    end = size - 1
  res.setHeader(
    'Content-Type',
    mime || mimeTypes[extname(path).toLowerCase()] || 'application/octet-stream',
  )
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Cache-Control', cache ? 'private, max-age=31536000, immutable' : 'no-cache')
  if (download)
    res.setHeader(
      'Content-Disposition',
      "attachment; filename*=UTF-8''" +
        encodeURIComponent(safeName(download)).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16)),
    )
  const range = req.headers.range
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim())
    if (match) {
      if (match[1]) {
        start = Number(match[1])
        if (match[2]) end = Math.min(end, Number(match[2]))
      } else start = Math.max(0, size - Number(match[2]))
    }
    if (!match || start > end || start >= size || start < 0) {
      res.setHeader('Content-Range', 'bytes */' + size)
      send(res, 416, { error: 'This byte range is outside the file.' })
      return
    }
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  }
  res.writeHead(range ? 206 : 200, { 'Content-Length': Math.max(end - start + 1, 0) })
  if (req.method === 'HEAD' || !size) {
    res.end()
    return
  }
  const stream = createReadStream(path, { start, end })
  res.once('close', () => stream.destroy())
  stream.on('error', () => res.destroy())
  stream.pipe(res)
}
async function route(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || '/', 'http://localhost')
  const method = req.method === 'HEAD' ? 'GET' : req.method
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'same-origin')
  if (!url.pathname.startsWith('/api/')) {
    if (method !== 'GET') throw missing('Page')
    const path = resolve(web, url.pathname === '/' ? 'index.html' : '.' + url.pathname)
    if (!path.startsWith(web + sep)) throw missing('Page')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'",
    )
    return file(req, res, path, undefined, undefined, url.pathname.startsWith('/assets/'))
  }
  const [area, id, action, extra] = url.pathname.slice(5).replace(/\/$/, '').split('/')
  if (extra !== undefined) throw missing('Route')
  if (area === 'media') {
    if (!id) {
      if (method === 'GET') {
        const items = db.listMedia()
        return send(res, 200, { media: url.searchParams.has('details') ? items : items.map(publicMedia) })
      }
      if (method === 'POST') return send(res, 201, await upload(req, url))
    } else {
      if (method === 'POST' && action === 'retry') return send(res, 202, media.retry(id))
      if (method === 'POST' && (action === 'scenes' || action === 'loudness')) {
        const item = db.media(id)
        const input = await json(req, true)
        const controller = new AbortController()
        res.once('close', () => controller.abort())
        const result = await analyze(item, action, input, controller.signal)
        return send(res, 200, result)
      }
      if (method === 'POST' && action === 'captions') {
        const item = db.media(id)
        const input = await json(req, true)
        const controller = new AbortController()
        res.once('close', () => controller.abort())
        const captions = await transcribe(item, input, controller.signal)
        send(res, 200, { captions })
        return
      }
      if (method === 'DELETE' && !action) {
        db.removeMedia(id)
        media.controllers.get(id)?.abort()
        return send(res, 204)
      }
      if (method === 'GET') {
        const item = db.media(id)
        if (action === 'file') return file(req, res, original(id), item.mime)
        if (action === 'preview') {
          const proxy = sidecar(id, proxySuffix(item))
          if (existsSync(proxy)) return file(req, res, proxy)
          if (!item.direct) throw new HttpError(409, 'The playback copy is still being prepared.')
          return file(req, res, original(id), item.mime)
        }
        if (action === 'poster')
          return file(req, res, sidecar(id, 'poster.jpg'), undefined, undefined, true)
        if (action === 'strip') return file(req, res, sidecar(id, 'strip.jpg'), undefined, undefined, true)
        if (action === 'wave') return file(req, res, sidecar(id, 'wave.json'), undefined, undefined, true)
        if (!action) return send(res, 200, item)
      }
    }
  }
  if (area === 'projects') {
    if (!id) {
      if (method === 'GET') return send(res, 200, { projects: db.listProjects() })
      if (method === 'POST') return send(res, 201, db.saveProject((await json(req)) as Project))
    } else if (!action) {
      if (method === 'GET') return send(res, 200, db.project(id))
      if (method === 'PUT') return send(res, 200, db.saveProject((await json(req)) as Project, id))
      if (method === 'DELETE') {
        db.removeProject(id)
        return send(res, 204)
      }
    } else if (action === 'versions' && method === 'GET') {
      const version = url.searchParams.get('version')
      return send(
        res,
        200,
        version == null ? { versions: db.versions(id) } : db.version(id, Number(version)),
      )
    } else if (action === 'frame' && method === 'POST') {
      const n = Number(url.searchParams.get('n') ?? NaN)
      const version = url.searchParams.get('version')
      return frameGrab(db, id, n, version == null ? undefined : Number(version), res)
    } else if (action === 'backup' && method === 'GET') {
      return backup(db, id, res, req.method === 'HEAD')
    } else if (action === 'exports' && method === 'POST') {
      const from = url.searchParams.get('from'),
        to = url.searchParams.get('to')
      if ((from !== null || to !== null) && (!from?.trim() || !to?.trim()))
        throw invalid('Specify both the start and end of the export range.')
      const result = db.queue(id, from === null ? undefined : [Number(from), Number(to)])
      send(res, 202, result)
      setImmediate(() => jobs.schedule())
      return
    }
  }
  if (area === 'exports') {
    if (!id && method === 'GET') return send(res, 200, { exports: db.history() })
    if (id && !action) {
      if (method === 'GET') return send(res, 200, db.job(id))
      if (method === 'DELETE') return send(res, 200, jobs.cancel(id))
    }
    if (id && action === 'file' && method === 'GET') {
      const name = db.download(id)
      return file(
        req,
        res,
        output(id),
        'video/mp4',
        url.searchParams.has('inline') ? undefined : name + '.mp4',
      )
    }
  }
  if (area === 'starter' && !id && method === 'POST')
    return send(res, 201, starter(db, url.searchParams.has('copy')))
  if (area === 'sounds' && id && !action) {
    if (method === 'GET') return file(req, res, soundFile(id), 'audio/mp4', undefined, true)
    if (method === 'POST') return send(res, 201, addSound(db, id))
  }
  throw missing('Route')
}
const server = createServer((req, res) => {
  void route(req, res).catch(err => {
    if (res.headersSent || res.destroyed) {
      res.destroy()
      return
    }
    if (err instanceof HttpError) send(res, err.status, { error: err.message })
    else {
      console.error(err)
      send(res, 500, {
        error:
          err.code === 'ENOSPC'
            ? 'Storage is full. Free up space and try again.'
            : 'The server could not complete the request. Please try again.',
      })
    }
  })
})
server.requestTimeout = 0
server.keepAliveTimeout = 15000
const port = Number(process.env.PORT ?? 3000)
server.listen(port, () => {
  db.recover()
  for (const name of readdirSync(scratch)) {
    if (
      /^[0-9a-f-]{36}\.(\d+\.png|png|pcm|ffmeta|upload|mp4|m4a|jpg|sample|wave\.json|strip\.jpg|proxy\.(png|mp4|webm|m4a))$/.test(
        name,
      )
    )
      rmSync(join(scratch, name), { force: true })
  }
  jobs.schedule()
  for (const asset of db.listMedia()) media.prepare(asset)
  const address = server.address()
  console.log(
    'Cutroom listening at http://localhost:' + (typeof address === 'object' ? address?.port : port),
  )
})
function shutdown() {
  server.close()
  jobs.stop()
  stopStills()
  media.stop()
  speechPool.stop()
  analysisPool.stop()
  stopChildren()
  server.closeAllConnections()
  db.db.close()
  process.exit(0)
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
