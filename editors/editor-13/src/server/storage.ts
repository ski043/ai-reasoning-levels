import { randomUUID } from 'node:crypto'
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import {
  type Asset,
  type AssetMap,
  duration,
  frameCeil,
  type HistoryJob,
  type Job,
  type Media,
  mediaIds,
  type Project,
  projectMedia,
  type SavedVersion,
} from '../shared/model'
import { HttpError, invalid, missing, validateProject } from '../shared/validation'

export const root = resolve(process.env.DATA_DIR || 'data')
export const mediaDir = join(root, 'media')
export const exportDir = join(root, 'exports')
export const scratch = join(root, 'work')
export const original = (id: string) => join(mediaDir, id + '.source')
export const output = (id: string) => join(exportDir, id + '.mp4')
export const sidecar = (id: string, kind: string) => join(mediaDir, id + '.' + kind)
export const tempOutput = (id: string) => join(scratch, id + '.mp4')
export function publish(from: string, to: string) {
  const fd = openSync(from, 'r')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  renameSync(from, to)
  const dir = openSync(dirname(to), 'r')
  try {
    fsyncSync(dir)
  } finally {
    closeSync(dir)
  }
}

export function publicMedia(m: Asset): Media {
  const { id, name, type, duration, width, height, hasAudio } = m
  return { id, name, type, duration, width, height, hasAudio }
}

type Row = { data: string }
type JobRow = Job & { snapshot: string; created: number }
export class Storage {
  db: DatabaseSync
  constructor() {
    for (const path of [mediaDir, exportDir, scratch]) mkdirSync(path, { recursive: true })
    this.db = new DatabaseSync(join(root, 'cutroom.sqlite'))
    this.db.exec(`
      PRAGMA busy_timeout = 10000;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, data TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS prepared_uploads (
        id TEXT PRIMARY KEY, filename TEXT NOT NULL, data TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS versions (
        projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        version INTEGER NOT NULL, name TEXT NOT NULL, created INTEGER NOT NULL, duration REAL NOT NULL,
        items INTEGER NOT NULL, media TEXT NOT NULL, snapshot BLOB NOT NULL, PRIMARY KEY(projectId,version)
      );
      CREATE TABLE IF NOT EXISTS exports (
        id TEXT PRIMARY KEY, projectId TEXT NOT NULL, status TEXT NOT NULL, progress REAL NOT NULL,
        error TEXT, snapshot TEXT NOT NULL, created INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS export_details (
        id TEXT PRIMARY KEY REFERENCES exports(id) ON DELETE CASCADE, name TEXT NOT NULL,
        version INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, duration REAL NOT NULL, bytes INTEGER
      );
      CREATE TABLE IF NOT EXISTS export_windows(
        id TEXT PRIMARY KEY REFERENCES exports(id) ON DELETE CASCADE,
        firstFrame INTEGER NOT NULL, endFrame INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS refs(
        kind TEXT NOT NULL, owner TEXT NOT NULL, mediaId TEXT NOT NULL REFERENCES media(id),
        PRIMARY KEY(kind,owner,mediaId)
      );
      CREATE INDEX IF NOT EXISTS media_refs ON refs(mediaId);
      CREATE INDEX IF NOT EXISTS export_status ON exports(status);
      CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
    `)
  }
  atomic<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  addMedia(asset: Asset) {
    this.db.prepare('INSERT INTO media(id,data) VALUES (?,?)').run(asset.id, JSON.stringify(asset))
    return asset
  }
  // SQLite and rename cannot share a transaction. Journal fully validated
  // uploads first, then publish the file and acknowledge it in one DB commit.
  // A restart can replay either rename before cleaning partial request bodies.
  ingest(asset: Asset, path: string) {
    const filename = basename(path)
    this.db
      .prepare('INSERT INTO prepared_uploads VALUES (?,?,?)')
      .run(asset.id, filename, JSON.stringify(asset))
    this.publishAsset(asset, filename)
  }
  private publishAsset(asset: Asset, filename: string) {
    const id = asset.id
    if (!/^[0-9a-f-]{36}\.upload$/.test(filename)) throw new Error('Invalid prepared upload name')
    if (asset.type !== 'audio' && !existsSync(sidecar(id, 'poster.jpg')))
      publish(join(scratch, id + '.jpg'), sidecar(id, 'poster.jpg'))
    if (!existsSync(original(id))) publish(join(scratch, filename), original(id))
    this.atomic(() => {
      if (!this.lookup(id, true)) this.addMedia(asset)
      this.db.prepare('DELETE FROM prepared_uploads WHERE id=?').run(id)
    })
  }
  updateAsset(asset: Asset) {
    this.db.prepare('UPDATE media SET data=? WHERE id=?').run(JSON.stringify(asset), asset.id)
  }
  lookup(id: string, includeDeleted = false): Asset | undefined {
    const row = this.db
      .prepare('SELECT data FROM media WHERE id=? AND (deleted=0 OR ?)')
      .get(id, Number(includeDeleted)) as Row | undefined
    if (row) return JSON.parse(row.data)
  }
  media(id: string) {
    const m = this.lookup(id)
    if (!m) throw missing('Media')
    return m
  }
  listMedia(): Asset[] {
    return this.db
      .prepare('SELECT data FROM media WHERE deleted=0 ORDER BY rowid')
      .all()
      .map(r => JSON.parse(String(r.data)))
  }
  removeMedia(id: string) {
    this.atomic(() => {
      this.media(id)
      if (this.db.prepare("SELECT 1 FROM refs WHERE mediaId=? AND kind='project'").get(id))
        throw new HttpError(409, 'This file is used in a project. Remove it from timelines and bins first.')
      this.db.prepare('UPDATE media SET deleted=1 WHERE id=?').run(id)
    })
    this.collect()
  }
  // A snapshot owns its sources until the job reaches a terminal state.
  collect() {
    const victims = this.db
      .prepare(
        'SELECT id FROM media WHERE deleted=1 AND NOT EXISTS (SELECT 1 FROM refs WHERE mediaId=media.id)',
      )
      .all()
    for (const { id } of victims) {
      for (const suffix of [
        'source',
        'poster.jpg',
        'strip.jpg',
        'proxy.mp4',
        'proxy.webm',
        'proxy.m4a',
        'proxy.png',
        'wave.json',
      ])
        rmSync(sidecar(String(id), suffix), { force: true })
      this.db.prepare('DELETE FROM media WHERE id=?').run(id)
    }
  }
  listProjects(): Project[] {
    return this.db
      .prepare('SELECT data FROM projects ORDER BY rowid')
      .all()
      .map(r => JSON.parse(String(r.data)))
  }
  project(id: string): Project {
    const row = this.db.prepare('SELECT data FROM projects WHERE id=?').get(id) as Row | undefined
    if (!row) throw missing('Project')
    return JSON.parse(row.data)
  }
  refs(kind: string, id: string, p?: Project) {
    this.db.prepare('DELETE FROM refs WHERE kind=? AND owner=?').run(kind, id)
    if (!p) return
    const add = this.db.prepare('INSERT INTO refs(kind,owner,mediaId) VALUES(?,?,?)')
    for (const asset of kind === 'export' ? mediaIds(p) : projectMedia(p)) add.run(kind, id, asset)
  }
  private archive(p: Project, data: string) {
    const count = p.clips.length + p.audio.length + p.titles.length + (p.overlays?.length || 0)
    const packed = deflateRawSync(data, { level: 1 })
    this.db
      .prepare('INSERT INTO versions VALUES (?,?,?,?,?,?,?,?)')
      .run(p.id, p.version, p.name, Date.now(), duration(p), count, JSON.stringify(projectMedia(p)), packed)
    // The most recent 30 saves plus one save from each of 24 earlier editing
    // hours. Deleting a project also removes its version history.
    if (p.version > 30)
      this.db
        .prepare(
          `
      DELETE FROM versions WHERE projectId=? AND version<=? AND version NOT IN (
        SELECT max(version) FROM versions WHERE projectId=? AND version<=?
        GROUP BY created/3600000 ORDER BY max(version) DESC LIMIT 24
      )`,
        )
        .run(p.id, p.version - 30, p.id, p.version - 30)
  }
  versions(id: string): SavedVersion[] {
    if (!this.db.prepare('SELECT 1 FROM projects WHERE id=?').get(id)) throw missing('Project')
    // Old revisions are recoverable while their files remain in the library.
    // They never prevent deliberate deletion of an otherwise unused source.
    return this.db
      .prepare(
        `
      SELECT v.version,v.name,v.created,v.duration,v.items,(
        SELECT count(*) FROM json_each(v.media) m WHERE NOT EXISTS
          (SELECT 1 FROM media WHERE id=m.value AND deleted=0)
      ) AS missing FROM versions v WHERE projectId=? ORDER BY v.version DESC`,
      )
      .all(id) as SavedVersion[]
  }
  version(id: string, n: number): Project {
    const row = this.db.prepare('SELECT snapshot FROM versions WHERE projectId=? AND version=?').get(id, n)
    if (!row) throw missing('Project version')
    return JSON.parse(inflateRawSync(row.snapshot as Uint8Array).toString())
  }
  storeProject(input: Project, id?: string): Project {
    const old = id ? this.project(id) : undefined
    if (old && input?.version !== old.version)
      throw new HttpError(409, 'This project has a newer version. Reload it before saving again.')
    const cache = new Map<string, Asset>()
    validateProject(input, key => {
      if (!cache.has(key)) cache.set(key, this.lookup(key)!)
      return cache.get(key)
    })
    const p = { ...input, id: id ?? randomUUID(), version: (old?.version ?? 0) + 1 }
    const data = JSON.stringify(p)
    this.db
      .prepare('INSERT INTO projects(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data')
      .run(p.id, data)
    this.archive(p, data)
    this.refs('project', p.id, p)
    return p
  }
  saveProject(input: Project, id?: string) {
    return this.atomic(() => this.storeProject(input, id))
  }
  removeProject(id: string) {
    this.atomic(() => {
      this.project(id)
      this.refs('project', id)
      this.db.prepare('DELETE FROM projects WHERE id=?').run(id)
    })
  }
  queue(projectId: string, range?: [number, number]) {
    return this.atomic(() => {
      const p = this.project(projectId),
        id = randomUUID()
      this.db
        .prepare("INSERT INTO exports VALUES(?,?,'queued',0,NULL,?,?)")
        .run(id, projectId, JSON.stringify(p), Date.now())
      if (range) {
        const [a, b] = range
        const first = frameCeil(a, p.fps),
          end = frameCeil(b, p.fps)
        if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b > duration(p) + 1e-6 || first >= end)
          throw invalid('Choose an export range of at least one frame within the timeline.')
        this.db.prepare('INSERT INTO export_windows VALUES (?,?,?)').run(id, first, end)
      }
      this.exportDetails(id, p)
      this.refs('export', id, p)
      return this.job(id)
    })
  }
  private exportDetails(id: string, p: Project) {
    const range = this.db.prepare('SELECT firstFrame,endFrame FROM export_windows WHERE id=?').get(id)
    const length = range ? (Number(range.endFrame) - Number(range.firstFrame)) / p.fps : duration(p)
    const size = statSync(output(id), { throwIfNoEntry: false })?.size ?? null
    this.db
      .prepare('INSERT INTO export_details VALUES (?,?,?,?,?,?,?)')
      .run(id, p.name, p.version, p.width, p.height, length, size)
  }
  download(id: string) {
    const row = this.db
      .prepare('SELECT e.status,d.name FROM exports e JOIN export_details d USING(id) WHERE id=?')
      .get(id)
    if (!row) throw missing('Export')
    if (row.status !== 'done') throw new HttpError(409, 'This video is not ready for download.')
    return String(row.name)
  }
  job(id: string): Job {
    const row = this.db
      .prepare('SELECT id,projectId,status,progress,error FROM exports WHERE id=?')
      .get(id) as Job | undefined
    if (!row) throw missing('Export')
    return row
  }
  history(): HistoryJob[] {
    // Polling a queue must not pull old multi-megabyte edit snapshots through
    // the HTTP event loop, even after hundreds of exports.
    const rows = this.db
      .prepare(
        `
      SELECT e.id,e.projectId,e.status,e.progress,e.error,e.created,d.name,d.version,d.width,d.height,d.duration,d.bytes
      FROM exports e JOIN export_details d USING(id) ORDER BY e.rowid DESC`,
      )
      .all()
    return rows.map(row => ({ ...row, bytes: row.bytes ?? undefined })) as HistoryJob[]
  }
  next() {
    return this.atomic(() => {
      const row = this.db
        .prepare("SELECT * FROM exports WHERE status='queued' ORDER BY rowid LIMIT 1")
        .get() as JobRow | undefined
      if (!row) return
      this.db.prepare("UPDATE exports SET status='running' WHERE id=?").run(row.id)
      const project: Project = JSON.parse(row.snapshot)
      const assets: AssetMap = {}
      for (const id of mediaIds(project)) assets[id] = this.lookup(id, true)!
      const range = this.db.prepare('SELECT firstFrame,endFrame FROM export_windows WHERE id=?').get(row.id)
      return { id: row.id, project, assets, range }
    })
  }
  progress(id: string, value: number) {
    this.db
      .prepare("UPDATE exports SET progress=MAX(progress,?) WHERE id=? AND status='running'")
      .run(Math.min(0.999, value), id)
  }
  finish(id: string, status: 'done' | 'failed' | 'cancelled', message: string | null = null) {
    const job = this.atomic(() => {
      const job = this.job(id)
      if (!['queued', 'running'].includes(job.status))
        throw new HttpError(409, 'This export has already ended.')
      this.db
        .prepare('UPDATE exports SET status=?,progress=?,error=? WHERE id=?')
        .run(status, status === 'done' ? 1 : job.progress, message, id)
      if (status === 'done')
        this.db.prepare('UPDATE export_details SET bytes=? WHERE id=?').run(statSync(output(id)).size, id)
      this.refs('export', id)
      return this.job(id)
    })
    this.collect()
    return job
  }
  recover() {
    // Backfill databases created before versioning and the export index.
    for (const row of this.db
      .prepare(
        'SELECT data FROM projects p WHERE NOT EXISTS (SELECT 1 FROM versions v WHERE v.projectId=p.id)',
      )
      .all()) {
      this.archive(JSON.parse(String(row.data)), String(row.data))
    }
    for (const row of this.db
      .prepare('SELECT e.id FROM exports e LEFT JOIN export_details d USING(id) WHERE d.id IS NULL')
      .all()) {
      const old = this.db.prepare('SELECT snapshot FROM exports WHERE id=?').get(row.id)!
      this.exportDetails(String(row.id), JSON.parse(String(old.snapshot)))
    }
    this.db.prepare("DELETE FROM refs WHERE kind IN ('backup','still')").run()
    const prepared = this.db.prepare('SELECT id,filename,data FROM prepared_uploads ORDER BY rowid').all()
    for (const row of prepared) {
      const asset: Asset = JSON.parse(String(row.data))
      const filename = String(row.filename)
      if (!existsSync(original(asset.id)) && !existsSync(join(scratch, filename))) {
        this.db.prepare('DELETE FROM prepared_uploads WHERE id=?').run(asset.id)
        continue
      }
      this.publishAsset(asset, filename)
    }
    const rows = this.db.prepare("SELECT id FROM exports WHERE status IN ('queued','running')").all()
    for (const { id } of rows) {
      if (existsSync(output(String(id)))) this.finish(String(id), 'done')
      else this.db.prepare("UPDATE exports SET status='queued' WHERE id=?").run(id)
    }
    this.collect()
  }
}
