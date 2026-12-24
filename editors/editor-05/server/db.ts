import path from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { config } from './config.ts';

/** SQLite with a write-ahead log. Every commit reaches the disk before we answer. */

const MIGRATIONS = [
  `CREATE TABLE media (
     seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, type TEXT NOT NULL,
     duration REAL, width INTEGER, height INTEGER, has_audio INTEGER NOT NULL, file TEXT NOT NULL, details TEXT NOT NULL,
     source TEXT NOT NULL, created_at INTEGER NOT NULL, deleted_at INTEGER
   ) STRICT;
   CREATE TABLE projects (
     seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, version INTEGER NOT NULL, name TEXT NOT NULL,
     doc TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
   ) STRICT;
   CREATE TABLE project_media (project_id TEXT NOT NULL, media_id TEXT NOT NULL, PRIMARY KEY (project_id, media_id)) STRICT, WITHOUT ROWID;
   CREATE INDEX project_media_by_media ON project_media (media_id);
   CREATE TABLE history (
     project_id TEXT NOT NULL, version INTEGER NOT NULL, doc TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (project_id, version)
   ) STRICT, WITHOUT ROWID;
   CREATE TABLE exports (
     seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, project_id TEXT NOT NULL, status TEXT NOT NULL,
     progress REAL NOT NULL, error TEXT, name TEXT NOT NULL, doc TEXT NOT NULL, media TEXT NOT NULL, settings TEXT NOT NULL,
     width INTEGER NOT NULL, height INTEGER NOT NULL, duration REAL NOT NULL, size INTEGER, extension TEXT NOT NULL,
     created_at INTEGER NOT NULL, finished_at INTEGER
   ) STRICT;
   CREATE INDEX exports_by_status ON exports (status);
   CREATE INDEX exports_by_project ON exports (project_id);
   CREATE TABLE export_media (export_id TEXT NOT NULL, media_id TEXT NOT NULL, PRIMARY KEY (export_id, media_id)) STRICT, WITHOUT ROWID;
   CREATE INDEX export_media_by_media ON export_media (media_id);`,
  `CREATE TABLE saved (
     seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, name TEXT NOT NULL, doc TEXT NOT NULL, created_at INTEGER NOT NULL
   ) STRICT;
   CREATE TABLE saved_media (saved_id TEXT NOT NULL, media_id TEXT NOT NULL, PRIMARY KEY (saved_id, media_id)) STRICT, WITHOUT ROWID;
   CREATE INDEX saved_media_by_media ON saved_media (media_id);`,
];

type Row = Record<string, string | number | null>;

export class Database {
  readonly raw: DatabaseSync;
  private statements = new Map<string, StatementSync>();

  constructor(file: string) {
    this.raw = new DatabaseSync(file);
    this.raw.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA fullfsync = ON; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    const { user_version: version } = this.raw.prepare('PRAGMA user_version').get() as { user_version: number };
    for (let i = version; i < MIGRATIONS.length; i++) {
      this.transaction(() => {
        this.raw.exec(MIGRATIONS[i]);
        this.raw.exec(`PRAGMA user_version = ${i + 1}`);
      });
    }
  }

  private prepare(sql: string): StatementSync {
    let statement = this.statements.get(sql);
    if (!statement) this.statements.set(sql, (statement = this.raw.prepare(sql)));
    return statement;
  }

  get<T extends Row = Row>(sql: string, ...values: SQLInputValue[]): T | undefined {
    return this.prepare(sql).get(...values) as T | undefined;
  }

  all<T extends Row = Row>(sql: string, ...values: SQLInputValue[]): T[] {
    return this.prepare(sql).all(...values) as T[];
  }

  run(sql: string, ...values: SQLInputValue[]): number {
    return Number(this.prepare(sql).run(...values).changes);
  }

  /** Runs without interruption: all of it is saved, or nothing. */
  transaction<T>(work: () => T): T {
    this.raw.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.raw.exec('COMMIT');
      return result;
    } catch (error) {
      this.raw.exec('ROLLBACK');
      throw error;
    }
  }

  close(): void {
    this.statements.clear();
    this.raw.close();
  }
}

export const openDatabase = (): Database => new Database(path.join(config.dataDir, 'kerf.sqlite'));
