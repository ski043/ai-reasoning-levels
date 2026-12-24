import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getDataDir } from "./config";

interface GlobalDbRegistry {
  __room45SqliteDbs?: Map<string, DatabaseSync>;
}

function getRegistry(): Map<string, DatabaseSync> {
  const g = globalThis as unknown as GlobalDbRegistry;
  if (!g.__room45SqliteDbs) {
    g.__room45SqliteDbs = new Map();
  }
  return g.__room45SqliteDbs;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 10000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS bookings (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      guest_name TEXT NOT NULL,
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      total_price INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('held', 'confirmed', 'waiting', 'cancelled', 'expired')),
      hold_expires_at TEXT,
      hold_expires_at_ms INTEGER,
      refund_amount INTEGER NOT NULL DEFAULT 0,
      created_at_ms INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_status_expires
      ON bookings (status, hold_expires_at_ms, seq);

    CREATE TABLE IF NOT EXISTS booked_nights (
      night TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_booked_nights_booking_id
      ON booked_nights (booking_id);
  `);
}

export function getDb(overrideDataDir?: string): DatabaseSync {
  const dataDir = overrideDataDir ? path.resolve(overrideDataDir) : getDataDir();
  const registry = getRegistry();

  const existing = registry.get(dataDir);
  if (existing) {
    if (fs.existsSync(path.join(dataDir, "bookings.sqlite"))) {
      return existing;
    }
    try {
      existing.close();
    } catch {
      // ignore close errors
    }
    registry.delete(dataDir);
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "bookings.sqlite");
  const db = new DatabaseSync(dbPath);
  initSchema(db);
  registry.set(dataDir, db);
  return db;
}

function isSqliteBusyError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes("database is locked") ||
    msg.includes("database table is locked") ||
    msg.includes("sqlite_busy")
  );
}

/**
 * Executes fn inside an IMMEDIATE SQLite write transaction.
 * Retries on transient cross-process SQLITE_BUSY contention.
 */
export function runTransaction<T>(
  fn: (db: DatabaseSync) => T,
  overrideDataDir?: string
): T {
  const maxAttempts = 25;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const db = getDb(overrideDataDir);
    let started = false;
    try {
      db.exec("BEGIN IMMEDIATE");
      started = true;
      const result = fn(db);
      db.exec("COMMIT");
      return result;
    } catch (err) {
      if (started) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // SQLite may have already rolled back
        }
      }
      if (isSqliteBusyError(err) && attempt < maxAttempts - 1) {
        const sab = new SharedArrayBuffer(4);
        const view = new Int32Array(sab);
        Atomics.wait(view, 0, 0, 10 + Math.floor(Math.random() * 25));
        continue;
      }
      throw err;
    }
  }
  throw new Error("Database remained busy after maximum retry attempts");
}

export function closeDb(overrideDataDir?: string): void {
  const dataDir = overrideDataDir ? path.resolve(overrideDataDir) : getDataDir();
  const registry = getRegistry();
  const existing = registry.get(dataDir);
  if (existing) {
    try {
      existing.close();
    } finally {
      registry.delete(dataDir);
    }
  }
}
