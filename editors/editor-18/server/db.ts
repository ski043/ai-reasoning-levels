import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { DATA_DIR, ensureDirs } from './config.ts';
import type { ExportJob, Media, Project, ProjectData } from '../shared/types.ts';

ensureDirs();
export const db = new DatabaseSync(join(DATA_DIR, 'cutroom.db'));
db.exec(`
  PRAGMA busy_timeout = 10000;
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
  CREATE TABLE IF NOT EXISTS media (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
    type TEXT NOT NULL, duration REAL, width INTEGER, height INTEGER, has_audio INTEGER NOT NULL,
    fps REAL, status TEXT NOT NULL, progress REAL NOT NULL DEFAULT 0, error TEXT,
    info TEXT NOT NULL, size INTEGER NOT NULL, created INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS projects (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, version INTEGER NOT NULL,
    data TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS exports (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, project_id TEXT NOT NULL,
    status TEXT NOT NULL, progress REAL NOT NULL DEFAULT 0, error TEXT, snapshot TEXT NOT NULL,
    media TEXT NOT NULL, quality TEXT NOT NULL, name TEXT NOT NULL, duration REAL NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, finished INTEGER
  );
`);

export interface MediaInfo {
  ext: string;
  rotation: number;
  hdr: 'pq' | 'hlg' | null;
  channels: number;
  codedWidth: number;
  codedHeight: number;
  grid?: boolean;
}
export interface MediaRecord extends Media { info: MediaInfo; deleted: boolean }

function toMedia(r: any): MediaRecord {
  return {
    id: r.id, name: r.name, type: r.type, duration: r.duration, width: r.width, height: r.height,
    hasAudio: !!r.has_audio, fps: r.fps, status: r.status, progress: r.progress, error: r.error,
    createdAt: r.created, size: r.size, info: JSON.parse(r.info), deleted: !!r.deleted,
  };
}
export function publicMedia(m: MediaRecord): Media {
  const { info, deleted, ...rest } = m;
  return rest;
}

export const mediaStore = {
  insert(m: MediaRecord) {
    db.prepare(`INSERT INTO media (id,name,type,duration,width,height,has_audio,fps,status,progress,error,info,size,created)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(m.id, m.name, m.type, m.duration, m.width, m.height, m.hasAudio ? 1 : 0, m.fps, m.status, m.progress, m.error, JSON.stringify(m.info), m.size, m.createdAt);
  },
  /** Includes deleted media, which may still be needed by a running export. */
  any(id: string): MediaRecord | undefined {
    const r = db.prepare('SELECT * FROM media WHERE id = ?').get(id);
    return r ? toMedia(r) : undefined;
  },
  get(id: string): MediaRecord | undefined {
    const m = this.any(id);
    return m && !m.deleted ? m : undefined;
  },
  list(): MediaRecord[] {
    return db.prepare('SELECT * FROM media WHERE deleted = 0 ORDER BY seq').all().map(toMedia);
  },
  deletedList(): MediaRecord[] {
    return db.prepare('SELECT * FROM media WHERE deleted = 1').all().map(toMedia);
  },
  processing(): MediaRecord[] {
    return db.prepare("SELECT * FROM media WHERE deleted = 0 AND status = 'processing' ORDER BY seq").all().map(toMedia);
  },
  setStatus(id: string, status: string, progress: number, error: string | null) {
    db.prepare('UPDATE media SET status = ?, progress = ?, error = ? WHERE id = ?').run(status, progress, error, id);
  },
  markDeleted(id: string) { db.prepare('UPDATE media SET deleted = 1 WHERE id = ?').run(id); },
  purge(id: string) { db.prepare('DELETE FROM media WHERE id = ?').run(id); },
};

function toProject(r: any): Project {
  return { ...JSON.parse(r.data), id: r.id, version: r.version, createdAt: r.created, updatedAt: r.updated };
}

export const projectStore = {
  insert(id: string, data: ProjectData): Project {
    const now = Date.now();
    db.prepare('INSERT INTO projects (id,version,data,created,updated) VALUES (?,?,?,?,?)').run(id, 1, JSON.stringify(data), now, now);
    return this.get(id)!;
  },
  get(id: string): Project | undefined {
    const r = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    return r ? toProject(r) : undefined;
  },
  list(): Project[] { return db.prepare('SELECT * FROM projects ORDER BY seq').all().map(toProject); },
  /** Saves only if `version` is still current. */
  update(id: string, version: number, data: ProjectData): Project | null {
    const res = db.prepare('UPDATE projects SET data = ?, version = version + 1, updated = ? WHERE id = ? AND version = ?')
      .run(JSON.stringify(data), Date.now(), id, version);
    return res.changes ? this.get(id)! : null;
  },
  delete(id: string): boolean { return db.prepare('DELETE FROM projects WHERE id = ?').run(id).changes > 0; },
};

export interface ExportRecord extends ExportJob {
  snapshot: ProjectData;
  media: MediaRecord[];
  quality: string;
  name: string;
  duration: number;
  attempts: number;
  createdAt: number;
  finishedAt: number | null;
}

function toExport(r: any): ExportRecord {
  return {
    id: r.id, projectId: r.project_id, status: r.status, progress: r.progress, error: r.error,
    snapshot: JSON.parse(r.snapshot), media: JSON.parse(r.media), quality: r.quality, name: r.name,
    duration: r.duration, attempts: r.attempts, createdAt: r.created, finishedAt: r.finished,
  };
}
export function publicExport(e: ExportRecord) {
  return {
    id: e.id, projectId: e.projectId, status: e.status, progress: e.progress, error: e.error,
    name: e.name, duration: e.duration, quality: e.quality, createdAt: e.createdAt, finishedAt: e.finishedAt,
    width: e.snapshot.width, height: e.snapshot.height, fps: e.snapshot.fps,
  };
}

export const exportStore = {
  insert(e: ExportRecord) {
    db.prepare(`INSERT INTO exports (id,project_id,status,progress,error,snapshot,media,quality,name,duration,created)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(e.id, e.projectId, e.status, e.progress, e.error, JSON.stringify(e.snapshot), JSON.stringify(e.media), e.quality, e.name, e.duration, e.createdAt);
  },
  get(id: string): ExportRecord | undefined {
    const r = db.prepare('SELECT * FROM exports WHERE id = ?').get(id);
    return r ? toExport(r) : undefined;
  },
  list(projectId?: string): ExportRecord[] {
    const rows = projectId
      ? db.prepare('SELECT * FROM exports WHERE project_id = ? ORDER BY seq').all(projectId)
      : db.prepare('SELECT * FROM exports ORDER BY seq').all();
    return rows.map(toExport);
  },
  active(): ExportRecord[] {
    return db.prepare("SELECT * FROM exports WHERE status IN ('queued','running') ORDER BY seq").all().map(toExport);
  },
  nextQueued(): ExportRecord | undefined {
    const r = db.prepare("SELECT * FROM exports WHERE status = 'queued' ORDER BY seq LIMIT 1").get();
    return r ? toExport(r) : undefined;
  },
  /** Status changes only apply while the export has not ended. */
  setStatus(id: string, status: ExportJob['status'], error: string | null = null) {
    const ended = status === 'done' || status === 'failed' || status === 'cancelled';
    db.prepare(`UPDATE exports SET status = ?, error = ?, finished = ?, progress = CASE WHEN ? = 'done' THEN 1 ELSE progress END
      WHERE id = ? AND status IN ('queued','running')`).run(status, error, ended ? Date.now() : null, status, id);
  },
  setProgress(id: string, progress: number) {
    db.prepare("UPDATE exports SET progress = MAX(progress, ?) WHERE id = ? AND status = 'running'").run(progress, id);
  },
  countAttempt(id: string) { db.prepare('UPDATE exports SET attempts = attempts + 1 WHERE id = ?').run(id); },
  requeueRunning() { db.exec("UPDATE exports SET status = 'queued' WHERE status = 'running'"); },
};
