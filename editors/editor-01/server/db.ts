import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { MediaItem, ExportJob, Project, ProjectBody } from '../shared/types.ts';
import type { MediaMeta } from './ff.ts';

export const DATA = resolve(process.env.DATA_DIR || './data');
for (const d of ['', 'media', 'exports', 'tmp']) mkdirSync(join(DATA, d), { recursive: true });
export const mediaDir = (id: string) => join(DATA, 'media', id);
export const exportDir = (id: string) => join(DATA, 'exports', id);

export const db = new DatabaseSync(join(DATA, 'editor.db'));
db.exec(`
PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS media (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL,
  duration REAL, width INTEGER, height INTEGER, has_audio INTEGER NOT NULL, meta TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS projects (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS project_media (project_id TEXT NOT NULL, media_id TEXT NOT NULL, PRIMARY KEY (project_id, media_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS pm_media ON project_media (media_id);
CREATE TABLE IF NOT EXISTS history (project_id TEXT NOT NULL, version INTEGER NOT NULL, saved_at INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (project_id, version));
CREATE TABLE IF NOT EXISTS exports (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, project_id TEXT NOT NULL, data TEXT NOT NULL, options TEXT NOT NULL,
  status TEXT NOT NULL, progress REAL NOT NULL, error TEXT, created_at INTEGER NOT NULL, finished_at INTEGER);
CREATE TABLE IF NOT EXISTS export_media (export_id TEXT NOT NULL, media_id TEXT NOT NULL, PRIMARY KEY (export_id, media_id)) WITHOUT ROWID;
`);

const cache = new Map<string, any>();
const q = (sql: string) => { let s = cache.get(sql); if (!s) cache.set(sql, (s = db.prepare(sql))); return s as ReturnType<DatabaseSync['prepare']>; };
export function tx<T>(f: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export interface MediaRow extends MediaItem { meta: MediaMeta; createdAt: number; deleted: boolean }
const toMedia = (r: any): MediaRow => ({ id: r.id, name: r.name, type: r.type, duration: r.duration, width: r.width, height: r.height, hasAudio: !!r.has_audio, meta: JSON.parse(r.meta), createdAt: r.created_at, deleted: !!r.deleted });
export const publicMedia = (m: MediaRow): MediaItem => ({ id: m.id, name: m.name, type: m.type, duration: m.duration, width: m.width, height: m.height, hasAudio: m.hasAudio });

export const media = {
  insert(m: Omit<MediaRow, 'createdAt' | 'deleted'>) {
    q('INSERT INTO media (id,name,type,duration,width,height,has_audio,meta,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(m.id, m.name, m.type, m.duration, m.width, m.height, m.hasAudio ? 1 : 0, JSON.stringify(m.meta), Date.now());
  },
  get(id: string) { const r = q('SELECT * FROM media WHERE id=? AND deleted=0').get(id); return r ? toMedia(r) : undefined; },
  getAny(id: string) { const r = q('SELECT * FROM media WHERE id=?').get(id); return r ? toMedia(r) : undefined; },
  list: () => q('SELECT * FROM media WHERE deleted=0 ORDER BY seq').all().map(toMedia),
  allIds: () => q('SELECT id FROM media').all().map((r: any) => r.id as string),
  setMeta(id: string, f: (m: MediaMeta) => void) {
    const r = q('SELECT meta FROM media WHERE id=?').get(id) as any; if (!r) return;
    const m = JSON.parse(r.meta); f(m); q('UPDATE media SET meta=? WHERE id=?').run(JSON.stringify(m), id);
  },
  rename: (id: string, name: string) => { q('UPDATE media SET name=? WHERE id=?').run(name, id); },
  usedBy: (id: string) => (q('SELECT p.data FROM project_media m JOIN projects p ON p.id=m.project_id WHERE m.media_id=? LIMIT 1').get(id) as any),
  markDeleted: (id: string) => { q('UPDATE media SET deleted=1 WHERE id=?').run(id); },
  /** Deleted media that no unfinished export still needs. */
  collectable: () => q(`SELECT id FROM media WHERE deleted=1 AND id NOT IN (SELECT em.media_id FROM export_media em JOIN exports e ON e.id=em.export_id WHERE e.status IN ('queued','running'))`).all().map((r: any) => r.id as string),
  purge: (id: string) => { q('DELETE FROM media WHERE id=?').run(id); },
};

const toProject = (r: any): Project => ({ id: r.id, version: r.version, ...JSON.parse(r.data) });
function link(id: string, used: Iterable<string>) {
  q('DELETE FROM project_media WHERE project_id=?').run(id);
  for (const m of used) q('INSERT INTO project_media VALUES (?,?)').run(id, m);
}
export const projects = {
  insert(id: string, body: ProjectBody, used: Iterable<string>) {
    const now = Date.now();
    tx(() => { q('INSERT INTO projects (id,version,data,created_at,updated_at) VALUES (?,1,?,?,?)').run(id, JSON.stringify(body), now, now); link(id, used); });
  },
  get(id: string) { const r = q('SELECT * FROM projects WHERE id=?').get(id); return r ? toProject(r) : undefined; },
  version: (id: string) => (q('SELECT version FROM projects WHERE id=?').get(id) as any)?.version as number | undefined,
  list: () => q('SELECT * FROM projects ORDER BY seq').all().map(toProject),
  summaries: () => q('SELECT * FROM projects ORDER BY updated_at DESC').all().map((r: any) => ({ p: toProject(r), createdAt: r.created_at, updatedAt: r.updated_at })),
  save(id: string, base: number, body: ProjectBody, used: Iterable<string>): boolean {
    return tx(() => {
      const old = q('SELECT version,data,updated_at FROM projects WHERE id=?').get(id) as any;
      if (!old || old.version !== base) return false;
      // Keep an earlier state about every two minutes of work, at most 60 of them.
      const last = q('SELECT MAX(saved_at) t FROM history WHERE project_id=?').get(id) as any;
      if (!last.t || Date.now() - last.t > 120000) {
        q('INSERT OR REPLACE INTO history VALUES (?,?,?,?)').run(id, old.version, Date.now(), old.data);
        q('DELETE FROM history WHERE project_id=? AND version NOT IN (SELECT version FROM history WHERE project_id=? ORDER BY version DESC LIMIT 60)').run(id, id);
      }
      q('UPDATE projects SET version=version+1, data=?, updated_at=? WHERE id=?').run(JSON.stringify(body), Date.now(), id);
      link(id, used);
      return true;
    });
  },
  remove: (id: string) => tx(() => { const r = q('DELETE FROM projects WHERE id=?').run(id); link(id, []); q('DELETE FROM history WHERE project_id=?').run(id); return Number(r.changes) > 0; }),
  history: (id: string) => q('SELECT version,saved_at FROM history WHERE project_id=? ORDER BY version DESC').all(id).map((r: any) => ({ version: r.version, savedAt: r.saved_at })),
  historyGet: (id: string, v: number) => { const r = q('SELECT data FROM history WHERE project_id=? AND version=?').get(id, v) as any; return r ? JSON.parse(r.data) : undefined; },
};

export interface ExportOptions { quality: 'small' | 'standard' | 'high'; height: number | null }
export interface ExportRow extends ExportJob { data: ProjectBody; options: ExportOptions; createdAt: number; finishedAt: number | null }
const toExport = (r: any): ExportRow => ({ id: r.id, projectId: r.project_id, status: r.status, progress: r.progress, error: r.error, data: JSON.parse(r.data), options: JSON.parse(r.options), createdAt: r.created_at, finishedAt: r.finished_at });
export const publicExport = (e: ExportRow): ExportJob => ({ id: e.id, projectId: e.projectId, status: e.status, progress: e.progress, error: e.error });
export const exportsDb = {
  insert(id: string, projectId: string, data: ProjectBody, options: ExportOptions, used: Iterable<string>) {
    tx(() => {
      q('INSERT INTO exports (id,project_id,data,options,status,progress,error,created_at) VALUES (?,?,?,?,?,0,NULL,?)').run(id, projectId, JSON.stringify(data), JSON.stringify(options), 'queued', Date.now());
      for (const m of used) q('INSERT INTO export_media VALUES (?,?)').run(id, m);
    });
  },
  get(id: string) { const r = q('SELECT * FROM exports WHERE id=?').get(id); return r ? toExport(r) : undefined; },
  unfinished: () => q(`SELECT * FROM exports WHERE status IN ('queued','running') ORDER BY seq`).all().map(toExport),
  ofProject: (pid: string) => q('SELECT * FROM exports WHERE project_id=? ORDER BY seq DESC LIMIT 50').all(pid).map(toExport),
  progress: (id: string, p: number) => { q('UPDATE exports SET progress=MAX(progress,?) WHERE id=?').run(p, id); },
  setStatus(id: string, status: string, error: string | null = null) {
    const end = status === 'done' || status === 'failed' || status === 'cancelled';
    q('UPDATE exports SET status=?, error=?, progress=CASE WHEN ?=\'done\' THEN 1 ELSE progress END, finished_at=? WHERE id=?').run(status, error, status, end ? Date.now() : null, id);
  },
};
