import express from 'express'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { db, fail, file, getProject, getJob, required, recover, validate } from './store.mjs'
import { mediaRoutes, stopMedia } from './media.mjs'
import { launch, cancel, pump, stopExports } from './render.mjs'

const app = express()
app.disable('x-powered-by')
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})
mediaRoutes(app)
app.use(express.json({ limit: '32mb' }))
app.get('/api/projects', (req, res) => {
  res.json({
    projects: db
      .prepare('SELECT data FROM projects ORDER BY rowid')
      .all()
      .map((p) => JSON.parse(p.data)),
  })
})
app.post('/api/projects', (req, res) => {
  validate(req.body)
  const p = { ...req.body, id: randomUUID(), version: 1 }
  db.prepare('INSERT INTO projects(id,data) VALUES (?,?)').run(p.id, JSON.stringify(p))
  res.status(201).json(p)
})
app.get('/api/projects/:id', (req, res) => res.json(required(getProject(req.params.id))))
app.put('/api/projects/:id', (req, res) => {
  const prev = required(getProject(req.params.id))
  if (!Number.isInteger(req.body?.version)) fail('A project version is required.')
  if (req.body.version !== prev.version) fail('This project was changed in another window.', 409)
  if (req.body.id != null && req.body.id !== prev.id) fail('Project ID does not match.')
  validate(req.body)
  const p = { ...req.body, id: prev.id, version: prev.version + 1 }
  db.prepare('UPDATE projects SET data=? WHERE id=?').run(JSON.stringify(p), p.id)
  res.json(p)
})
app.delete('/api/projects/:id', (req, res) => {
  required(db.prepare('DELETE FROM projects WHERE id=?').run(req.params.id).changes)
  res.status(204).end()
})
app.post('/api/projects/:id/exports', (req, res) =>
  res.status(202).json(launch(required(getProject(req.params.id)))),
)
app.get('/api/exports', (req, res) => {
  const rows = db
    .prepare("SELECT data,json_extract(snapshot,'$.name') name FROM exports ORDER BY rowid DESC")
    .all()
  res.json({ exports: rows.map((r) => ({ ...JSON.parse(r.data), name: r.name })) })
})
app.get('/api/exports/:id', (req, res) => res.json(required(getJob(req.params.id))))
app.get('/api/exports/:id/file', (req, res) => {
  const j = required(getJob(req.params.id))
  if (j.status !== 'done') fail('Your export is not ready to download.', 409)
  const { name } = db.prepare("SELECT json_extract(snapshot,'$.name') name FROM exports WHERE id=?").get(j.id)
  res.download(file('renders', j.id + '.mp4'), name.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 128) + '.mp4', {
    dotfiles: 'allow',
  })
})
app.delete('/api/exports/:id', (req, res) => res.json(cancel(req.params.id)))
app.use(express.static(path.resolve('dist')))
app.use((req, res) => fail('This address does not exist.', 404))
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)
  const status = err.status || 500
  if (status >= 500) console.error(err)
  res
    .status(status)
    .json({
      error:
        status >= 500
          ? 'Server error. Check disk space and try again.'
          : err.type === 'entity.parse.failed'
            ? 'Invalid JSON.'
            : err.message,
    })
})
const server = app.listen(Number(process.env.PORT ?? 3000), () => {
  recover()
  pump()
  console.log('Vela is listening on ' + server.address().port)
})
server.requestTimeout = 3 * 60 * 60 * 1000
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.once(signal, () => {
    server.close()
    stopMedia()
    stopExports()
    server.closeAllConnections()
    db.close()
    process.exit()
  })
