import express from 'express'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import {
  mkdirSync,
  existsSync,
  createWriteStream,
  renameSync,
  rmSync,
  readdirSync,
  readFileSync,
  copyFileSync,
  openSync,
  fsyncSync,
  closeSync,
} from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import { resolve, join } from 'node:path'
import { validate, fail } from './validate.mjs'
import { inspect, generate, derivatives, stopWorkers } from './media.mjs'
import { render } from './render.mjs'

const data = resolve(process.env.DATA_DIR || './data')
const files = join(data, 'media'),
  jobs = join(data, 'exports')
for (const dir of [data, files, jobs]) mkdirSync(dir, { recursive: true })
const db = new DatabaseSync(join(data, 'cutline.sqlite'))
db.exec(`PRAGMA journal_mode=WAL;
PRAGMA synchronous=FULL;
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS refs(project TEXT,media TEXT,PRIMARY KEY(project,media));
CREATE INDEX IF NOT EXISTS media_refs ON refs(media);
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,project TEXT,snapshot TEXT,status TEXT,progress REAL DEFAULT 0,error TEXT);
CREATE TABLE IF NOT EXISTS pins(job TEXT,media TEXT, PRIMARY KEY(job,media));
CREATE INDEX IF NOT EXISTS media_pins ON pins(media);
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT);`)
const sql = (q) => db.prepare(q)
function transaction(fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const value = fn()
    db.exec('COMMIT')
    return value
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
function sync(file) {
  const fd = openSync(file, 'r')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}
const record = (id) => JSON.parse(sql('SELECT data FROM media WHERE id=?').get(id)?.data || 'null')
const media = (id) => {
  const r = record(id)
  return !r?.deleted && r?.item
}
const getProject = (id) =>
  JSON.parse(sql('SELECT data FROM projects WHERE id=?').get(id)?.data || 'null')
const required = (x, name = 'Item') => x || fail(name + ' not found.', 404)
const storeMedia = (row) => sql('INSERT INTO media VALUES(?,?)').run(row.item.id, JSON.stringify(row))
function save(p, id = randomUUID(), version = 1) {
  const ids = validate(p, media)
  const project = { ...p, id, version }
  sql('INSERT INTO projects VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(
    id,
    JSON.stringify(project),
  )
  sql('DELETE FROM refs WHERE project=?').run(id)
  for (const m of ids) sql('INSERT INTO refs VALUES(?,?)').run(id, m)
  return project
}
function release(id) {
  if (sql('SELECT 1 FROM pins WHERE media=?').get(id)) return
  const rec = record(id)
  if (rec?.deleted) {
    sql('DELETE FROM media WHERE id=?').run(id)
    for (const name of readdirSync(files))
      if (name.split('.')[0] === id) rmSync(join(files, name), { force: true })
  }
}
const app = express()
app.disable('x-powered-by')
app.post('/api/media', async (req, res) => {
  const id = randomUUID(),
    path = join(files, id),
    tmp = path + '.upload'
  const name = req.query.name
  if (typeof name !== 'string' || !name.trim() || name.length > 1024) fail('Supply a file name.')
  let size = 0
  const limit = 2 * 1024 ** 3
  if (Number(req.get('content-length')) > limit) fail('This file exceeds 2 GB.')
  try {
    await pipeline(
      req,
      new Transform({
        transform(chunk, enc, cb) {
          size += chunk.length
          cb(null, size <= limit ? chunk : null)
        },
      }),
      createWriteStream(tmp, { flags: 'wx', flush: true }),
    )
    if (!size || size > limit) fail('Choose a nonempty file up to 2 GB.')
    const row = await inspect(tmp, name, id)
    renameSync(tmp, path)
    storeMedia(row)
    res.status(201).json(row.item)
  } finally {
    rmSync(tmp, { force: true })
  }
})
app.use(express.json({ limit: '32mb' }))
app.get('/api/media', (_, res) =>
  res.json({
    media: sql('SELECT data FROM media ORDER BY rowid')
      .all()
      .map((r) => JSON.parse(r.data))
      .filter((r) => !r.deleted)
      .map((r) => r.item),
  }),
)
app.use('/api/media/:id', (req, res, next) => {
  const row = record(req.params.id)
  req.record = required(!row?.deleted && row, 'Media')
  req.pathOnDisk = join(files, row.item.id)
  next()
})
const send = (res, path, type) => {
  if (type) res.set('Content-Type', type)
  res.sendFile(path, { dotfiles: 'allow', maxAge: '1h' })
}
app.get('/api/media/:id/file', (req, res) =>
  send(res, req.pathOnDisk, req.record.mime || 'application/octet-stream'),
)
app.get('/api/media/:id/:key', async (req, res) => {
  const { pathOnDisk: path, record: row } = req
  let key = req.params.key
  if (key === 'play') {
    key = derivatives(path, row).playback
    if (!key) return send(res, path, row.mime || 'application/octet-stream')
  }
  if (
    !['poster.jpg', 'strip.jpg', 'peaks.json'].includes(key) &&
    key !== derivatives(path, row).playback
  )
    fail('Preview not found.', 404)
  send(res, await generate(path, row, key))
})
app.delete('/api/media/:id', (req, res) => {
  const id = req.record.item.id
  if (sql('SELECT 1 FROM refs WHERE media=?').get(id))
    fail('Remove this file from all projects first.', 409)
  sql('UPDATE media SET data=? WHERE id=?').run(JSON.stringify({ ...req.record, deleted: true }), id)
  release(id)
  res.sendStatus(204)
})
app.get('/api/projects', (_, res) =>
  res.json({
    projects: sql('SELECT data FROM projects ORDER BY rowid')
      .all()
      .map((r) => JSON.parse(r.data)),
  }),
)
app.post('/api/projects', (req, res) => res.status(201).json(transaction(() => save(req.body))))
app.use('/api/projects/:id', (req, res, next) => {
  req.project = required(getProject(req.params.id), 'Project')
  next()
})
app.get('/api/projects/:id', (req, res) => res.json(req.project))
app.put('/api/projects/:id', (req, res) => {
  const { id, version } = req.project
  if (!Number.isInteger(req.body?.version)) fail('Supply the project version you edited.')
  if (req.body.version !== version) fail('This project was changed in another tab.', 409)
  res.json(transaction(() => save(req.body, id, version + 1)))
})
app.delete('/api/projects/:id', (req, res) => {
  transaction(() => {
    sql('DELETE FROM projects WHERE id=?').run(req.project.id)
    sql('DELETE FROM refs WHERE project=?').run(req.project.id)
  })
  res.sendStatus(204)
})
// Only the editor requests the bundled example, and only on its first visit.
app.post('/api/welcome', (_, res) => {
  const result = transaction(() => {
    if (
      sql("SELECT 1 FROM meta WHERE key='welcome'").get() ||
      sql('SELECT 1 FROM projects').get() ||
      sql('SELECT 1 FROM media').get()
    )
      return null
    const { project, assets } = JSON.parse(readFileSync('sample/manifest.json', 'utf8'))
    const map = {}
    for (const { file, ...item } of assets) {
      const id = randomUUID()
      map[item.id] = id
      copyFileSync(join('sample', file), join(files, id))
      for (const key of ['poster.jpg', 'strip.jpg', 'peaks.json']) {
        const path = join('sample', file + '.' + key)
        if (existsSync(path)) copyFileSync(path, join(files, id + '.' + key))
      }
      storeMedia({ item: { ...item, id }, mime: item.type === 'audio' ? 'audio/mp4' : 'video/mp4' })
    }
    for (const c of [...project.clips, ...project.audio]) c.mediaId = map[c.mediaId]
    const saved = save(project)
    sql("INSERT INTO meta VALUES('welcome',?)").run(saved.id)
    return saved
  })
  res.json({ project: result })
})
const output = (id) => join(jobs, id + '.mp4')
const query = 'SELECT id,project AS projectId,status,progress,error FROM jobs'
const job = (id) => required(sql(query + ' WHERE id=?').get(id), 'Export')
const unfinished = (j) => ['queued', 'running'].includes(j.status)
const active = new Map()
function finish(id, status, error = null) {
  const pins = sql('SELECT media FROM pins WHERE job=?').all(id)
  transaction(() => {
    sql('UPDATE jobs SET status=?,error=?,progress=CASE WHEN ? THEN 1 ELSE progress END WHERE id=?').run(
      status,
      error,
      +(status === 'done'),
      id,
    )
    sql('DELETE FROM pins WHERE job=?').run(id)
  })
  for (const row of pins) release(row.media)
}
let stopping = false
function queue() {
  while (!stopping && active.size < 2) {
    const next = sql("SELECT id,snapshot FROM jobs WHERE status='queued' ORDER BY rowid LIMIT 1").get()
    if (!next) break
    const { id, snapshot } = next
    const controller = new AbortController()
    active.set(id, controller)
    sql("UPDATE jobs SET status='running' WHERE id=?").run(id)
    const part = join(jobs, id + '.' + randomUUID() + '.part.mp4')
    render(
      JSON.parse(snapshot),
      (mid) => record(mid)?.item,
      files,
      part,
      controller.signal,
      (n) => {
        if (!controller.signal.aborted)
          sql('UPDATE jobs SET progress=max(progress,?) WHERE id=?').run(n, id)
      },
    )
      .then(() => {
        if (controller.signal.aborted) return
        sync(part)
        renameSync(part, output(id))
        finish(id, 'done')
      })
      .catch((e) => {
        if (!controller.signal.aborted && !stopping) {
          console.error('Render failed', id, e.message)
          finish(
            id,
            'failed',
            e.message.startsWith('Add a clip')
              ? e.message
              : 'The video could not be rendered. Check the source files and available disk space.',
          )
        }
      })
      .finally(() => {
        rmSync(part, { force: true })
        active.delete(id)
        setImmediate(queue)
      })
  }
}
app.post('/api/projects/:id/exports', (req, res) => {
  const id = randomUUID(),
    p = req.project
  transaction(() => {
    sql("INSERT INTO jobs(id,project,snapshot,status) VALUES(?,?,?,'queued')").run(
      id,
      p.id,
      JSON.stringify(p),
    )
    sql('INSERT INTO pins SELECT ?,media FROM refs WHERE project=?').run(id, p.id)
  })
  res.status(202).json(job(id))
  setImmediate(queue)
})
app.get('/api/exports', (_, res) =>
  res.json({
    exports: sql(
      "SELECT id,project AS projectId,status,progress,error,json_extract(snapshot,'$.name') AS name FROM jobs ORDER BY rowid DESC",
    ).all(),
  }),
)
app.get('/api/exports/:id', (req, res) => res.json(job(req.params.id)))
app.delete('/api/exports/:id', (req, res) => {
  const j = job(req.params.id)
  if (!unfinished(j)) fail('This export has already ended.', 409)
  active.get(j.id)?.abort()
  finish(j.id, 'cancelled')
  res.json(job(j.id))
})
app.get('/api/exports/:id/file', (req, res) => {
  const j = job(req.params.id)
  if (j.status !== 'done') fail('This export is not ready to download.', 409)
  res.set('Content-Disposition', 'attachment; filename="cutline-' + j.id + '.mp4"')
  send(res, output(j.id), 'video/mp4')
})
app.use(express.static(resolve('dist')))
app.use((req, res) => res.status(404).json({ error: 'Page not found.' }))
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)
  const status = err.status || 500
  if (status >= 500) console.error(err)
  res
    .status(status === 413 ? 400 : status)
    .json({
      error:
        status >= 500
          ? 'Something went wrong while processing the file.'
          : err.type === 'entity.parse.failed'
            ? 'Invalid JSON.'
            : err.message,
    })
})
for (const name of readdirSync(jobs)) {
  if (name.endsWith('.part.mp4') || name.endsWith('.part.mp4.work'))
    rmSync(join(jobs, name), { recursive: true, force: true })
}
for (const name of readdirSync(files)) {
  if (!/^[a-f0-9-]{36}(\.|$)/.test(name)) continue
  if (name.endsWith('.upload') || name.includes('.part.') || !record(name.split('.')[0]))
    rmSync(join(files, name), { force: true })
}
for (const row of sql('SELECT id FROM media').all()) if (record(row.id).deleted) release(row.id)
sql("UPDATE jobs SET status='queued' WHERE status='running'").run()
for (const row of sql(query + " WHERE status='queued'").all())
  if (existsSync(output(row.id))) finish(row.id, 'done')
const server = app.listen(Number(process.env.PORT || 3000), () => {
  console.log('Cutline listening on port ' + server.address().port)
  queue()
})
server.requestTimeout = 0
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'])
  process.on(signal, () => {
    stopping = true
    for (const c of active.values()) c.abort()
    stopWorkers()
    server.close()
    db.close()
    process.exit(0)
  })
