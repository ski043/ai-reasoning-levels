// SQLite storage. synchronous=FULL means a committed write survives a crash.
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { DATA, makeDirs } from './config.ts';

makeDirs();
export const db = new DatabaseSync(join(DATA, 'cutline.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS media (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS projects (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, version INTEGER NOT NULL, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS exports (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, project_id TEXT NOT NULL,
    status TEXT NOT NULL, progress REAL NOT NULL, error TEXT, name TEXT NOT NULL, quality TEXT NOT NULL, created INTEGER NOT NULL, size INTEGER);
`);
