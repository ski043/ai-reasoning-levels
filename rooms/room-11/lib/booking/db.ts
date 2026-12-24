import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const globalForDb = globalThis as unknown as { __nightPorterDb?: DatabaseSync };

export function dataDir(): string {
  return path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "data");
}

export function getDb(): DatabaseSync {
  const existing = globalForDb.__nightPorterDb;
  if (existing) return existing;

  const dir = dataDir();
  fs.mkdirSync(/* turbopackIgnore: true */ dir, { recursive: true });
  const db = new DatabaseSync(path.join(/* turbopackIgnore: true */ dir, "bookings.db"));
  db.exec("PRAGMA busy_timeout = 10000");
  db.exec("PRAGMA journal_mode = WAL");
  // A booking that was acknowledged must survive a crash or power cut.
  db.exec("PRAGMA synchronous = FULL");
  db.exec("PRAGMA fullfsync = 1");
  db.exec(`
    CREATE TABLE IF NOT EXISTS bookings (
      seq             INTEGER PRIMARY KEY AUTOINCREMENT,
      id              TEXT    NOT NULL UNIQUE,
      guest_name      TEXT    NOT NULL,
      check_in        TEXT    NOT NULL,
      check_out       TEXT    NOT NULL,
      total_price     INTEGER NOT NULL,
      status          TEXT    NOT NULL CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
      hold_expires_at INTEGER,
      refund_amount   INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS bookings_status ON bookings (status, check_in);
  `);
  globalForDb.__nightPorterDb = db;
  return db;
}

/**
 * Runs `fn` in one write transaction. `fn` is synchronous, so no other request
 * in this process can interleave with it, and BEGIN IMMEDIATE takes the
 * database write lock against any other process.
 */
export function transaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn(db);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // SQLite already rolled back.
    }
    throw error;
  }
}
