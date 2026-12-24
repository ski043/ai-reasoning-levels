import { DatabaseSync } from 'node:sqlite';
import { PATHS, ensureDataDirs } from './config.js';
import type { ExportItem, ExportStatus, MediaItem, MediaType, Project, ProjectBase } from '../shared/types.js';

export interface MediaRecord extends MediaItem {
  filePath: string;
  mimeType: string;
  sizeBytes: number;
}

export interface ExportRecord extends ExportItem {
  projectSnapshot: Project;
  mediaSnapshot: Record<string, { filePath: string; type: MediaType; hasAudio: boolean; duration: number | null }>;
  outputPath: string;
}

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  ensureDataDirs();
  const db = new DatabaseSync(PATHS.dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS media (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      duration REAL,
      width INTEGER,
      height INTEGER,
      has_audio INTEGER NOT NULL,
      file_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      version INTEGER NOT NULL,
      data TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exports (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      project_id TEXT NOT NULL,
      status TEXT NOT NULL,
      progress REAL NOT NULL,
      error TEXT,
      project_snapshot TEXT NOT NULL,
      media_snapshot TEXT NOT NULL,
      output_path TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  dbInstance = db;
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

function rowToMediaRecord(row: Record<string, unknown>): MediaRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    type: String(row.type) as MediaType,
    duration: row.duration === null || row.duration === undefined ? null : Number(row.duration),
    width: row.width === null || row.width === undefined ? null : Number(row.width),
    height: row.height === null || row.height === undefined ? null : Number(row.height),
    hasAudio: Boolean(row.has_audio),
    filePath: String(row.file_path),
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes),
  };
}

export function toPublicMedia(rec: MediaRecord): MediaItem {
  return {
    id: rec.id,
    name: rec.name,
    type: rec.type,
    duration: rec.duration,
    width: rec.width,
    height: rec.height,
    hasAudio: rec.hasAudio,
  };
}

export function insertMedia(rec: MediaRecord): void {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO media (id, name, type, duration, width, height, has_audio, file_path, mime_type, size_bytes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    rec.id,
    rec.name,
    rec.type,
    rec.duration,
    rec.width,
    rec.height,
    rec.hasAudio ? 1 : 0,
    rec.filePath,
    rec.mimeType,
    rec.sizeBytes,
    Date.now()
  );
}

export function listMedia(): MediaRecord[] {
  const db = getDb();
  const rows = db.prepare(`SELECT * FROM media ORDER BY seq ASC`).all() as Record<string, unknown>[];
  return rows.map(rowToMediaRecord);
}

export function getMediaById(id: string): MediaRecord | null {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM media WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  return row ? rowToMediaRecord(row) : null;
}

export function deleteMediaById(id: string): boolean {
  const db = getDb();
  const res = db.prepare(`DELETE FROM media WHERE id = ?`).run(id);
  return Number(res.changes) > 0;
}

export function isMediaUsedByAnyProject(mediaId: string): boolean {
  const projects = listProjects();
  for (const p of projects) {
    if (p.clips.some((c) => c.mediaId === mediaId)) return true;
    if (p.audio.some((a) => a.mediaId === mediaId)) return true;
  }
  return false;
}

function rowToProject(row: Record<string, unknown>): Project {
  const parsed = JSON.parse(String(row.data)) as ProjectBase;
  return {
    ...parsed,
    id: String(row.id),
    version: Number(row.version),
  };
}

export function insertProject(id: string, base: ProjectBase): Project {
  const db = getDb();
  const now = Date.now();
  const project: Project = { ...base, id, version: 1 };
  const data = JSON.stringify(base);
  db.prepare(`
    INSERT INTO projects (id, version, data, created_at, updated_at)
    VALUES (?, 1, ?, ?, ?)
  `).run(id, data, now, now);
  return project;
}

export function listProjects(): Project[] {
  const db = getDb();
  const rows = db.prepare(`SELECT * FROM projects ORDER BY seq ASC`).all() as Record<string, unknown>[];
  return rows.map(rowToProject);
}

export function getProjectById(id: string): Project | null {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM projects WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  return row ? rowToProject(row) : null;
}

export function updateProjectWithVersion(
  id: string,
  expectedVersion: number,
  base: ProjectBase
): { status: 'ok'; project: Project } | { status: 'not_found' } | { status: 'conflict' } {
  const db = getDb();
  const existing = db.prepare(`SELECT version FROM projects WHERE id = ?`).get(id) as
    | { version: number }
    | undefined;
  if (!existing) return { status: 'not_found' };
  if (Number(existing.version) !== expectedVersion) return { status: 'conflict' };

  const nextVersion = expectedVersion + 1;
  const res = db
    .prepare(`UPDATE projects SET version = ?, data = ?, updated_at = ? WHERE id = ? AND version = ?`)
    .run(nextVersion, JSON.stringify(base), Date.now(), id, expectedVersion);

  if (Number(res.changes) === 0) return { status: 'conflict' };
  return {
    status: 'ok',
    project: {
      ...base,
      id,
      version: nextVersion,
    },
  };
}

export function deleteProjectById(id: string): boolean {
  const db = getDb();
  const res = db.prepare(`DELETE FROM projects WHERE id = ?`).run(id);
  return Number(res.changes) > 0;
}

function rowToExportRecord(row: Record<string, unknown>): ExportRecord {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    status: String(row.status) as ExportStatus,
    progress: Number(row.progress),
    error: row.error === null || row.error === undefined ? null : String(row.error),
    projectSnapshot: JSON.parse(String(row.project_snapshot)) as Project,
    mediaSnapshot: JSON.parse(String(row.media_snapshot)),
    outputPath: String(row.output_path),
  };
}

export function toPublicExport(rec: ExportRecord): ExportItem {
  return {
    id: rec.id,
    projectId: rec.projectId,
    status: rec.status,
    progress: rec.progress,
    error: rec.error,
  };
}

export function insertExport(rec: ExportRecord): void {
  const db = getDb();
  const now = Date.now();
  db.prepare(`
    INSERT INTO exports (id, project_id, status, progress, error, project_snapshot, media_snapshot, output_path, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    rec.id,
    rec.projectId,
    rec.status,
    rec.progress,
    rec.error,
    JSON.stringify(rec.projectSnapshot),
    JSON.stringify(rec.mediaSnapshot),
    rec.outputPath,
    now,
    now
  );
}

export function getExportById(id: string): ExportRecord | null {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM exports WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  return row ? rowToExportRecord(row) : null;
}

export function listQueuedExports(): ExportRecord[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM exports WHERE status = 'queued' ORDER BY seq ASC`)
    .all() as Record<string, unknown>[];
  return rows.map(rowToExportRecord);
}

export function resetRunningExportsToQueued(): void {
  const db = getDb();
  db.prepare(`UPDATE exports SET status = 'queued', updated_at = ? WHERE status = 'running'`).run(Date.now());
}

export function updateExportStatus(
  id: string,
  status: ExportStatus,
  progress?: number,
  error?: string | null
): ExportRecord | null {
  const db = getDb();
  const current = getExportById(id);
  if (!current) return null;
  // Never let progress go down
  const nextProgress =
    progress === undefined ? current.progress : Math.max(current.progress, Math.min(1, Math.max(0, progress)));
  const nextError = error === undefined ? current.error : error;
  db.prepare(`UPDATE exports SET status = ?, progress = ?, error = ?, updated_at = ? WHERE id = ?`).run(
    status,
    nextProgress,
    nextError,
    Date.now(),
    id
  );
  return getExportById(id);
}
