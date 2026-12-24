import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

export function openDb(dir: string) {
  const db = new DatabaseSync(path.join(dir, 'offcut.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA fullfsync = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS media (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, info TEXT NOT NULL, tech TEXT NOT NULL,
      created_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS projects (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, version INTEGER NOT NULL, doc TEXT NOT NULL,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS project_media (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, media_id TEXT NOT NULL, PRIMARY KEY (project_id, media_id)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS project_media_by_media ON project_media(media_id);
    CREATE TABLE IF NOT EXISTS history (
      id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, version INTEGER NOT NULL, doc TEXT NOT NULL, saved_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS history_by_project ON history(project_id, id);
    CREATE TABLE IF NOT EXISTS exports (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, project_id TEXT NOT NULL, status TEXT NOT NULL, progress REAL NOT NULL DEFAULT 0,
      error TEXT, doc TEXT NOT NULL, media TEXT NOT NULL, options TEXT NOT NULL, created_at INTEGER NOT NULL, finished_at INTEGER);
    CREATE INDEX IF NOT EXISTS exports_by_project ON exports(project_id);
    CREATE INDEX IF NOT EXISTS exports_by_status ON exports(status);
  `);
  const stmts = new Map<string, ReturnType<DatabaseSync['prepare']>>();
  const st = (sql: string) => { let s = stmts.get(sql); if (!s) stmts.set(sql, (s = db.prepare(sql))); return s; };
  return {
    raw: db,
    all: <T = any>(sql: string, ...a: any[]) => st(sql).all(...a) as T[],
    get: <T = any>(sql: string, ...a: any[]) => st(sql).get(...a) as T | undefined,
    run: (sql: string, ...a: any[]) => st(sql).run(...a),
    tx<T>(f: () => T): T { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
}
export type Db = ReturnType<typeof openDb>;
