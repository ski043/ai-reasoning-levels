import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";

/**
 * SQLite, using the driver that ships with Node, so there is nothing extra to
 * install or run.
 *
 * `occupied_nights` has one row per night that is taken. The night itself is the
 * primary key, so even a bug in the code above it could not put two guests in
 * the room on the same night: the database would refuse the second row.
 */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    seq             INTEGER PRIMARY KEY AUTOINCREMENT,
    id              TEXT    NOT NULL UNIQUE,
    guest_name      TEXT    NOT NULL,
    check_in        TEXT    NOT NULL,
    check_out       TEXT    NOT NULL,
    total_price     INTEGER NOT NULL,
    status          TEXT    NOT NULL
      CHECK (status IN ('held', 'confirmed', 'waiting', 'cancelled', 'expired')),
    hold_expires_at INTEGER,
    refund_amount   INTEGER NOT NULL DEFAULT 0,
    created_at      INTEGER NOT NULL,
    CHECK (status <> 'held' OR hold_expires_at IS NOT NULL)
  ) STRICT;

  CREATE INDEX IF NOT EXISTS bookings_active_holds
    ON bookings (hold_expires_at) WHERE status = 'held';
  CREATE INDEX IF NOT EXISTS bookings_waiting
    ON bookings (seq) WHERE status = 'waiting';

  CREATE TABLE IF NOT EXISTS occupied_nights (
    night      TEXT    PRIMARY KEY,
    booking_id TEXT    NOT NULL REFERENCES bookings (id)
  ) STRICT, WITHOUT ROWID;

  CREATE INDEX IF NOT EXISTS occupied_nights_booking
    ON occupied_nights (booking_id);
`;

function open(): DatabaseSync {
  // Loaded through the runtime so the bundler never tries to resolve it.
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const folder = resolve(
    /* turbopackIgnore: true */ process.cwd(),
    process.env.DATA_DIR || "./data",
  );
  mkdirSync(folder, { recursive: true });
  const db = new DatabaseSync(join(folder, "bookings.sqlite"));
  // Wait for another process instead of failing if one shares the folder.
  db.exec("PRAGMA busy_timeout = 10000");
  db.exec("PRAGMA journal_mode = WAL");
  // Every commit is flushed to disk before the guest gets an answer.
  db.exec("PRAGMA synchronous = FULL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(SCHEMA);
  return db;
}

// Next.js may load this module once per route. They must all share one database.
const shared = globalThis as typeof globalThis & { __room68db?: DatabaseSync };

export function database(): DatabaseSync {
  return (shared.__room68db ??= open());
}

/**
 * Runs `work` as one all-or-nothing step. The write lock is taken up front, so
 * everything `work` reads is still true when it writes, across processes too.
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
