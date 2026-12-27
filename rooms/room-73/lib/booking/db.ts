import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    seq             INTEGER PRIMARY KEY AUTOINCREMENT,  -- creation order
    id              TEXT    NOT NULL UNIQUE,
    guest_name      TEXT    NOT NULL,
    check_in        TEXT    NOT NULL,
    check_out       TEXT    NOT NULL,
    total_price     INTEGER NOT NULL,
    status          TEXT    NOT NULL CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
    hold_expires_at INTEGER,                            -- epoch ms, only while held
    refund_amount   INTEGER NOT NULL DEFAULT 0,
    created_at      INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS bookings_by_status ON bookings (status, hold_expires_at);

  -- One row per night that is taken. The primary key makes a double booking impossible.
  CREATE TABLE IF NOT EXISTS nights (
    night       TEXT    PRIMARY KEY,
    booking_seq INTEGER NOT NULL REFERENCES bookings (seq)
  );
  CREATE INDEX IF NOT EXISTS nights_by_booking ON nights (booking_seq);
`;

const store = globalThis as typeof globalThis & { __room73Db?: DatabaseSync };

export function getDb(): DatabaseSync {
  if (store.__room73Db) return store.__room73Db;
  const dir = path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "./data");
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, "room73.sqlite"));
  // Set the wait first so that everything below can queue behind another writer.
  db.exec("PRAGMA busy_timeout = 10000");
  db.exec("PRAGMA journal_mode = WAL");
  // Every commit is flushed to disk before the guest gets an answer.
  db.exec("PRAGMA synchronous = FULL");
  db.exec("PRAGMA fullfsync = ON");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(SCHEMA);
  store.__room73Db = db;
  return db;
}
