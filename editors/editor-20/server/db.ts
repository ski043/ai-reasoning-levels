import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, ensureDirs } from './config.ts';

ensureDirs();

export const db = new DatabaseSync(path.join(DATA_DIR, 'kerf.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS media (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    info TEXT NOT NULL,
    size INTEGER NOT NULL,
    created TEXT NOT NULL,
    status TEXT NOT NULL,
    progress REAL NOT NULL DEFAULT 0,
    error TEXT,
    deleted INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS projects (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT UNIQUE NOT NULL,
    version INTEGER NOT NULL,
    data TEXT NOT NULL,
    created TEXT NOT NULL,
    updated TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS exports (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT UNIQUE NOT NULL,
    project_id TEXT NOT NULL,
    status TEXT NOT NULL,
    progress REAL NOT NULL DEFAULT 0,
    error TEXT,
    snapshot TEXT NOT NULL,
    name TEXT NOT NULL,
    quality TEXT NOT NULL,
    duration REAL NOT NULL,
    created TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS transcripts (
    media_id TEXT PRIMARY KEY,
    words TEXT NOT NULL,
    language TEXT
  );
`);

export const q = <T = any>(sql: string) => {
  const stmt = db.prepare(sql);
  return {
    get: (...args: any[]) => stmt.get(...args) as T | undefined,
    all: (...args: any[]) => stmt.all(...args) as T[],
    run: (...args: any[]) => stmt.run(...args),
  };
};
