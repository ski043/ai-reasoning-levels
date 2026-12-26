import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/*
 * One SQLite file in DATA_DIR.
 *
 * `bookings` is the full history; `seq` is creation order and therefore also the waiting-list order.
 * `nights` holds one row per occupied night. Its primary key makes a double booking impossible at the
 * database level, whatever the code above it does.
 */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    seq             INTEGER PRIMARY KEY AUTOINCREMENT,
    id              TEXT    NOT NULL UNIQUE,
    guest_name      TEXT    NOT NULL,
    check_in        TEXT    NOT NULL,
    check_out       TEXT    NOT NULL,
    total_price     INTEGER NOT NULL CHECK (total_price > 0),
    status          TEXT    NOT NULL CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
    hold_expires_ms INTEGER,
    refund_amount   INTEGER NOT NULL DEFAULT 0 CHECK (refund_amount BETWEEN 0 AND total_price),
    CHECK (check_out > check_in),
    CHECK ((status = 'held') = (hold_expires_ms IS NOT NULL))
  ) STRICT;

  CREATE INDEX IF NOT EXISTS bookings_holds   ON bookings (hold_expires_ms) WHERE status = 'held';
  CREATE INDEX IF NOT EXISTS bookings_waiting ON bookings (seq)             WHERE status = 'waiting';

  CREATE TABLE IF NOT EXISTS nights (
    date       TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL REFERENCES bookings (id)
  ) STRICT, WITHOUT ROWID;

  CREATE INDEX IF NOT EXISTS nights_booking ON nights (booking_id);
`;

function open(): DatabaseSync {
  const dir = path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.DATA_DIR || "data");
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, "bookings.sqlite"));
  // busy_timeout first: switching to WAL needs a lock when two processes start together.
  db.exec("PRAGMA busy_timeout = 10000");
  db.exec("PRAGMA journal_mode = WAL");
  // Every commit reaches the disk before the guest gets an answer.
  db.exec("PRAGMA synchronous = FULL");
  db.exec("PRAGMA fullfsync = ON");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("BEGIN IMMEDIATE");
  db.exec(SCHEMA);
  db.exec("COMMIT");
  return db;
}

// Next.js may load this module once per route, so the connection lives on globalThis.
const shared = globalThis as typeof globalThis & { __keepsakeDb?: DatabaseSync };

/** Opened on first use, never at build time. */
export function database(): DatabaseSync {
  return (shared.__keepsakeDb ??= open());
}

/**
 * Runs `work` as one atomic, exclusive step. IMMEDIATE takes the write lock up front, so what `work`
 * reads cannot change before it writes. `work` is synchronous: no other request can interleave.
 */
export function transaction<T>(work: (db: DatabaseSync) => T): T {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work(db);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}
