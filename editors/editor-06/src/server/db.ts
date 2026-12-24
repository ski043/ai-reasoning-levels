import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { codeOf } from './errors';

/** Append only: a released step never changes. `PRAGMA user_version` counts the steps a database has seen. */
const migrations: string[] = [
  `CREATE TABLE media (
     seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
     item TEXT NOT NULL, source TEXT NOT NULL, ext TEXT NOT NULL, image_ext TEXT, deleted_at INTEGER);
   CREATE TABLE projects (
     seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, version INTEGER NOT NULL, data TEXT NOT NULL,
     name TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, fps REAL NOT NULL, duration REAL NOT NULL,
     clips INTEGER NOT NULL, poster TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
   CREATE TABLE project_media (
     project_id TEXT NOT NULL, media_id TEXT NOT NULL, PRIMARY KEY (project_id, media_id)) WITHOUT ROWID;
   CREATE INDEX project_media_by_media ON project_media (media_id);
   CREATE TABLE versions (
     project_id TEXT NOT NULL, version INTEGER NOT NULL, saved_at TEXT NOT NULL,
     name TEXT NOT NULL, clips INTEGER NOT NULL, duration REAL NOT NULL, data BLOB NOT NULL, PRIMARY KEY (project_id, version));
   CREATE TABLE exports (
     seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, project_id TEXT NOT NULL,
     status TEXT NOT NULL, job TEXT NOT NULL, project TEXT NOT NULL);
   CREATE INDEX exports_by_project ON exports (project_id);`,
  // Words are only ever added, one row for each part of the file that has been heard.
  `CREATE TABLE transcripts (
     id INTEGER PRIMARY KEY AUTOINCREMENT, media_id TEXT NOT NULL REFERENCES media (id) ON DELETE CASCADE,
     status TEXT NOT NULL, language TEXT, heard REAL NOT NULL DEFAULT 0, error TEXT);
   CREATE INDEX transcripts_by_media ON transcripts (media_id);
   CREATE TABLE transcript_parts (
     transcript_id INTEGER NOT NULL REFERENCES transcripts (id) ON DELETE CASCADE, until REAL NOT NULL,
     count INTEGER NOT NULL, words TEXT NOT NULL, PRIMARY KEY (transcript_id, until)) WITHOUT ROWID;`,
  // A deleted project stays for a day. `media` lists the files a version uses, NULL for versions from before this step.
  `ALTER TABLE projects ADD COLUMN deleted_at INTEGER;
   ALTER TABLE versions ADD COLUMN media TEXT;`,
  // Exports remember their captions, NULL for those from before this step, and more about their project.
  `ALTER TABLE exports ADD COLUMN captions TEXT;
   UPDATE exports SET job = json_set(job, '$.chapters', json('[]'), '$.captionCount', 0, '$.projectName',
     coalesce((SELECT name FROM projects WHERE projects.id = exports.project_id), json_extract(job, '$.name'), ''));`,
  // The names of files that are gone for good, for whoever brings back a project that used them.
  `CREATE TABLE gone_media (id TEXT PRIMARY KEY, name TEXT NOT NULL, gone_at INTEGER NOT NULL) WITHOUT ROWID;`,
];

export function openDatabase(dataDir: string): DatabaseSync {
  const db = new DatabaseSync(join(dataDir, 'rushes.db'), { timeout: 3000 });
  try {
    // Exclusive: a second server on the same folder must fail here instead of emptying tmp/ under the first one.
    db.exec('PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; BEGIN IMMEDIATE; COMMIT;');
    const { user_version: seen } = db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (seen > migrations.length) throw new Error('This data folder was made by a newer version of Rushes.');
    for (let i = seen; i < migrations.length; i++) transaction(db, () => db.exec(`${migrations[i]}; PRAGMA user_version = ${i + 1};`));
    return db;
  } catch (e) {
    db.close();
    if (codeOf(e) === 'ERR_SQLITE_ERROR' && (e as { errcode?: number }).errcode === 5) throw new Error('Another Rushes server is already using this data folder.');
    throw e;
  }
}

/** All or nothing. `fn` must not wait for anything: the whole server shares one connection. */
export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    // On a full disk SQLite has already rolled back by itself, and saying so must not hide the real error.
    try { db.exec('ROLLBACK'); } catch { /* nothing left to undo */ }
    throw e;
  }
}
