import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    seq             INTEGER PRIMARY KEY AUTOINCREMENT, -- creation order
    id              TEXT    NOT NULL UNIQUE,
    guest_name      TEXT    NOT NULL,
    check_in        TEXT    NOT NULL,                  -- YYYY-MM-DD
    check_out       TEXT    NOT NULL,                  -- YYYY-MM-DD, not slept in
    total_price     INTEGER NOT NULL,                  -- US cents
    status          TEXT    NOT NULL
                    CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
    hold_expires_at INTEGER,                           -- epoch ms, only while held
    refund_amount   INTEGER NOT NULL DEFAULT 0,
    created_at      INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS bookings_status ON bookings (status, hold_expires_at);

  -- One row per occupied night. The primary key makes a double booking
  -- impossible, whatever the application code does.
  CREATE TABLE IF NOT EXISTS nights (
    night      TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL REFERENCES bookings (id)
  );
  CREATE INDEX IF NOT EXISTS nights_booking ON nights (booking_id);
`;

const store = globalThis as unknown as { __lastMinuteDb?: DatabaseSync };

/** Opens (once per process) the database inside DATA_DIR. */
export function getDb(): DatabaseSync {
  if (store.__lastMinuteDb) return store.__lastMinuteDb;

  const dir = path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "./data");
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(/* turbopackIgnore: true */ dir, "bookings.db"));
  db.exec("PRAGMA busy_timeout = 10000");
  // WAL + synchronous=FULL: a committed booking survives a crash or power cut.
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = FULL");
  db.exec("PRAGMA fullfsync = 1");
  db.exec("PRAGMA checkpoint_fullfsync = 1");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(SCHEMA);

  store.__lastMinuteDb = db;
  return db;
}
