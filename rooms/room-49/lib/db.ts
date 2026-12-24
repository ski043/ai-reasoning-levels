import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

interface DbHandle {
  dbPath: string;
  db: DatabaseSync;
}

const globalForDb = globalThis as typeof globalThis & {
  __room49DbHandle?: DbHandle;
};

function resolveDbPath(): string {
  const dataDir = path.resolve(
    /*turbopackIgnore: true*/ process.env.DATA_DIR || "./data"
  );
  fs.mkdirSync(dataDir, { recursive: true });
  return path.join(/*turbopackIgnore: true*/ dataDir, "bookings.sqlite");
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

    CREATE INDEX IF NOT EXISTS idx_bookings_status_dates
      ON bookings (status, check_in, check_out);

    CREATE INDEX IF NOT EXISTS idx_bookings_hold_expiry
      ON bookings (status, hold_expires_at_ms, seq);

    CREATE INDEX IF NOT EXISTS idx_bookings_waiting_order
      ON bookings (status, seq);
  `);
}

export function getDb(): DatabaseSync {
  const dbPath = resolveDbPath();
  const existing = globalForDb.__room49DbHandle;

  if (existing && existing.dbPath === dbPath && fs.existsSync(dbPath)) {
    return existing.db;
  }

  if (existing) {
    try {
      existing.db.close();
    } catch {
      // Ignore close errors if handle was already closed
    }
  }

  const db = new DatabaseSync(dbPath, { timeout: 10000 });
  initSchema(db);
  globalForDb.__room49DbHandle = { dbPath, db };
  return db;
}

export function closeDb(): void {
  const existing = globalForDb.__room49DbHandle;
  if (existing) {
    try {
      existing.db.close();
    } catch {
      // Ignore
    }
    globalForDb.__room49DbHandle = undefined;
  }
}

function isBusyError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return msg.includes("database is locked") || msg.includes("sqlite_busy") || msg.includes("busy");
}

/**
 * Runs a callback inside an IMMEDIATE SQLite transaction for strict write serialization
 * across concurrent requests and processes, retrying briefly on transient SQLITE_BUSY.
 */
export function runInImmediateTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const maxAttempts = 8;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const db = getDb();
    let inTx = false;
    try {
      db.exec("BEGIN IMMEDIATE");
      inTx = true;
      const result = fn(db);
      db.exec("COMMIT");
      inTx = false;
      return result;
    } catch (err) {
      if (inTx) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // Ignore rollback error
        }
      }
      if (isBusyError(err) && attempt < maxAttempts) {
        // Short synchronous spin wait (10-50ms) before retrying SQLITE_BUSY
        const delayMs = 10 * attempt;
        const end = Date.now() + delayMs;
        while (Date.now() < end) {
          // busy backoff
        }
        continue;
      }
      throw err;
    }
  }

  throw new Error("Database busy after retries");
}
