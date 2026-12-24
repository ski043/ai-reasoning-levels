import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID as uid } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import { validate, Problem, requireValid } from './validate.js'
import { items } from '../shared/model.js'
import { prepare, inspect, children } from './media.js'
import { render } from './render.js'

const root = path.resolve(process.env.DATA_DIR || './data')
const assets = root + '/media/',
  results = root + '/exports/',
  tmp = root + '/.rivet-work/'
fs.rmSync(tmp, { force: true, recursive: true })
for (const folder of [assets, results, tmp]) fs.mkdirSync(folder, { recursive: true })
const db = new DatabaseSync(root + '/studio.db')
db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, data TEXT, removed INT DEFAULT 0);
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, data TEXT);
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, projectId TEXT, snapshot TEXT, status TEXT, progress REAL, error TEXT);
UPDATE jobs SET status='queued' WHERE status='running';`)
const query = (sql, ...params) => db.prepare(sql).all(...params)
const get = (sql, ...params) => db.prepare(sql).get(...params)
const change = (sql, ...params) => db.prepare(sql).run(...params)
function read(table, id, deleted = false) {
  if (typeof id !== 'string') return null
  const row = get(
    'SELECT data FROM ' + table + ' WHERE id=?' + (!deleted && table === 'media' ? ' AND removed=0' : ''),
    id,
  )
  return row ? JSON.parse(row.data) : null
}
const list = (table) =>
  query(
    'SELECT data FROM ' + table + (table === 'media' ? ' WHERE removed=0' : '') + ' ORDER BY rowid',
  ).map((r) => JSON.parse(r.data))
const missing = () => {
  throw new Problem('That item could not be found.', 404)
}
const conflict = (message) => {
  throw new Problem(message, 409)
}
const preparing = new Set()
function proxy(m) {
  preparing.add(m.id)
  prepare(m, assets + m.id)
    .catch((e) => console.error('Preview:', e.message))
    .finally(() => {
      preparing.delete(m.id)
      collect(m.id)
    })
}
function collect(id) {
  if (preparing.has(id) || !get('SELECT id FROM media WHERE id=? AND removed=1', id)) return
  if (
    query("SELECT snapshot FROM jobs WHERE status IN ('running','queued')").some((r) =>
      items(JSON.parse(r.snapshot)).some((c) => c.mediaId === id),
    )
  )
    return
  for (const ext of ['', '.mp4', '.m4a', '.png', '.jpg', '.strip.jpg', '.json'])
    fs.rmSync(assets + id + ext, { force: true })
  change('DELETE FROM media WHERE id=?', id)
}
for (const m of list('media')) proxy(m)
for (const { id } of query('SELECT id FROM media WHERE removed=1')) collect(id)

const jobFields = 'id,projectId,status,progress,error'
const job = (id) => get('SELECT ' + jobFields + ' FROM jobs WHERE id=?', id) || missing()
const running = new Map()
function pump() {
  if (running.size >= 2) return
  const row = get("SELECT * FROM jobs WHERE status='queued' ORDER BY rowid LIMIT 1")
  if (!row) return
  const { id } = row,
    p = JSON.parse(row.snapshot),
    controller = new AbortController()
  running.set(id, controller)
  change("UPDATE jobs SET status='running' WHERE id=?", id)
  const dir = tmp + uid()
  fs.mkdirSync(dir)
  render(
    p,
    dir,
    (key) => ({ info: read('media', key, true), file: assets + key }),
    controller.signal,
    (value) => {
      change(
        "UPDATE jobs SET progress=max(progress,?) WHERE id=? AND status='running'",
        Math.min(0.99, value),
        id,
      )
    },
  )
    .then(() => {
      if (controller.signal.aborted) return
      fs.renameSync(dir + '/final.mp4', results + id + '.mp4')
      change("UPDATE jobs SET status='done',progress=1 WHERE id=?", id)
    })
    .catch((error) => {
      if (controller.signal.aborted) return
      console.error('Export failed', error)
      change(
        "UPDATE jobs SET status='failed',error=? WHERE id=?",
        'Could not render this timeline. Check the source files and available disk space.',
        id,
      )
    })
    .finally(() => {
      running.delete(id)
      fs.rmSync(dir, { recursive: true, force: true })
      for (const c of items(p)) if (c.mediaId) collect(c.mediaId)
      pump()
    })
  setImmediate(pump)
}
pump()

const types = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  woff2: 'font/woff2',
  svg: 'image/svg+xml',
  mov: 'video/quicktime',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  png: 'image/png',
  json: 'application/json',
}
function stream(req, res, file, name = file, original = false) {
  const size = fs.statSync(file, { throwIfNoEntry: false })?.size
  if (size === undefined) missing()
  let start = 0,
    end = size - 1
  const range = req.headers.range
  const type = types[name.split('.').at(-1).toLowerCase()]
  res.setHeader(
    'Content-Type',
    type && (!original || /^(image\/(?!svg)|audio|video)/.test(type)) ? type : 'application/octet-stream',
  )
  res.setHeader('Accept-Ranges', 'bytes')
  if (range) {
    const r = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (r?.[1]) {
      start = +r[1]
      if (r[2]) end = Math.min(end, +r[2])
    } else if (r?.[2]) start = Math.max(0, size - r[2])
    else start = size
    if (start > end) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size })
      return res.end()
    }
    res.statusCode = 206
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
  }
  res.setHeader('Content-Length', end - start + 1)
  if (req.method === 'HEAD') return res.end()
  const reader = fs.createReadStream(file, { start, end })
  reader.on('error', () => res.destroy())
  res.on('close', () => reader.destroy())
  reader.pipe(res)
}
async function body(req) {
  let data = ''
  req.setEncoding('utf8')
  for await (const d of req) {
    data += d
    requireValid(data.length < 32 * 1024 * 1024, 'Project is too large.')
  }
  try {
    return JSON.parse(data)
  } catch {
    throw new Problem('Send a valid JSON project.')
  }
}
async function upload(req, name) {
  const id = uid(),
    file = tmp + id,
    limit = 2 * 1024 ** 3
  let size = 0
  try {
    requireValid(!(+req.headers['content-length'] > limit), 'Files must be 2 GB or smaller.')
    await pipeline(
      req,
      new Transform({
        transform(chunk, enc, done) {
          size += chunk.length
          done(null, size <= limit ? chunk : null)
        },
      }),
      fs.createWriteStream(file, { flush: true }),
    )
    requireValid(size > 0 && size <= limit, 'Choose a nonempty file up to 2 GB.')
    const m = await inspect(file, id, name || 'Untitled media')
    fs.renameSync(file, assets + id)
    change('INSERT INTO media(id,data) VALUES(?,?)', id, JSON.stringify(m))
    proxy(m)
    return m
  } finally {
    fs.rmSync(file, { force: true })
  }
}
let starting
async function starter() {
  const existing = list('projects')[0]
  if (existing) return existing
  if (starting) return starting
  starting = (async () => {
    const { media, project } = JSON.parse(fs.readFileSync('dist/studio/manifest.json'))
    const records = []
    for (const info of media) {
      const id = uid(),
        src = 'dist/studio/' + info.name
      const m = { ...info, id }
      fs.copyFileSync(src, assets + id)
      for (const ext of ['.jpg', '.strip.jpg', '.json', '.mp4', '.m4a'])
        if (fs.existsSync(src + ext)) fs.copyFileSync(src + ext, assets + id + ext)
      records.push(m)
    }
    for (const c of items(project)) if (c.mediaId != null) c.mediaId = records[c.mediaId].id
    project.id = uid()
    project.version = 1
    db.exec('BEGIN')
    try {
      for (const m of records) change('INSERT INTO media(id,data) VALUES(?,?)', m.id, JSON.stringify(m))
      validate(project, (id) => read('media', id))
      change('INSERT INTO projects VALUES(?,?)', project.id, JSON.stringify(project))
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    return project
  })()
  try {
    return await starting
  } finally {
    starting = null
  }
}
async function route(req, res) {
  const url = new URL(req.url, 'http://localhost')
  const method = req.method === 'HEAD' ? 'GET' : req.method
  const send = (value, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(value))
  }
  if (!url.pathname.startsWith('/api/')) {
    const file = path.resolve('dist', url.pathname === '/' ? 'index.html' : '.' + url.pathname)
    if (
      !file.startsWith(path.resolve('dist') + '/') ||
      !fs.statSync(file, { throwIfNoEntry: false })?.isFile()
    )
      missing()
    return stream(req, res, file)
  }
  const [resource, id, part, extra] = url.pathname.slice(5).replace(/\/$/, '').split('/')
  if (extra !== undefined) missing()
  if (resource === 'starter' && method === 'POST' && !id) return send(await starter(), 201)
  if (resource === 'media') {
    if (!id) {
      if (method === 'GET') return send({ media: list('media') })
      if (method === 'POST') return send(await upload(req, url.searchParams.get('name')), 201)
    } else {
      const m = read('media', id) || missing(),
        file = assets + id
      if (method === 'DELETE' && !part) {
        if (list('projects').some((p) => items(p).some((c) => c.mediaId === id)))
          conflict('Remove this file from all projects before deleting it.')
        change('UPDATE media SET removed=1 WHERE id=?', id)
        collect(id)
        return send(null, 204)
      }
      if (method === 'GET') {
        if (part === 'file') return stream(req, res, file, m.name, true)
        const ext = { image: '.png', video: '.mp4', audio: '.m4a' }[m.type]
        if (part === 'preview')
          return send({
            ready: fs.existsSync(file + ext),
            pending: preparing.has(id),
            thumb: fs.existsSync(file + '.jpg'),
            strip: fs.existsSync(file + '.strip.jpg'),
            peaks: fs.existsSync(file + '.json'),
          })
        if (part === 'proxy') return stream(req, res, file + ext)
        if (part === 'thumb') return stream(req, res, file + '.jpg')
        if (part === 'strip') return stream(req, res, file + '.strip.jpg')
        if (part === 'peaks') return stream(req, res, file + '.json')
      }
    }
  }
  if (resource === 'projects') {
    if (!id && method === 'GET') return send({ projects: list('projects') })
    if (!part && ((!id && method === 'POST') || (id && method === 'PUT'))) {
      if (id && !read('projects', id)) missing()
      const data = await body(req)
      const old = id ? read('projects', id) || missing() : null
      if (old && data?.version !== old.version) conflict('This project changed in another tab.')
      validate(data, (key) => read('media', key))
      const project = { ...data, id: id || uid(), version: old ? old.version + 1 : 1 }
      change(
        'INSERT INTO projects VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',
        project.id,
        JSON.stringify(project),
      )
      return send(project, id ? 200 : 201)
    }
    const project = read('projects', id) || missing()
    if (!part && method === 'GET') return send(project)
    if (!part && method === 'DELETE') {
      change('DELETE FROM projects WHERE id=?', id)
      return send(null, 204)
    }
    if (part === 'exports' && method === 'POST') {
      const key = uid()
      change("INSERT INTO jobs VALUES(?,?,?,'queued',0,NULL)", key, id, JSON.stringify(project))
      send(job(key), 202)
      return setImmediate(pump)
    }
  }
  if (resource === 'exports') {
    if (!id && method === 'GET')
      return send({
        exports: query(
          'SELECT ' + jobFields + ",snapshot ->> 'name' AS name FROM jobs ORDER BY rowid DESC",
        ),
      })
    const rec = job(id)
    if (method === 'GET' && !part) return send(rec)
    if (method === 'GET' && part === 'file') {
      if (rec.status !== 'done') conflict('This export is not ready for download.')
      const title = JSON.parse(get('SELECT snapshot FROM jobs WHERE id=?', id).snapshot).name
      res.setHeader(
        'Content-Disposition',
        "attachment; filename*=UTF-8''" + encodeURIComponent(title) + '.mp4',
      )
      return stream(req, res, results + id + '.mp4')
    }
    if (method === 'DELETE' && !part) {
      if (!['queued', 'running'].includes(rec.status)) conflict('This export has already ended.')
      change("UPDATE jobs SET status='cancelled' WHERE id=?", id)
      if (running.has(id)) running.get(id).abort()
      else
        for (const c of items(JSON.parse(get('SELECT snapshot FROM jobs WHERE id=?', id).snapshot)))
          if (c.mediaId) collect(c.mediaId)
      return send(job(id))
    }
  }
  missing()
}
const server = http.createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  route(req, res).catch((e) => {
    if (!e.status) console.error(e)
    if (res.headersSent) return res.destroy()
    res.writeHead(e.status || 500, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({
        error: e.status ? e.message : 'Something went wrong while processing this request.',
      }),
    )
  })
})
server.requestTimeout = 0
server.listen(Number(process.env.PORT || 3000), () =>
  console.log('Rivet on http://localhost:' + server.address().port),
)
for (const sig of ['SIGINT', 'SIGTERM'])
  process.on(sig, () => {
    for (const child of children) child.kill('SIGKILL')
    db.close()
    process.exit(0)
  })
