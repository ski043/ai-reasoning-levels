import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, closeSync, fsyncSync, openSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const DATA = resolve(process.env.DATA_DIR || join(import.meta.dirname, '..', 'data'));
export const dir = { media: join(DATA, 'media'), derived: join(DATA, 'derived'), exports: join(DATA, 'exports'), tmp: join(DATA, 'tmp') };
for (const d of [DATA, ...Object.values(dir)]) mkdirSync(d, { recursive: true });

export const db = new DatabaseSync(join(DATA, 'offcut.db'));
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA fullfsync=ON; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS media(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL,
  duration REAL, width INTEGER, height INTEGER, hasAudio INTEGER NOT NULL, meta TEXT NOT NULL, info TEXT NOT NULL DEFAULT '{}',
  size INTEGER NOT NULL, mime TEXT NOT NULL, created INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS projects(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL,
  created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS uses(projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, mediaId TEXT NOT NULL, PRIMARY KEY(projectId, mediaId)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS uses_media ON uses(mediaId);
CREATE TABLE IF NOT EXISTS history(seq INTEGER PRIMARY KEY AUTOINCREMENT, projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, version INTEGER NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS history_project ON history(projectId, seq);
CREATE TABLE IF NOT EXISTS exports(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, projectId TEXT NOT NULL, status TEXT NOT NULL,
  progress REAL NOT NULL DEFAULT 0, error TEXT, project TEXT NOT NULL, media TEXT NOT NULL, options TEXT NOT NULL, created INTEGER NOT NULL, ended INTEGER, size INTEGER);
CREATE TABLE IF NOT EXISTS export_media(exportId TEXT NOT NULL, mediaId TEXT NOT NULL, PRIMARY KEY(exportId, mediaId)) WITHOUT ROWID;
`);

export function tx<T>(f: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
export function syncDir(path: string) { const fd = openSync(path, 'r'); try { fsyncSync(fd); } catch { /* not possible everywhere */ } finally { closeSync(fd); } }
export function syncFile(path: string) { const fd = openSync(path, 'r+'); try { fsyncSync(fd); } finally { closeSync(fd); } }
export const newId = () => crypto.randomUUID();
