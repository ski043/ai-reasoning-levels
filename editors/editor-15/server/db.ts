import { DatabaseSync } from 'node:sqlite';
import { DB_PATH, ensureDataDirs } from './config.js';
import type {
  ExportItem,
  ExportRow,
  ExportStatus,
  MediaItem,
  MediaRow,
  MediaType,
  Project,
  ProjectData,
} from './types.js';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  ensureDataDirs();
  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      duration REAL,
      width INTEGER,
      height INTEGER,
      has_audio INTEGER NOT NULL,
      file_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      version INTEGER NOT NULL,
      data_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exports (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      status TEXT NOT NULL,
      progress REAL NOT NULL DEFAULT 0,
      error TEXT,
      snapshot_json TEXT NOT NULL,
      output_path TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_exports_project_id ON exports(project_id);
    CREATE INDEX IF NOT EXISTS idx_exports_status ON exports(status);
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

export function toPublicMedia(row: MediaRow): MediaItem {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    duration: row.duration,
    width: row.width,
    height: row.height,
    hasAudio: row.hasAudio,
  };
}

function mapMediaRow(raw: Record<string, unknown>): MediaRow {
  return {
    id: String(raw.id),
    name: String(raw.name),
    type: String(raw.type) as MediaType,
    duration: raw.duration === null || raw.duration === undefined ? null : Number(raw.duration),
    width: raw.width === null || raw.width === undefined ? null : Number(raw.width),
    height: raw.height === null || raw.height === undefined ? null : Number(raw.height),
    hasAudio: Number(raw.has_audio) === 1,
    filePath: String(raw.file_path),
    mimeType: String(raw.mime_type),
    size: Number(raw.size),
    createdAt: Number(raw.created_at),
  };
}

export function insertMedia(row: MediaRow): void {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO media (id, name, type, duration, width, height, has_audio, file_path, mime_type, size, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    row.id,
    row.name,
    row.type,
    row.duration,
    row.width,
    row.height,
    row.hasAudio ? 1 : 0,
    row.filePath,
    row.mimeType,
    row.size,
    row.createdAt
  );
}

export function listMedia(): MediaRow[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM media ORDER BY created_at ASC, rowid ASC').all() as Record<string, unknown>[];
  return rows.map(mapMediaRow);
}

export function getMediaById(id: string): MediaRow | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM media WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapMediaRow(row) : null;
}

export function deleteMediaRow(id: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM media WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

function mapProjectRow(raw: Record<string, unknown>): Project {
  const data = JSON.parse(String(raw.data_json)) as ProjectData;
  return {
    ...data,
    id: String(raw.id),
    version: Number(raw.version),
  };
}

export function insertProject(id: string, data: ProjectData): Project {
  const db = getDb();
  const now = Date.now();
  const cleanData = { ...data };
  delete (cleanData as Record<string, unknown>).id;
  delete (cleanData as Record<string, unknown>).version;
  db.prepare(`
    INSERT INTO projects (id, version, data_json, created_at, updated_at)
    VALUES (?, 1, ?, ?, ?)
  `).run(id, JSON.stringify(cleanData), now, now);
  return {
    ...cleanData,
    id,
    version: 1,
  };
}

export function listProjects(): Project[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM projects ORDER BY created_at ASC, rowid ASC').all() as Record<string, unknown>[];
  return rows.map(mapProjectRow);
}

export function getProjectById(id: string): Project | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapProjectRow(row) : null;
}

export function updateProjectVersioned(
  id: string,
  expectedVersion: number,
  data: ProjectData
): { status: 'ok'; project: Project } | { status: 'not_found' } | { status: 'conflict' } {
  const db = getDb();
  const cleanData = { ...data };
  delete (cleanData as Record<string, unknown>).id;
  delete (cleanData as Record<string, unknown>).version;
  const now = Date.now();
  const res = db
    .prepare(`
      UPDATE projects
      SET version = version + 1, data_json = ?, updated_at = ?
      WHERE id = ? AND version = ?
    `)
    .run(JSON.stringify(cleanData), now, id, expectedVersion);

  if (Number(res.changes) === 1) {
    return {
      status: 'ok',
      project: {
        ...cleanData,
        id,
        version: expectedVersion + 1,
      },
    };
  }

  const existing = db.prepare('SELECT id FROM projects WHERE id = ?').get(id);
  if (!existing) return { status: 'not_found' };
  return { status: 'conflict' };
}

export function deleteProjectRow(id: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

export function isMediaUsedByAnyProject(mediaId: string): boolean {
  const projects = listProjects();
  for (const p of projects) {
    if (Array.isArray(p.clips) && p.clips.some((c) => c.mediaId === mediaId)) return true;
    if (Array.isArray(p.audio) && p.audio.some((a) => a.mediaId === mediaId)) return true;
    if (Array.isArray(p.overlayClips) && p.overlayClips.some((o) => o.mediaId === mediaId)) return true;
  }
  return false;
}

function mapExportRow(raw: Record<string, unknown>): ExportRow {
  return {
    id: String(raw.id),
    projectId: String(raw.project_id),
    status: String(raw.status) as ExportStatus,
    progress: Number(raw.progress),
    error: raw.error === null || raw.error === undefined ? null : String(raw.error),
    snapshotJson: String(raw.snapshot_json),
    outputPath: raw.output_path === null || raw.output_path === undefined ? null : String(raw.output_path),
    createdAt: Number(raw.created_at),
    updatedAt: Number(raw.updated_at),
  };
}

export function toPublicExport(row: ExportRow): ExportItem {
  return {
    id: row.id,
    projectId: row.projectId,
    status: row.status,
    progress: row.progress,
    error: row.error,
  };
}

export function insertExport(id: string, projectId: string, snapshotJson: string): ExportRow {
  const db = getDb();
  const now = Date.now();
  db.prepare(`
    INSERT INTO exports (id, project_id, status, progress, error, snapshot_json, output_path, created_at, updated_at)
    VALUES (?, ?, 'queued', 0, NULL, ?, NULL, ?, ?)
  `).run(id, projectId, snapshotJson, now, now);
  return {
    id,
    projectId,
    status: 'queued',
    progress: 0,
    error: null,
    snapshotJson,
    outputPath: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function getExportById(id: string): ExportRow | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM exports WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapExportRow(row) : null;
}

export function listExportsByProject(projectId: string): ExportRow[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM exports WHERE project_id = ? ORDER BY created_at DESC, rowid DESC')
    .all(projectId) as Record<string, unknown>[];
  return rows.map(mapExportRow);
}

export function listIncompleteExports(): ExportRow[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM exports WHERE status IN ('queued', 'running') ORDER BY created_at ASC, rowid ASC")
    .all() as Record<string, unknown>[];
  return rows.map(mapExportRow);
}

export function updateExportState(
  id: string,
  updates: {
    status?: ExportStatus;
    progress?: number;
    error?: string | null;
    outputPath?: string | null;
  }
): ExportRow | null {
  const db = getDb();
  const current = getExportById(id);
  if (!current) return null;

  // Never let progress decrease while running/queued
  let nextProgress = updates.progress !== undefined ? updates.progress : current.progress;
  if (updates.status !== 'done' && nextProgress < current.progress) {
    nextProgress = current.progress;
  }
  nextProgress = Math.max(0, Math.min(1, nextProgress));

  const nextStatus = updates.status ?? current.status;
  const nextError = updates.error !== undefined ? updates.error : current.error;
  const nextOutputPath = updates.outputPath !== undefined ? updates.outputPath : current.outputPath;
  const now = Date.now();

  db.prepare(`
    UPDATE exports
    SET status = ?, progress = ?, error = ?, output_path = ?, updated_at = ?
    WHERE id = ?
  `).run(nextStatus, nextProgress, nextError, nextOutputPath, now, id);

  return {
    ...current,
    status: nextStatus,
    progress: nextProgress,
    error: nextError,
    outputPath: nextOutputPath,
    updatedAt: now,
  };
}
