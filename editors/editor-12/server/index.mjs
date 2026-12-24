import express from 'express'
import { fileURLToPath } from 'node:url'
import { asset, stopMedia, upload } from './media.mjs'
import { cancelJob, pump, stopJobs } from './jobs.mjs'
import * as store from './store.mjs'
import { check } from './validate.mjs'

const app = express()
const api = express.Router()
const json = express.json({ type: () => true, limit: '32mb' })
app.disable('x-powered-by')
app.disable('etag')
app.use('/api', api)
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

api.post('/starter', (req, res) => {
  res.json(store.starter(fileURLToPath(new URL('../dist/starter/', import.meta.url))))
})

api.post('/media', async (req, res) => {
  res.status(201).json(await upload(req))
})
api.get('/media', (req, res) => res.json({ media: store.listMedia() }))
for (const kind of ['file', 'preview', 'thumb', 'strip', 'waveform']) {
  api.get('/media/:id/' + kind, async (req, res) => {
    const source = store.getMedia(req.params.id)
    const { path, mime } = await asset(source, kind)
    if (kind === 'file') res.attachment(source.item.name)
    res.set({
      'Content-Type': mime,
      'Cache-Control': 'private, max-age=86400, immutable',
      'X-Content-Type-Options': 'nosniff'
    })
    res.sendFile(path, { dotfiles: 'allow' })
  })
}
api.delete('/media/:id', (req, res) => {
  store.deleteMedia(req.params.id)
  res.status(204).end()
})

api.post('/projects', json, (req, res) => res.status(201).json(store.saveProject(req.body)))
api.get('/projects', (req, res) => res.json({ projects: store.listProjects() }))
api.get('/projects/:id', (req, res) => res.json(store.getProject(req.params.id)))
api.put('/projects/:id', json, (req, res) => res.json(store.saveProject(req.body, req.params.id)))
api.delete('/projects/:id', (req, res) => {
  store.deleteProject(req.params.id)
  res.status(204).end()
})

api.post('/projects/:id/exports', (req, res) => {
  const job = store.queueJob(req.params.id)
  res.status(202).json(job)
  setImmediate(pump)
})
api.get('/exports', (req, res) => res.json({ exports: store.listJobs() }))
api.get('/exports/:id', (req, res) => res.json(store.getJob(req.params.id)))
api.get('/exports/:id/file', (req, res) => {
  const job = store.getJob(req.params.id)
  check(job.status === 'done', 'This export is not ready for download.', 409)
  res.attachment(job.name.replace(/[/\\\0-\x1f]/g, '-').slice(0, 140) + '.mp4')
  res.sendFile(store.moviePath(job.id), { dotfiles: 'allow' })
})
api.delete('/exports/:id', (req, res) => {
  cancelJob(req.params.id)
  res.json(store.getJob(req.params.id))
})

api.use((req, res) => res.status(404).json({ error: 'This API endpoint does not exist.' }))
app.use(express.static(fileURLToPath(new URL('../dist/', import.meta.url))))
app.use((req, res) => res.status(404).json({ error: 'This page does not exist.' }))
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)
  const status = err.status || 500
  if (status >= 500) console.error(err)
  const message =
    status >= 500
      ? 'The server could not complete this request.'
      : err.type === 'entity.parse.failed'
        ? 'Provide a valid JSON body.'
        : status === 404
          ? 'The requested resource does not exist.'
          : err.message
  if (status === 416 && err.headers) res.set(err.headers)
  res.removeHeader('Content-Disposition')
  res.removeHeader('Content-Type')
  res.status(status).json({ error: message })
})

const server = app.listen(Number(process.env.PORT || 3000), () => {
  console.log(`Editor listening on http://localhost:${server.address().port}`)
  pump()
})
// Uploading two gigabytes over a slow connection can exceed Node's default.
server.requestTimeout = 0
server.maxRequestsPerSocket = 0
function stop() {
  server.close()
  server.closeAllConnections()
  stopJobs()
  stopMedia()
  setTimeout(() => process.exit(0), 4000).unref()
}
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
