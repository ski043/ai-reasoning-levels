import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";

const holder = globalThis as unknown as { __keepersLedger?: DatabaseSync };

export function db(): DatabaseSync {
  if (holder.__keepersLedger) return holder.__keepersLedger;
  const dir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.DATA_DIR || "./data");
  mkdirSync(dir, { recursive: true });
  const conn = new DatabaseSync(path.join(dir, "ledger.sqlite"));
  // FULL: a booking we have answered for survives a power cut.
  conn.exec(`
    PRAGMA busy_timeout = 10000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS bookings (
      seq             INTEGER PRIMARY KEY AUTOINCREMENT,
      id              TEXT NOT NULL UNIQUE,
      guest_name      TEXT NOT NULL,          -- JSON-encoded, so any character survives
      check_in        TEXT NOT NULL,
      check_out       TEXT NOT NULL,
      total_price     INTEGER NOT NULL,
      status          TEXT NOT NULL CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
      hold_expires_at INTEGER,                -- epoch ms, only while held
      refund_amount   INTEGER NOT NULL DEFAULT 0,
      CHECK (check_in < check_out),
      CHECK ((status = 'held') = (hold_expires_at IS NOT NULL))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS bookings_status_dates ON bookings (status, check_in, check_out);
    -- Last line of defence: the database itself refuses a double booking.
    CREATE TRIGGER IF NOT EXISTS no_overlap_insert BEFORE INSERT ON bookings
      WHEN NEW.status IN ('held','confirmed') AND EXISTS (
        SELECT 1 FROM bookings WHERE status IN ('held','confirmed')
          AND check_in < NEW.check_out AND check_out > NEW.check_in)
      BEGIN SELECT RAISE(ABORT, 'nights already taken'); END;
    CREATE TRIGGER IF NOT EXISTS no_overlap_update BEFORE UPDATE ON bookings
      WHEN NEW.status IN ('held','confirmed') AND EXISTS (
        SELECT 1 FROM bookings WHERE status IN ('held','confirmed') AND seq <> NEW.seq
          AND check_in < NEW.check_out AND check_out > NEW.check_in)
      BEGIN SELECT RAISE(ABORT, 'nights already taken'); END;
  `);
  holder.__keepersLedger = conn;
  return conn;
}

/** Runs `work` under SQLite's write lock: all of it happens, or none of it. */
export function transaction<T>(work: (conn: DatabaseSync) => T): T {
  const conn = db();
  conn.exec("BEGIN IMMEDIATE");
  try {
    const result = work(conn);
    conn.exec("COMMIT");
    return result;
  } catch (error) {
    if (conn.isTransaction) conn.exec("ROLLBACK");
    throw error;
  }
}
