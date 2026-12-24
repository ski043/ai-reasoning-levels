import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import type { ExportOptions, ExportStatus, MediaItem, Project } from '../shared/types.ts'
import { usedMedia } from '../shared/validate.ts'
import { DATA, dirs } from './config.ts'

for (const d of [DATA, ...Object.values(dirs)]) fs.mkdirSync(d, { recursive: true })

const db = new DatabaseSync(path.join(DATA, 'kerf.sqlite'))
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
  PRAGMA busy_timeout = 8000;
  PRAGMA foreign_keys = OFF;
  CREATE TABLE IF NOT EXISTS media (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, type TEXT NOT NULL,
    duration REAL, width INTEGER, height INTEGER, has_audio INTEGER NOT NULL, info TEXT NOT NULL,
    created_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS projects (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, version INTEGER NOT NULL, data TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS project_media (project_id TEXT NOT NULL, media_id TEXT NOT NULL, PRIMARY KEY (project_id, media_id)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS project_media_by_media ON project_media (media_id);
  CREATE TABLE IF NOT EXISTS versions (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS versions_by_project ON versions (project_id, seq);
  CREATE TABLE IF NOT EXISTS exports (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, project_id TEXT NOT NULL, status TEXT NOT NULL,
    progress REAL NOT NULL, error TEXT, project TEXT NOT NULL, options TEXT NOT NULL, created_at TEXT NOT NULL,
    finished_at TEXT, size INTEGER);
  CREATE TABLE IF NOT EXISTS export_media (export_id TEXT NOT NULL, media_id TEXT NOT NULL, PRIMARY KEY (export_id, media_id)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS luts (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
`)

const cache = new Map<string, StatementSync>()
const q = (sql: string) => { let s = cache.get(sql); if (!s) { s = db.prepare(sql); cache.set(sql, s) } return s }
type Row = Record<string, any>
const get = (sql: string, ...a: any[]) => q(sql).get(...a) as Row | undefined
const all = (sql: string, ...a: any[]) => q(sql).all(...a) as Row[]
const run = (sql: string, ...a: any[]) => Number(q(sql).run(...a).changes)
function tx<T>(f: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try { const r = f(); db.exec('COMMIT'); return r } catch (e) { db.exec('ROLLBACK'); throw e }
}
const now = () => new Date().toISOString()
export const newId = () => randomUUID()

// ---------------------------------------------------------------- media

/** What only the server needs to know about a file. */
export interface MediaInternal {
  start: number                 // start time of the container
  matrix: string                // colour matrix to read the file with
  hdr: boolean
  alpha: boolean
  alphaDecoder?: string
  srcFps: number                // fastest rate in the file
  raster?: 'svg' | 'webp'       // turned into raster.png, because ffmpeg cannot read it
  size?: [number, number]       // the real size of raster.png
  work?: string                 // a copy of the streams in a file that can be searched exactly
  interlaced?: boolean
  still: boolean
  video: number                 // stream numbers, -1 = none
  audio: number
}
export type MediaRow = MediaItem & { internal: MediaInternal; deleted: boolean }

const toMedia = (r: Row): MediaRow => ({
  id: r.id, name: r.name, type: r.type, duration: r.duration, width: r.width, height: r.height, hasAudio: !!r.has_audio,
  createdAt: r.created_at, deleted: !!r.deleted, ...JSON.parse(r.info),
})
const mediaCache = new Map<string, MediaRow>()

export const media = {
  insert(m: MediaRow) {
    const { id, name, type, duration, width, height, hasAudio, createdAt, deleted, ...info } = m
    run('INSERT INTO media (id, name, type, duration, width, height, has_audio, info, created_at) VALUES (?,?,?,?,?,?,?,?,?)', id, name, type, duration, width, height, hasAudio ? 1 : 0, JSON.stringify(info), createdAt ?? now())
  },
  /** Also finds deleted media that an export may still need. */
  any(id: string): MediaRow | undefined {
    let m = mediaCache.get(id)
    if (!m) { const r = get('SELECT * FROM media WHERE id = ?', id); if (!r) return undefined; m = toMedia(r); mediaCache.set(id, m) }
    return m
  },
  get(id: string): MediaRow | undefined { const m = this.any(id); return m && !m.deleted ? m : undefined },
  list: () => all('SELECT * FROM media WHERE deleted = 0 ORDER BY seq').map(toMedia),
  rename(id: string, name: string) { run('UPDATE media SET name = ? WHERE id = ?', name, id); mediaCache.delete(id) },
  usedBy: (id: string) => all('SELECT p.data FROM project_media m JOIN projects p ON p.id = m.project_id WHERE m.media_id = ? LIMIT 3', id).map((r) => JSON.parse(r.data).name as string),
  /** Hides the item. Its files go away once no unfinished export needs them. */
  remove(id: string): 'gone' | 'used' | 'done' {
    return tx(() => {
      if (!get('SELECT 1 FROM media WHERE id = ? AND deleted = 0', id)) return 'gone'
      if (get('SELECT 1 FROM project_media WHERE media_id = ? LIMIT 1', id)) return 'used'
      run('UPDATE media SET deleted = 1 WHERE id = ?', id)
      mediaCache.delete(id)
      return 'done'
    })
  },
  /** Deleted items that nothing needs any more. */
  garbage: () => all(`SELECT id FROM media WHERE deleted = 1 AND id NOT IN (
    SELECT m.media_id FROM export_media m JOIN exports e ON e.id = m.export_id WHERE e.status IN ('queued','running'))`).map((r) => r.id as string),
  forget(id: string) { run('DELETE FROM media WHERE id = ? AND deleted = 1', id); mediaCache.delete(id) },
}

// ---------------------------------------------------------------- projects

const toProject = (r: Row): Project => ({ ...JSON.parse(r.data), id: r.id, version: r.version, createdAt: r.created_at, updatedAt: r.updated_at })
function pack(p: Project): string {
  const { id, version, createdAt, updatedAt, ...rest } = p
  return JSON.stringify(rest)
}
function setUses(id: string, p: Project) {
  run('DELETE FROM project_media WHERE project_id = ?', id)
  for (const m of usedMedia(p)) run('INSERT INTO project_media (project_id, media_id) VALUES (?, ?)', id, m)
}

export const projects = {
  list: () => all('SELECT * FROM projects ORDER BY seq').map(toProject),
  get(id: string) { const r = get('SELECT * FROM projects WHERE id = ?', id); return r && toProject(r) },
  create(p: Project): Project {
    const id = newId(), t = now()
    tx(() => { run('INSERT INTO projects (id, version, data, created_at, updated_at) VALUES (?, 1, ?, ?, ?)', id, pack(p), t, t); setUses(id, p) })
    return this.get(id) as Project
  },
  /** Saves if `version` is still the current one. */
  update(id: string, version: number, p: Project): 'missing' | 'conflict' | Project {
    const r = tx(() => {
      const old = get('SELECT version, data, updated_at FROM projects WHERE id = ?', id)
      if (!old) return 'missing' as const
      if (old.version !== version) return 'conflict' as const
      const t = now()
      // Keep an older state every few minutes, so people can go back.
      const last = get('SELECT created_at FROM versions WHERE project_id = ? ORDER BY seq DESC LIMIT 1', id)
      if (!last || Date.now() - Date.parse(last.created_at) > 120_000) {
        run('INSERT INTO versions (project_id, version, data, created_at) VALUES (?, ?, ?, ?)', id, old.version, old.data, old.updated_at === last?.created_at ? t : old.updated_at)
        run('DELETE FROM versions WHERE project_id = ? AND seq NOT IN (SELECT seq FROM versions WHERE project_id = ? ORDER BY seq DESC LIMIT 60)', id, id)
      }
      run('UPDATE projects SET version = version + 1, data = ?, updated_at = ? WHERE id = ?', pack(p), t, id)
      setUses(id, p)
      return null
    })
    return r ?? (this.get(id) as Project)
  },
  remove(id: string): boolean {
    return tx(() => { run('DELETE FROM project_media WHERE project_id = ?', id); run('DELETE FROM versions WHERE project_id = ?', id); return run('DELETE FROM projects WHERE id = ?', id) > 0 })
  },
  versions: (id: string) => all('SELECT seq, version, created_at, data FROM versions WHERE project_id = ? ORDER BY seq DESC', id).map((r) => { const d = JSON.parse(r.data); return { seq: r.seq as number, version: r.version as number, createdAt: r.created_at as string, clips: d.clips.length + (d.overlays?.length ?? 0) + d.audio.length + d.titles.length } }),
  versionAt(id: string, seq: number) { const r = get('SELECT data FROM versions WHERE project_id = ? AND seq = ?', id, seq); return r && JSON.parse(r.data) },
}

// ---------------------------------------------------------------- exports

export interface ExportRow { id: string; projectId: string; status: ExportStatus; progress: number; error: string | null; project: Project; options: ExportOptions; createdAt: string; finishedAt: string | null; size: number | null }
const toExport = (r: Row): ExportRow => ({
  id: r.id, projectId: r.project_id, status: r.status, progress: r.progress, error: r.error, project: JSON.parse(r.project), options: JSON.parse(r.options),
  createdAt: r.created_at, finishedAt: r.finished_at, size: r.size,
})

export const exportsDb = {
  create(p: Project, options: ExportOptions): ExportRow {
    const id = newId()
    tx(() => {
      run('INSERT INTO exports (id, project_id, status, progress, project, options, created_at) VALUES (?, ?, ?, 0, ?, ?, ?)', id, p.id, 'queued', JSON.stringify(p), JSON.stringify(options), now())
      for (const m of usedMedia(p)) run('INSERT INTO export_media (export_id, media_id) VALUES (?, ?)', id, m)
    })
    return this.get(id) as ExportRow
  },
  get(id: string) { const r = get('SELECT * FROM exports WHERE id = ?', id); return r && toExport(r) },
  list: (projectId?: string) => (projectId ? all('SELECT * FROM exports WHERE project_id = ? ORDER BY seq DESC LIMIT 100', projectId) : all('SELECT * FROM exports ORDER BY seq DESC LIMIT 100')).map(toExport),
  open: () => all("SELECT * FROM exports WHERE status IN ('queued','running') ORDER BY seq").map(toExport),
  /** Changes an export that has not ended. Returns false if it has. */
  set(id: string, status: ExportStatus, progress: number, error: string | null = null, size: number | null = null): boolean {
    const ended = status !== 'queued' && status !== 'running'
    return run("UPDATE exports SET status = ?, progress = MAX(progress, ?), error = ?, size = ?, finished_at = ? WHERE id = ? AND status IN ('queued','running')", status, progress, error, size, ended ? now() : null, id) > 0
  },
  remove(id: string) { run('DELETE FROM export_media WHERE export_id = ?', id); run('DELETE FROM exports WHERE id = ?', id) },
}

export const luts = {
  add(id: string, name: string) { run('INSERT INTO luts (id, name) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name', id, name) },
  list: () => all('SELECT id, name FROM luts ORDER BY seq') as { id: string; name: string }[],
}
export const closeDb = () => db.close()
