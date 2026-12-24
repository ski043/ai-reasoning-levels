import { createHash } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { gzip } from 'node:zlib'
import { parseCube } from '../shared/color.ts'
import { frameCount, projectDuration } from '../shared/time.ts'
import type { ExportOptions, MediaItem } from '../shared/types.ts'
import { usable, validateProject } from '../shared/validate.ts'
import { DATA, dirs, FONT_DIR, MAX_UPLOAD, PORT, ROOT } from './config.ts'
import { closeDb, exportsDb, luts, media, newId, projects, type MediaRow } from './db.ts'
import { cancelExport, closeWorkers, exportFile, exportInfo, mediaOf, render, resumeExports, sizeOf, startExport } from './exports.ts'
import { killAll, runTool } from './ff.ts'
import { bad, HttpError, json, missing, readJson, sendFile, typeOf } from './http.ts'
import { analyze, canTranscribe, closeJobs, getJob, scenes, stopJob, transcribe } from './jobs.ts'
import { BadFile, collectGarbage, ensureSound, ensureThumb, ingest, prepState, previewImage, previewPiece, readSound, resumeMedia, stopPrep, type PieceKind } from './media.ts'
import { mediaDir, originalPath, steadyFrames } from './source.ts'

type Ctx = { req: IncomingMessage; res: ServerResponse; url: URL; p: string[] }
type Handler = (c: Ctx) => Promise<void> | void
const routes: { method: string; re: RegExp; f: Handler }[] = []
const on = (method: string, pattern: string, f: Handler) => routes.push({ method, re: new RegExp(`^${pattern.replace(/:id|:n/g, '([^/]+)')}/?$`), f })

const DIST = path.join(ROOT, 'web/dist')
const FOREVER = { 'cache-control': 'public, max-age=31536000, immutable' }

function publicMedia(m: MediaRow): MediaItem {
  const { internal, deleted, ...rest } = m
  void internal; void deleted
  return { ...rest, prep: prepState(m) }
}
const findMedia = (id: string) => { const m = media.get(id); if (!m) throw missing('media item'); return m }
const findProject = (id: string) => { const p = projects.get(id); if (!p) throw missing('project'); return p }
/** The project as it is rendered. What is stored can hold fields that nobody understands. */
const playable = (id: string) => usable(findProject(id), media.any.bind(media))
const findExport = (id: string) => { const e = exportsDb.get(id); if (!e) throw missing('export'); return e }
const number = (v: string | null, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER) => { const n = v === null || v === '' ? fallback : Number(v); if (!Number.isFinite(n)) throw bad('A number in the address is not valid.'); return Math.min(max, Math.max(min, n)) }

// ---------------------------------------------------------------- media

on('POST', '/api/media', async ({ req, res, url }) => {
  const name = (url.searchParams.get('name') ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 250) || 'Untitled'
  const length = Number(req.headers['content-length'] ?? 0)
  if (length > MAX_UPLOAD) { req.resume(); throw new HttpError(413, 'This file is larger than 2 GB.') }
  const tmp = path.join(dirs.tmp, `up-${newId()}`)
  let n = 0
  const count = new Transform({ highWaterMark: 1 << 20, transform(b, _e, cb) { n += b.length; cb(n > MAX_UPLOAD ? new HttpError(413, 'This file is larger than 2 GB.') : null, b) } })
  try {
    try { await pipeline(req, count, fs.createWriteStream(tmp, { flags: 'wx', highWaterMark: 1 << 20 })) } catch (e) {
      if (e instanceof HttpError) throw e
      if ((e as NodeJS.ErrnoException).code === 'ENOSPC') throw new HttpError(507, 'The disk is full.')
      throw bad('The upload was interrupted.')
    }
    if (length && n !== length) throw bad('The upload was interrupted.')
    json(res, 201, publicMedia(await ingest(tmp, name)))
  } catch (e) { if (e instanceof BadFile) throw bad(e.message); throw e } finally { await fsp.rm(tmp, { force: true }).catch(() => {}) }
})
on('GET', '/api/media', ({ res }) => json(res, 200, { media: media.list().map(publicMedia) }))
on('GET', '/api/media/:id', ({ res, p }) => json(res, 200, publicMedia(findMedia(p[0]))))
on('PATCH', '/api/media/:id', async ({ req, res, p }) => {
  findMedia(p[0])
  const b = await readJson(req)
  if (typeof b?.name !== 'string' || !b.name.trim()) throw bad('"name" must be a text.')
  media.rename(p[0], b.name.trim().slice(0, 250))
  json(res, 200, publicMedia(findMedia(p[0])))
})
on('DELETE', '/api/media/:id', ({ res, p }) => {
  const r = media.remove(p[0])
  if (r === 'gone') throw missing('media item')
  if (r === 'used') throw new HttpError(409, `This file is used in ${media.usedBy(p[0]).map((x) => `“${x}”`).join(', ')}. Remove it there first.`)
  stopPrep(p[0])
  collectGarbage().catch(() => {})
  res.writeHead(204); res.end()
})
const file: Handler = async ({ req, res, p }) => {
  const m = findMedia(p[0])
  const type = m.internal.raster ? `image/${m.internal.raster === 'webp' ? 'webp' : 'svg+xml'}` : typeOf(m.name).startsWith(m.type) ? typeOf(m.name) : m.type === 'video' ? 'video/mp4' : m.type === 'audio' ? 'audio/mpeg' : 'image/png'
  await sendFile(req, res, originalPath(m.id), type, { 'content-security-policy': 'sandbox', 'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(m.name)}`, 'cache-control': 'private, max-age=3600' })
}
on('GET', '/api/media/:id/file', file)
on('HEAD', '/api/media/:id/file', file)
on('GET', '/api/media/:id/poster', async ({ req, res, p }) => { const m = findMedia(p[0]); await sendFile(req, res, path.join(mediaDir(m.id), 'poster.jpg'), 'image/jpeg', FOREVER) })
on('GET', '/api/media/:id/image', async ({ req, res, p }) => {
  const m = findMedia(p[0])
  if (m.type !== 'image') throw bad('This is not an image.')
  const f = await previewImage(m)
  await sendFile(req, res, f, typeOf(f), FOREVER)
})
on('GET', '/api/media/:id/thumb/:n', async ({ req, res, p }) => {
  const m = findMedia(p[0])
  if (m.type !== 'video') throw bad('Only videos have these pictures.')
  const n = Math.round(number(p[1], 0, 0, Math.floor((m.duration as number) / (m.thumbStep as number))))
  const f = await ensureThumb(m, n)
  await sendFile(req, res, f, 'image/jpeg', f.endsWith('poster.jpg') ? {} : FOREVER)
})
on('GET', '/api/media/:id/seg/:n', async ({ res, p, url }) => {
  const m = findMedia(p[0]), k = Number(p[1]), kind: PieceKind = url.searchParams.get('c') === 'img' ? 'img' : 'h264'
  if (m.type !== 'video') throw bad('Only videos have preview pieces.')
  if (!Number.isInteger(k) || k < 0 || k * (m.segFrames as number) >= (m.frames as number)) throw missing('part of the video')
  const b = await previewPiece(m, k, kind)
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': b.length, ...(b.length > 4 ? FOREVER : { 'cache-control': 'no-store' }) })
  res.end(b)
})
on('GET', '/api/media/:id/pcm', async ({ res, p, url }) => {
  const m = findMedia(p[0])
  const b = await readSound(m, Math.round(number(url.searchParams.get('from'), 0)), Math.round(number(url.searchParams.get('n'), 48000, 1, 48000 * 30)))
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': b.length, ...(b.length ? FOREVER : { 'cache-control': 'no-store' }) })
  res.end(b)
})
on('GET', '/api/media/:id/peaks', async ({ req, res, p }) => {
  const m = findMedia(p[0])
  if (!m.hasAudio) throw bad('This file has no sound.')
  await ensureSound(m)
  await sendFile(req, res, path.join(mediaDir(m.id), 'peaks.bin'), 'application/octet-stream', FOREVER)
})
on('GET', '/api/media/:id/loudness', async ({ res, p, url }) => {
  const m = findMedia(p[0])
  if (!m.hasAudio) throw bad('This file has no sound.')
  json(res, 200, { lufs: await analyze<number>(m, 'loudness', number(url.searchParams.get('from'), 0), number(url.searchParams.get('to'), m.duration ?? 0)) })
})
on('GET', '/api/media/:id/beats', async ({ res, p }) => {
  const m = findMedia(p[0])
  if (!m.hasAudio) throw bad('This file has no sound.')
  json(res, 200, await analyze(m, 'beats', 0, m.duration ?? 0))
})
on('POST', '/api/media/:id/scenes', ({ res, p, url }) => {
  const m = findMedia(p[0])
  if (m.type !== 'video') throw bad('This is not a video.')
  json(res, 202, scenes(m, number(url.searchParams.get('threshold'), 10, 1, 100)))
})
/** Saves one picture of a video as a new image. */
on('POST', '/api/media/:id/still', async ({ res, p, url }) => {
  const m = findMedia(p[0])
  if (m.type !== 'video') throw bad('This is not a video.')
  const t = number(url.searchParams.get('t'), 0, 0, Math.max(0, (m.duration as number) - 0.001)), tmp = path.join(dirs.tmp, `still-${newId()}.png`)
  try {
    const { input, filter } = steadyFrames(m, t, '10', m.width as number, m.height as number, 'rgba')
    await runTool('ffmpeg', ['-v', 'error', ...input, '-map', `0:${m.internal.video}`, '-an', '-vf', filter, '-frames:v', '1', '-c:v', 'png', '-f', 'image2', '-update', '1', '-y', tmp], { timeout: 60_000 })
    json(res, 201, publicMedia(await ingest(tmp, `${m.name.replace(/\.[^.]+$/, '')} – still.png`)))
  } finally { await fsp.rm(tmp, { force: true }).catch(() => {}) }
})

// ---------------------------------------------------------------- projects

on('POST', '/api/projects', async ({ req, res }) => {
  const b = await readJson(req)
  const e = validateProject(b, (id) => media.get(id))
  if (e) throw bad(e)
  json(res, 201, projects.create(b))
})
on('GET', '/api/projects', ({ res }) => json(res, 200, { projects: projects.list() }))
on('GET', '/api/projects/:id', ({ res, p }) => json(res, 200, findProject(p[0])))
on('PUT', '/api/projects/:id', async ({ req, res, p }) => {
  const b = await readJson(req, 64 * 1024 ** 2)
  const old = findProject(p[0])
  if (typeof b !== 'object' || b === null || Array.isArray(b)) throw bad('The project must be a JSON object.')
  if (!Number.isInteger(b.version)) throw bad('"version" must be the version this change is based on.')
  const stale = () => new HttpError(409, `This project was changed in the meantime. The current version is ${projects.get(p[0])?.version ?? old.version}.`)
  if (b.version !== old.version) throw stale()
  const e = validateProject(b, (id) => media.get(id))
  if (e) throw bad(e)
  const r = projects.update(p[0], b.version, b)
  if (r === 'missing') throw missing('project')
  if (r === 'conflict') throw stale()
  json(res, 200, r)
})
on('DELETE', '/api/projects/:id', ({ res, p }) => { if (!projects.remove(p[0])) throw missing('project'); res.writeHead(204); res.end() })
on('GET', '/api/projects/:id/versions', ({ res, p }) => { findProject(p[0]); json(res, 200, { versions: projects.versions(p[0]) }) })
on('GET', '/api/projects/:id/versions/:n', ({ res, p }) => { const v = projects.versionAt(p[0], Number(p[1])); if (!v) throw missing('version'); json(res, 200, v) })
/** One picture of the edit, made by the same renderer as the export. */
on('GET', '/api/projects/:id/frame', async ({ res, p, url }) => {
  const pr = playable(p[0]), out = path.join(dirs.tmp, `frame-${newId()}.png`), [W, H] = sizeOf(pr, number(url.searchParams.get('height'), pr.height, 16, 4320))
  try {
    await render({ kind: 'still', project: pr, media: mediaOf(pr), time: number(url.searchParams.get('t'), 0), out, W, H }, 'still')
    const b = await fsp.readFile(out)
    res.writeHead(200, { 'content-type': 'image/png', 'content-length': b.length, 'cache-control': 'no-store' })
    res.end(b)
  } finally { await fsp.rm(out, { force: true }) }
})
on('POST', '/api/projects/:id/transcribe', async ({ req, res, p }) => {
  const b = await readJson(req), pr = playable(p[0])
  if (!canTranscribe()) throw new HttpError(501, 'Speech recognition is not installed. Run ./setup.sh while online to add it.')
  json(res, 202, transcribe(pr, typeof b?.language === 'string' ? b.language : 'en'))
})

// ---------------------------------------------------------------- exports

function exportOptions(b: any): ExportOptions {
  const o: ExportOptions = {}
  if (b === undefined || b === null) return o
  if (typeof b !== 'object' || Array.isArray(b)) throw bad('The export options must be a JSON object.')
  if (b.quality !== undefined) { if (!['draft', 'good', 'best'].includes(b.quality)) throw bad('"quality" must be draft, good, or best.'); o.quality = b.quality }
  for (const k of ['from', 'to'] as const) if (b[k] !== undefined) { if (typeof b[k] !== 'number' || !(b[k] >= 0)) throw bad(`"${k}" must be a time in seconds.`); o[k] = b[k] }
  if (o.from !== undefined && o.to !== undefined && o.to <= o.from) throw bad('"to" must be after "from".')
  if (b.height !== undefined) { if (!Number.isInteger(b.height) || b.height < 144 || b.height > 4320 || b.height % 2) throw bad('"height" must be an even number from 144 to 4320.'); o.height = b.height }
  return o
}
on('POST', '/api/projects/:id/exports', async ({ req, res, p }) => {
  const b = await readJson(req), pr = playable(p[0]), o = exportOptions(b)
  if (!frameCount(projectDuration(pr), pr.fps)) throw bad('This project is empty. Add something to it first.')
  json(res, 202, exportInfo(startExport(pr, o)))
})
on('GET', '/api/projects/:id/exports', ({ res, p }) => json(res, 200, { exports: exportsDb.list(p[0]).map(exportInfo) }))
on('GET', '/api/exports', ({ res }) => json(res, 200, { exports: exportsDb.list().map(exportInfo) }))
on('GET', '/api/exports/:id', ({ res, p }) => json(res, 200, exportInfo(findExport(p[0]))))
const video: Handler = async ({ req, res, p, url }) => {
  const e = findExport(p[0])
  if (e.status !== 'done') throw new HttpError(409, e.status === 'failed' || e.status === 'cancelled' ? `This export was ${e.status === 'failed' ? 'not successful' : 'cancelled'}.` : 'This export is not finished yet.')
  const name = `${e.project.name.replace(/[/\\:*?"<>|\u0000-\u001f]/g, ' ').trim() || 'video'}.mp4`
  await sendFile(req, res, exportFile(e.id), 'video/mp4', { 'content-disposition': `${url.searchParams.has('download') ? 'attachment' : 'inline'}; filename="video.mp4"; filename*=UTF-8''${encodeURIComponent(name)}`, 'cache-control': 'private, max-age=3600' })
}
on('GET', '/api/exports/:id/file', video)
on('HEAD', '/api/exports/:id/file', video)
on('DELETE', '/api/exports/:id', ({ res, p }) => {
  findExport(p[0])
  if (!cancelExport(p[0])) throw new HttpError(409, 'This export has already ended.')
  json(res, 200, exportInfo(findExport(p[0])))
})
/** Removes a finished export and its file from the list. */
on('POST', '/api/exports/:id/remove', async ({ res, p }) => {
  const e = findExport(p[0])
  if (e.status === 'queued' || e.status === 'running') throw new HttpError(409, 'Cancel this export first.')
  exportsDb.remove(e.id)
  await fsp.rm(path.dirname(exportFile(e.id)), { recursive: true, force: true })
  res.writeHead(204); res.end()
})

// ---------------------------------------------------------------- other

on('GET', '/api/info', ({ res }) => json(res, 200, { name: 'Kerf', transcribe: canTranscribe() }))
on('GET', '/api/jobs/:id', ({ res, p }) => { const j = getJob(p[0]); if (!j) throw missing('job'); json(res, 200, j) })
on('DELETE', '/api/jobs/:id', ({ res, p }) => { if (!getJob(p[0])) throw missing('job'); stopJob(p[0]); res.writeHead(204); res.end() })
on('GET', '/api/luts', ({ res }) => json(res, 200, { luts: luts.list() }))
on('POST', '/api/luts', async ({ req, res, url }) => {
  const parts: Buffer[] = []
  let n = 0
  for await (const c of req) { n += c.length; if (n > 20 * 1024 ** 2) throw new HttpError(413, 'This LUT is too large.'); parts.push(c) }
  const text = Buffer.concat(parts).toString('utf8')
  try { parseCube(text) } catch (e) { throw bad((e as Error).message) }
  const id = createHash('sha256').update(text).digest('hex').slice(0, 32), f = path.join(dirs.luts, `${id}.cube`)
  await fsp.writeFile(`${f}.tmp`, text); await fsp.rename(`${f}.tmp`, f)
  const name = (url.searchParams.get('name') ?? 'LUT').replace(/\.cube$/i, '').slice(0, 80)
  luts.add(id, name)
  json(res, 201, { id, name })
})
on('GET', '/api/luts/:id', async ({ req, res, p }) => { if (!/^[a-f0-9]{32}$/.test(p[0])) throw missing('LUT'); await sendFile(req, res, path.join(dirs.luts, `${p[0]}.cube`), 'text/plain; charset=utf-8', FOREVER) })

// ---------------------------------------------------------------- pages

const zipped = new Map<string, Buffer>()
async function page(c: Ctx) {
  const { req, res, url } = c
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'This address can only be read.')
  let name: string
  try { name = decodeURIComponent(url.pathname) } catch { throw missing('page') }
  if (name.startsWith('/fonts/')) { await sendFile(req, res, path.join(FONT_DIR, path.basename(name)), 'font/ttf', { 'cache-control': 'public, max-age=604800' }); return }
  if (name === '/') name = '/index.html'
  const f = path.join(DIST, path.normalize(name))
  if (!f.startsWith(DIST + path.sep) || !fs.statSync(f, { throwIfNoEntry: false })?.isFile()) throw missing('page')
  const headers: Record<string, string> = name.startsWith('/assets/') ? { ...FOREVER } : { 'cache-control': 'no-cache' }
  if (/\.(js|css|html)$/.test(f) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')) && req.method === 'GET') {
    const key = `${f}:${fs.statSync(f).mtimeMs}`
    let z = zipped.get(key)
    if (!z) { const raw = await fsp.readFile(f); z = await new Promise<Buffer>((ok, no) => gzip(raw, (e, b) => (e ? no(e) : ok(b)))); zipped.set(key, z) }
    res.writeHead(200, { 'content-type': typeOf(f), 'content-encoding': 'gzip', 'content-length': z.length, vary: 'accept-encoding', ...headers })
    res.end(z)
    return
  }
  await sendFile(req, res, f, typeOf(f), headers)
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  try {
    let url: URL
    try { url = new URL(`http://kerf${(req.url ?? '/').replace(/^(?!\/)[^?]*?:\/\/[^/?]*/, '')}`) } catch { throw missing('address') }
    if (!url.pathname.startsWith('/api')) { await page({ req, res, url, p: [] }); return }
    let known = false
    for (const r of routes) {
      const m = r.re.exec(url.pathname)
      if (!m) continue
      known = true
      if (r.method !== req.method) continue
      let p: string[]
      try { p = m.slice(1).map(decodeURIComponent) } catch { throw missing('address') }
      await r.f({ req, res, url, p })
      return
    }
    if (known) throw new HttpError(405, 'This address does not support that.')
    throw missing('address')
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500
    if (status === 500) console.error(e)
    if (res.headersSent) { res.destroy(); return }
    if (!req.complete) res.setHeader('connection', 'close')
    json(res, status, { error: e instanceof HttpError ? e.message : 'Something went wrong on the server.' })
    if (!req.complete) req.resume()
  }
}

const server = http.createServer(handle)
server.requestTimeout = 0             // a large file over a slow line takes as long as it takes
server.headersTimeout = 60_000
server.keepAliveTimeout = 30_000
server.on('clientError', (_e, s) => { if (s.writable) s.end('HTTP/1.1 400 Bad Request\r\ncontent-type: application/json\r\nconnection: close\r\n\r\n{"error":"The request could not be read."}') })

await resumeMedia()
await resumeExports()
server.on('error', (e: NodeJS.ErrnoException) => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Choose another one with PORT=…` : e.message); process.exit(1) })
server.listen(PORT, () => console.log(`Kerf is ready at http://localhost:${PORT}\nData folder: ${DATA}`))

let ending = false
function end() {
  if (ending) return
  ending = true
  closeWorkers(); closeJobs(); killAll()
  server.close(); server.closeAllConnections()
  try { closeDb() } catch { /* already closed */ }
  process.exit(0)
}
process.on('SIGINT', end)
process.on('SIGTERM', end)
process.on('SIGHUP', end)
process.on('unhandledRejection', (e) => console.error(e))
