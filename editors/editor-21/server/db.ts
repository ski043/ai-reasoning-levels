// SQLite (built into Node). WAL with synchronous=FULL: a committed change survives a crash or power cut.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CACHE_DIR, DATA_DIR, EXPORT_DIR, MEDIA_DIR, TMP_DIR } from './config.ts';

for (const dir of [DATA_DIR, MEDIA_DIR, EXPORT_DIR, TMP_DIR, CACHE_DIR]) fs.mkdirSync(dir, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'kerf.sqlite'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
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
    file TEXT NOT NULL,
    size INTEGER NOT NULL,
    info TEXT NOT NULL,
    status TEXT NOT NULL,
    error TEXT,
    deleted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS projects (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    version INTEGER NOT NULL,
    data TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS exports (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    project_id TEXT NOT NULL,
    status TEXT NOT NULL,
    progress REAL NOT NULL DEFAULT 0,
    error TEXT,
    snapshot TEXT NOT NULL,
    settings TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    size INTEGER,
    created_at TEXT NOT NULL,
    finished_at TEXT
  );
`);

/** Make sure a file's bytes (and its name) are on disk. */
export function fsyncPath(file: string): void {
  const fd = fs.openSync(file, 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** Move a finished file into place so that it is either fully there or not at all. */
export function commitFile(from: string, to: string): void {
  fsyncPath(from);
  fs.renameSync(from, to);
  fsyncPath(path.dirname(to));
}

export function writeFileDurable(file: string, data: string | Buffer): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  commitFile(tmp, file);
}
