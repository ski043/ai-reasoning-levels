import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { basename, join, resolve } from 'node:path'
import {
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync
} from 'node:fs'
import { check, validateProject } from './validate.mjs'

const root = resolve(process.env.DATA_DIR || './data')
const mediaDir = join(root, 'media')
export const work = join(root, 'work')
export const exportsDir = join(root, 'exports')
export const sourceDir = (id) => join(mediaDir, id)
export const moviePath = (id) => join(exportsDir, id + '.mp4')
for (const dir of [mediaDir, work, exportsDir]) mkdirSync(dir, { recursive: true })

const db = new DatabaseSync(join(root, 'studio.sqlite'))
db.exec(`
  PRAGMA busy_timeout=5000;
  PRAGMA journal_mode=WAL;
  PRAGMA synchronous=FULL;
  PRAGMA foreign_keys=ON;

  CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY, item TEXT NOT NULL, mime TEXT NOT NULL, preview TEXT NOT NULL,
    removed INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, doc TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS project_media (
    projectId TEXT REFERENCES projects(id) ON DELETE CASCADE,
    mediaId TEXT REFERENCES media(id), PRIMARY KEY(projectId,mediaId)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS by_source ON project_media(mediaId);

  -- Neither editing nor deleting a project affects an export already requested.
  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY, projectId TEXT NOT NULL, name TEXT NOT NULL,
    createdAt TEXT NOT NULL, snapshot TEXT NOT NULL,
    status TEXT NOT NULL, progress REAL NOT NULL DEFAULT 0, error TEXT
  ) STRICT;
  CREATE INDEX IF NOT EXISTS by_state ON jobs(status);
  CREATE TABLE IF NOT EXISTS job_media (
    jobId TEXT REFERENCES jobs(id), mediaId TEXT REFERENCES media(id),
    PRIMARY KEY(jobId, mediaId)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS pinned_source ON job_media(mediaId);
`)

const statements = new Map()
function sql(text) {
  if (!statements.has(text)) statements.set(text, db.prepare(text))
  return statements.get(text)
}

function transaction(run) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = run()
    db.exec('COMMIT')
    return result
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

export function sync(path) {
  const fd = openSync(path, 'r')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

export function commitMedia(temp, { item, mime, preview }) {
  const dir = sourceDir(item.id)
  mkdirSync(dir)
  renameSync(temp, join(dir, 'source'))
  sync(dir)
  sync(mediaDir)
  sql('INSERT INTO media(id,item,mime,preview) VALUES(?,?,?,?)').run(
    item.id,
    JSON.stringify(item),
    mime,
    preview
  )
}

export function listMedia() {
  return sql('SELECT item FROM media WHERE removed=0 ORDER BY rowid')
    .all()
    .map((r) => JSON.parse(r.item))
}

export function getMedia(id) {
  const row = sql('SELECT * FROM media WHERE id=? AND removed=0').get(id)
  check(row, 'This media file does not exist.', 404)
  return {
    item: JSON.parse(row.item),
    mime: row.mime,
    preview: row.preview,
    path: join(sourceDir(id), 'source')
  }
}

// Deleted sources stay on disk while any queued or active export needs them.
function collect() {
  const rows = sql(`DELETE FROM media WHERE removed=1
    AND NOT EXISTS (SELECT 1 FROM job_media WHERE mediaId=media.id) RETURNING id`).all()
  for (const row of rows) {
    try {
      rmSync(sourceDir(row.id), { recursive: true, force: true })
    } catch (err) {
      console.error('Will retry source cleanup on startup', err.message)
    }
  }
}

export function deleteMedia(id) {
  transaction(() => {
    check(
      !sql('SELECT 1 FROM project_media WHERE mediaId=?').get(id),
      'A project uses this file. Remove it from the timeline first.',
      409
    )
    const result = sql('UPDATE media SET removed=1 WHERE id=? AND removed=0').run(id)
    check(result.changes, 'This media file does not exist.', 404)
  })
  collect()
}

export function listProjects() {
  return sql('SELECT doc FROM projects ORDER BY rowid')
    .all()
    .map((r) => JSON.parse(r.doc))
}

export function getProject(id) {
  const row = sql('SELECT doc FROM projects WHERE id=?').get(id)
  check(row, 'This project does not exist.', 404)
  return JSON.parse(row.doc)
}

export function saveProject(body, existingId) {
  return transaction(() => writeProject(body, existingId || randomUUID(), !!existingId))
}

function writeProject(body, id, updating) {
  const previous = updating && getProject(id)
  if (previous) {
    check(
      body?.version === previous.version,
      'This project was updated elsewhere. Reload to see the latest version.',
      409
    )
    check(body.id === undefined || body.id === id, 'The project ID does not match this project.')
  }
  const refs = validateProject(body, (mediaId) => {
    const source = sql('SELECT item FROM media WHERE id=? AND removed=0').get(mediaId)
    return source && JSON.parse(source.item)
  })
  const project = { ...body, id, version: previous ? previous.version + 1 : 1 }
  sql('INSERT INTO projects(id,doc) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET doc=excluded.doc').run(
    id,
    JSON.stringify(project)
  )
  sql('DELETE FROM project_media WHERE projectId=?').run(id)
  for (const ref of refs) sql('INSERT INTO project_media VALUES(?,?)').run(id, ref)
  return project
}

// Only an explicit UI request initializes the bundled edit. No partial project
// can appear if setup is interrupted, and manually deleted examples stay gone.
export function starter(dir) {
  const created = []
  try {
    return transaction(() => {
      const current = sql('SELECT doc FROM projects ORDER BY rowid LIMIT 1').get()
      const path = join(dir, 'manifest.json')
      if (
        current ||
        sql('SELECT 1 FROM media LIMIT 1').get() ||
        sql("SELECT 1 FROM settings WHERE key='starter'").get() ||
        !existsSync(path)
      ) {
        return { project: current ? JSON.parse(current.doc) : null, media: listMedia() }
      }
      const { project, media } = JSON.parse(readFileSync(path, 'utf8'))
      for (const item of media) {
        check(/^[\da-f-]{36}$/i.test(item.id) && basename(item.name) === item.name, 'Invalid starter media.')
        const temp = join(work, 'studio-' + randomUUID())
        created.push(temp, sourceDir(item.id))
        copyFileSync(join(dir, item.name), temp, constants.COPYFILE_FICLONE)
        sync(temp)
        const mime = item.type === 'audio' ? 'audio/mpeg' : 'video/mp4'
        commitMedia(temp, { item, mime, preview: 'source' })
        // The sample's thumbnails and sound wave are bundled to make the
        // timeline immediately usable, even while a background render is busy.
        for (const file of ['thumb.jpg', 'strip.jpg', 'waveform.json']) {
          const asset = join(dir, 'cache', item.name + '.' + file)
          if (existsSync(asset))
            copyFileSync(asset, join(sourceDir(item.id), file), constants.COPYFILE_FICLONE)
        }
      }
      sql("INSERT INTO settings VALUES('starter','1')").run()
      return { project: writeProject(project, project.id, false), media }
    })
  } catch (error) {
    for (const path of created) rmSync(path, { recursive: true, force: true })
    throw error
  }
}

export function deleteProject(id) {
  check(sql('DELETE FROM projects WHERE id=?').run(id).changes, 'This project does not exist.', 404)
}

const jobQuery = 'SELECT id,projectId,name,createdAt,status,progress,error FROM jobs'
export function listJobs() {
  return sql(jobQuery + ' ORDER BY rowid').all()
}

export function getJob(id) {
  const job = sql(jobQuery + ' WHERE id=?').get(id)
  check(job, 'This export does not exist.', 404)
  return job
}

export function queueJob(projectId) {
  return transaction(() => {
    const project = getProject(projectId)
    const id = randomUUID()
    sql(`INSERT INTO jobs(id,projectId,name,createdAt,snapshot,status)
         VALUES(?,?,?,?,?,'queued')`).run(
      id,
      projectId,
      project.name,
      new Date().toISOString(),
      JSON.stringify(project)
    )
    sql(`INSERT INTO job_media SELECT ?,mediaId FROM project_media WHERE projectId=?`).run(id, projectId)
    return getJob(id)
  })
}

export function takeJob() {
  const row = sql(`UPDATE jobs SET status='running' WHERE id=(
    SELECT id FROM jobs WHERE status='queued' ORDER BY rowid LIMIT 1
  ) RETURNING id,snapshot`).get()
  if (!row) return
  const sources = sql('SELECT item FROM media JOIN job_media ON mediaId=media.id WHERE jobId=?').all(row.id)
  const media = Object.fromEntries(
    sources.map(({ item }) => {
      const source = JSON.parse(item)
      return [source.id, { ...source, path: join(sourceDir(source.id), 'source') }]
    })
  )
  return { id: row.id, project: JSON.parse(row.snapshot), media }
}

export function recordProgress(id, value) {
  sql("UPDATE jobs SET progress=max(progress,?) WHERE status='running' AND id=?").run(value, id)
}

export function finishJob(id, status, error = null) {
  transaction(() => {
    const job = getJob(id)
    check(['queued', 'running'].includes(job.status), 'This export has already ended.', 409)
    sql("UPDATE jobs SET status=?,error=?,progress=?,snapshot='{}' WHERE id=?").run(
      status,
      error,
      status === 'done' ? 1 : job.progress,
      id
    )
    sql('DELETE FROM job_media WHERE jobId=?').run(id)
  })
  collect()
}

// A crash can leave work files, an uncommitted upload or a partially rendered
// job. Only committed database rows and atomically published MP4s are durable.
sql("UPDATE jobs SET status='queued' WHERE status='running'").run()
collect()
for (const name of readdirSync(work)) {
  if (/^studio-[a-zA-Z0-9-]+$/.test(name)) rmSync(join(work, name), { recursive: true, force: true })
}
for (const id of readdirSync(mediaDir)) {
  if (/^[\da-f-]{36}$/.test(id) && !sql('SELECT 1 FROM media WHERE id=?').get(id)) {
    rmSync(sourceDir(id), { recursive: true, force: true })
  }
}
