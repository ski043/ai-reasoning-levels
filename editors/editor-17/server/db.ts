import { DatabaseSync } from 'node:sqlite';
import { DB_PATH, ensureDataDirectories } from './config.ts';
import type { ExportJob, ExportStatus, MediaItem, MediaType, Project } from '../shared/types.ts';

export interface MediaRecord extends MediaItem {
  filePath: string;
  mimeType: string;
  fileSize: number;
  createdAt: number;
  videoCodec?: string | null;
  audioCodec?: string | null;
  fps?: number | null;
  browserNative?: boolean;
}

export interface ExportRecord extends ExportJob {
  snapshotJson: string;
  outputPath: string | null;
  inputsDir: string | null;
  createdAt: number;
  updatedAt: number;
}

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  ensureDataDirectories();
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = FULL;');
  db.exec('PRAGMA busy_timeout = 10000;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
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
      file_size INTEGER NOT NULL,
      meta_json TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      version INTEGER NOT NULL,
      name TEXT NOT NULL,
      data_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS project_media (
      project_id TEXT NOT NULL,
      media_id TEXT NOT NULL,
      PRIMARY KEY (project_id, media_id),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (media_id) REFERENCES media(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS exports (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      status TEXT NOT NULL,
      progress REAL NOT NULL,
      error TEXT,
      snapshot_json TEXT NOT NULL,
      output_path TEXT,
      inputs_dir TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_media_created ON media(created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_projects_created ON projects(created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_exports_project ON exports(project_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_exports_status ON exports(status);
  `);

  dbInstance = db;
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore on shutdown
    }
    dbInstance = null;
  }
}

export function withTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    throw err;
  }
}

interface RawMediaRow {
  id: string;
  name: string;
  type: string;
  duration: number | null;
  width: number | null;
  height: number | null;
  has_audio: number;
  file_path: string;
  mime_type: string;
  file_size: number;
  meta_json: string | null;
  created_at: number;
}

export function rowToMediaRecord(row: RawMediaRow): MediaRecord {
  let meta: Record<string, unknown> = {};
  if (row.meta_json) {
    try {
      meta = JSON.parse(row.meta_json) as Record<string, unknown>;
    } catch {
      meta = {};
    }
  }
  return {
    id: row.id,
    name: row.name,
    type: row.type as MediaType,
    duration: row.duration,
    width: row.width,
    height: row.height,
    hasAudio: row.has_audio === 1,
    filePath: row.file_path,
    mimeType: row.mime_type,
    fileSize: row.file_size,
    createdAt: row.created_at,
    videoCodec: (meta.videoCodec as string | null) ?? null,
    audioCodec: (meta.audioCodec as string | null) ?? null,
    fps: (meta.fps as number | null) ?? null,
    browserNative: meta.browserNative !== false,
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

export function insertMediaRecord(rec: MediaRecord): void {
  const db = getDb();
  const metaJson = JSON.stringify({
    videoCodec: rec.videoCodec ?? null,
    audioCodec: rec.audioCodec ?? null,
    fps: rec.fps ?? null,
    browserNative: rec.browserNative ?? true,
  });
  db.prepare(`
    INSERT INTO media (id, name, type, duration, width, height, has_audio, file_path, mime_type, file_size, meta_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    rec.id,
    rec.name,
    rec.type,
    rec.duration,
    rec.width,
    rec.height,
    rec.hasAudio ? 1 : 0,
    rec.filePath,
    rec.mimeType,
    rec.fileSize,
    metaJson,
    rec.createdAt
  );
}

export function listMediaRecords(): MediaRecord[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM media ORDER BY created_at ASC, rowid ASC').all() as unknown as RawMediaRow[];
  return rows.map(rowToMediaRecord);
}

export function getMediaRecord(id: string): MediaRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM media WHERE id = ?').get(id) as unknown as RawMediaRow | undefined;
  return row ? rowToMediaRecord(row) : null;
}

export function getMediaMap(db: DatabaseSync): Map<string, MediaItem> {
  const rows = db.prepare('SELECT * FROM media').all() as unknown as RawMediaRow[];
  const map = new Map<string, MediaItem>();
  for (const row of rows) {
    const rec = rowToMediaRecord(row);
    map.set(rec.id, toPublicMedia(rec));
  }
  return map;
}

export function isMediaUsedByAnyProject(db: DatabaseSync, mediaId: string): boolean {
  const row = db
    .prepare('SELECT 1 AS found FROM project_media WHERE media_id = ? LIMIT 1')
    .get(mediaId) as { found: number } | undefined;
  return Boolean(row);
}

interface RawProjectRow {
  id: string;
  version: number;
  name: string;
  data_json: string;
  created_at: number;
  updated_at: number;
}

export function rowToProject(row: RawProjectRow): Project {
  const parsed = JSON.parse(row.data_json) as Record<string, unknown>;
  return {
    ...(parsed as Omit<Project, 'id' | 'version'>),
    id: row.id,
    version: row.version,
  };
}

interface RawExportRow {
  id: string;
  project_id: string;
  status: string;
  progress: number;
  error: string | null;
  snapshot_json: string;
  output_path: string | null;
  inputs_dir: string | null;
  created_at: number;
  updated_at: number;
}

export function rowToExportRecord(row: RawExportRow): ExportRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    status: row.status as ExportStatus,
    progress: row.progress,
    error: row.error,
    snapshotJson: row.snapshot_json,
    outputPath: row.output_path,
    inputsDir: row.inputs_dir,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPublicExport(rec: ExportRecord): ExportJob {
  return {
    id: rec.id,
    projectId: rec.projectId,
    status: rec.status,
    progress: rec.progress,
    error: rec.error,
  };
}
