import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './config.ts';
import type { ExportInfo, ExportStatus, MediaArtifacts, MediaItem, Project, ProjectData } from '../shared/model.ts';

/** Facts about a source file that rendering needs. */
export interface SourceInfo {
  format: string;
  vcodec?: string;
  acodec?: string;
  /** Display size after rotation and pixel aspect. */
  width?: number;
  height?: number;
  fps?: number;
  videoDuration?: number;
  hdr?: 'hlg' | 'pq';
  alpha?: boolean;
  /** Set when the colour matrix is missing and has to be assumed. */
  matrix?: string;
  channels?: number;
  /** Source file name inside the media folder. */
  file: string;
  /** A re-wrapped copy to work from, for containers that cannot be read from any point. */
  work?: string;
}

export interface MediaRow {
  id: string;
  name: string;
  type: 'video' | 'audio' | 'image';
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  size: number;
  info: SourceInfo;
  status: 'processing' | 'ready' | 'error';
  progress: number;
  error: string | null;
  ready: MediaArtifacts;
  loudness: number | null;
  createdAt: string;
  deleted: boolean;
}

export interface ExportRow {
  id: string;
  projectId: string;
  status: ExportStatus;
  progress: number;
  error: string | null;
  snapshot: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  size: number | null;
  attempts: number;
}

export const newId = (prefix: string): string => `${prefix}_${crypto.randomBytes(9).toString('hex')}`;

type Raw = Record<string, unknown>;

export class Database {
  private db: DatabaseSync;

  constructor(file = path.join(DATA_DIR, 'cutwright.db')) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS media (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, duration REAL, width INTEGER, height INTEGER,
        has_audio INTEGER NOT NULL, size INTEGER NOT NULL, info TEXT NOT NULL, status TEXT NOT NULL,
        progress REAL NOT NULL DEFAULT 0, error TEXT, ready TEXT NOT NULL DEFAULT '{}', loudness REAL,
        created_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY, version INTEGER NOT NULL, data TEXT NOT NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS exports (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL, status TEXT NOT NULL, progress REAL NOT NULL DEFAULT 0,
        error TEXT, snapshot TEXT NOT NULL, created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT,
        size INTEGER, attempts INTEGER NOT NULL DEFAULT 0
      );
    `);
  }

  close(): void {
    this.db.close();
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // ---- media ----

  private mediaFrom(r: Raw): MediaRow {
    return {
      id: r.id as string,
      name: r.name as string,
      type: r.type as MediaRow['type'],
      duration: r.duration as number | null,
      width: r.width as number | null,
      height: r.height as number | null,
      hasAudio: !!r.has_audio,
      size: r.size as number,
      info: JSON.parse(r.info as string),
      status: r.status as MediaRow['status'],
      progress: r.progress as number,
      error: r.error as string | null,
      ready: JSON.parse(r.ready as string),
      loudness: r.loudness as number | null,
      createdAt: r.created_at as string,
      deleted: !!r.deleted,
    };
  }

  insertMedia(m: MediaRow): void {
    this.db
      .prepare(
        `INSERT INTO media (id,name,type,duration,width,height,has_audio,size,info,status,progress,error,ready,loudness,created_at,deleted)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)`,
      )
      .run(
        m.id, m.name, m.type, m.duration, m.width, m.height, m.hasAudio ? 1 : 0, m.size, JSON.stringify(m.info),
        m.status, m.progress, m.error, JSON.stringify(m.ready), m.loudness, m.createdAt,
      );
  }

  media(id: string, includeDeleted = false): MediaRow | undefined {
    const r = this.db.prepare('SELECT * FROM media WHERE id = ?').get(id) as Raw | undefined;
    if (!r || (!includeDeleted && r.deleted)) return undefined;
    return this.mediaFrom(r);
  }

  listMedia(): MediaRow[] {
    return (this.db.prepare('SELECT * FROM media WHERE deleted = 0 ORDER BY rowid').all() as Raw[]).map((r) => this.mediaFrom(r));
  }

  allMediaIds(): Set<string> {
    return new Set((this.db.prepare('SELECT id FROM media').all() as Raw[]).map((r) => r.id as string));
  }

  deletedMedia(): MediaRow[] {
    return (this.db.prepare('SELECT * FROM media WHERE deleted = 1').all() as Raw[]).map((r) => this.mediaFrom(r));
  }

  updateMedia(id: string, patch: Partial<Pick<MediaRow, 'status' | 'progress' | 'error' | 'ready' | 'loudness' | 'duration' | 'deleted' | 'info'>>): void {
    const sets: string[] = [];
    const values: (string | number | null)[] = [];
    const push = (col: string, v: string | number | null) => {
      sets.push(`${col} = ?`);
      values.push(v);
    };
    if (patch.status !== undefined) push('status', patch.status);
    if (patch.progress !== undefined) push('progress', patch.progress);
    if (patch.error !== undefined) push('error', patch.error);
    if (patch.ready !== undefined) push('ready', JSON.stringify(patch.ready));
    if (patch.info !== undefined) push('info', JSON.stringify(patch.info));
    if (patch.loudness !== undefined) push('loudness', patch.loudness);
    if (patch.duration !== undefined) push('duration', patch.duration);
    if (patch.deleted !== undefined) push('deleted', patch.deleted ? 1 : 0);
    if (!sets.length) return;
    this.db.prepare(`UPDATE media SET ${sets.join(', ')} WHERE id = ?`).run(...values, id);
  }

  removeMediaRow(id: string): void {
    this.db.prepare('DELETE FROM media WHERE id = ?').run(id);
  }

  // ---- projects ----

  private projectFrom(r: Raw): Project {
    const data = JSON.parse(r.data as string) as ProjectData;
    return { id: r.id as string, version: r.version as number, ...data };
  }

  insertProject(data: ProjectData): Project {
    const id = newId('p');
    const now = new Date().toISOString();
    this.db
      .prepare('INSERT INTO projects (id, version, data, created_at, updated_at) VALUES (?, 1, ?, ?, ?)')
      .run(id, JSON.stringify(data), now, now);
    return { id, version: 1, ...data };
  }

  project(id: string): Project | undefined {
    const r = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as Raw | undefined;
    return r ? this.projectFrom(r) : undefined;
  }

  listProjects(): Project[] {
    return (this.db.prepare('SELECT * FROM projects ORDER BY rowid').all() as Raw[]).map((r) => this.projectFrom(r));
  }

  projectDates(): Map<string, { createdAt: string; updatedAt: string }> {
    const rows = this.db.prepare('SELECT id, created_at, updated_at FROM projects').all() as Raw[];
    return new Map(rows.map((r) => [r.id as string, { createdAt: r.created_at as string, updatedAt: r.updated_at as string }]));
  }

  updateProject(id: string, version: number, data: ProjectData): void {
    this.db
      .prepare('UPDATE projects SET version = ?, data = ?, updated_at = ? WHERE id = ?')
      .run(version, JSON.stringify(data), new Date().toISOString(), id);
  }

  deleteProject(id: string): boolean {
    return this.db.prepare('DELETE FROM projects WHERE id = ?').run(id).changes > 0;
  }

  // ---- exports ----

  private exportFrom(r: Raw): ExportRow {
    return {
      id: r.id as string,
      projectId: r.project_id as string,
      status: r.status as ExportStatus,
      progress: r.progress as number,
      error: r.error as string | null,
      snapshot: r.snapshot as string,
      createdAt: r.created_at as string,
      startedAt: r.started_at as string | null,
      finishedAt: r.finished_at as string | null,
      size: r.size as number | null,
      attempts: r.attempts as number,
    };
  }

  insertExport(e: ExportRow): void {
    this.db
      .prepare(
        `INSERT INTO exports (id,project_id,status,progress,error,snapshot,created_at,started_at,finished_at,size,attempts)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(e.id, e.projectId, e.status, e.progress, e.error, e.snapshot, e.createdAt, e.startedAt, e.finishedAt, e.size, e.attempts);
  }

  export_(id: string): ExportRow | undefined {
    const r = this.db.prepare('SELECT * FROM exports WHERE id = ?').get(id) as Raw | undefined;
    return r ? this.exportFrom(r) : undefined;
  }

  exportsOf(projectId: string): ExportRow[] {
    return (this.db.prepare('SELECT * FROM exports WHERE project_id = ? ORDER BY rowid DESC').all(projectId) as Raw[]).map((r) =>
      this.exportFrom(r),
    );
  }

  exportsWithStatus(...statuses: ExportStatus[]): ExportRow[] {
    const marks = statuses.map(() => '?').join(',');
    return (this.db.prepare(`SELECT * FROM exports WHERE status IN (${marks}) ORDER BY rowid`).all(...statuses) as Raw[]).map((r) =>
      this.exportFrom(r),
    );
  }

  updateExport(id: string, patch: Partial<Pick<ExportRow, 'status' | 'progress' | 'error' | 'startedAt' | 'finishedAt' | 'size' | 'attempts'>>): void {
    const map: Record<string, string> = { status: 'status', progress: 'progress', error: 'error', startedAt: 'started_at', finishedAt: 'finished_at', size: 'size', attempts: 'attempts' };
    const sets: string[] = [];
    const values: (string | number | null)[] = [];
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      sets.push(`${map[k]} = ?`);
      values.push(v as string | number | null);
    }
    if (sets.length) this.db.prepare(`UPDATE exports SET ${sets.join(', ')} WHERE id = ?`).run(...values, id);
  }
}

export function mediaItem(m: MediaRow): MediaItem {
  return {
    id: m.id,
    name: m.name,
    type: m.type,
    duration: m.duration,
    width: m.width,
    height: m.height,
    hasAudio: m.hasAudio,
    createdAt: m.createdAt,
    size: m.size,
    fps: m.type === 'video' ? (m.info.fps ?? null) : null,
    status: m.status,
    progress: m.progress,
    error: m.error,
    ready: m.ready,
    loudness: m.loudness,
    hasAlpha: !!m.info.alpha,
  };
}

export function exportInfo(e: ExportRow): ExportInfo {
  let name: string | undefined;
  let quality: ExportInfo['quality'];
  try {
    const snap = JSON.parse(e.snapshot) as { project: ProjectData };
    name = snap.project.name;
    quality = snap.project.exportSettings?.quality;
  } catch {
    // A snapshot that cannot be read only costs the display name.
  }
  return {
    id: e.id,
    projectId: e.projectId,
    status: e.status,
    progress: Math.round(e.progress * 1000) / 1000,
    error: e.error,
    createdAt: e.createdAt,
    finishedAt: e.finishedAt,
    size: e.size,
    name,
    quality,
  };
}
