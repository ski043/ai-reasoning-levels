import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getDataDir } from "./constants";

const globalForDb = globalThis as unknown as {
  __room44DbCache?: Map<string, DatabaseSync>;
};

function getDbCache(): Map<string, DatabaseSync> {
  if (!globalForDb.__room44DbCache) {
    globalForDb.__room44DbCache = new Map<string, DatabaseSync>();
  }
  return globalForDb.__room44DbCache;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 10000;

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
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_status_dates
      ON bookings(status, check_in, check_out);

    CREATE INDEX IF NOT EXISTS idx_bookings_held_expires
      ON bookings(status, hold_expires_at_ms, seq);
  `);
}

export function getDatabase(): DatabaseSync {
  const dataDir = path.resolve(getDataDir());
  const dbPath = path.join(dataDir, "bookings.sqlite");

  const cache = getDbCache();
  const existing = cache.get(dbPath);
  if (existing) {
    return existing;
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(dbPath);
  initSchema(db);
  cache.set(dbPath, db);
  return db;
}

function isBusyError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes("database is locked") ||
    msg.includes("sqlite_busy") ||
    msg.includes("busy")
  );
}

export function withTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDatabase();
  const maxAttempts = 12;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      db.exec("BEGIN IMMEDIATE");
    } catch (err) {
      if (isBusyError(err) && attempt < maxAttempts - 1) {
        // Brief spin/backoff before retrying transaction lock acquisition
        const delayMs = Math.min(100, 5 * (attempt + 1));
        const end = Date.now() + delayMs;
        while (Date.now() < end) {
          // wait
        }
        continue;
      }
      throw err;
    }

    try {
      const result = fn(db);
      db.exec("COMMIT");
      return result;
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // Ignore rollback error if transaction already closed
      }
      if (isBusyError(err) && attempt < maxAttempts - 1) {
        const delayMs = Math.min(100, 5 * (attempt + 1));
        const end = Date.now() + delayMs;
        while (Date.now() < end) {
          // wait
        }
        continue;
      }
      throw err;
    }
  }

  throw new Error("Could not acquire database lock after retries.");
}
