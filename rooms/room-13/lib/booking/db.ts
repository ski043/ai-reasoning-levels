import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { dataDirectory } from "./config";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    seq              INTEGER PRIMARY KEY AUTOINCREMENT,
    id               TEXT    NOT NULL UNIQUE,
    guest_name       TEXT    NOT NULL,
    check_in         TEXT    NOT NULL,
    check_out        TEXT    NOT NULL,
    total_price      INTEGER NOT NULL,
    status           TEXT    NOT NULL
                     CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
    hold_expires_at  INTEGER,
    refund_amount    INTEGER NOT NULL DEFAULT 0,
    created_at       INTEGER NOT NULL
  );

  -- One row per occupied night. The primary key makes double booking impossible
  -- at the database level, whatever the application code does.
  CREATE TABLE IF NOT EXISTS nights (
    date         TEXT    PRIMARY KEY,
    booking_seq  INTEGER NOT NULL REFERENCES bookings(seq)
  ) WITHOUT ROWID;

  CREATE INDEX IF NOT EXISTS nights_by_booking ON nights(booking_seq);
  CREATE INDEX IF NOT EXISTS open_holds ON bookings(hold_expires_at) WHERE status = 'held';
  CREATE INDEX IF NOT EXISTS waiting_list ON bookings(seq) WHERE status = 'waiting';
`;

// Next.js may load this module into several route bundles; share one connection.
const globals = globalThis as typeof globalThis & { __hotelDb?: DatabaseSync };

export function database(): DatabaseSync {
  if (globals.__hotelDb) return globals.__hotelDb;

  const directory = dataDirectory();
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(path.join(directory, "hotel.db"));
  db.exec("PRAGMA busy_timeout = 10000");
  db.exec("PRAGMA journal_mode = WAL");
  // FULL, not NORMAL: an acknowledged booking must survive a power cut.
  db.exec("PRAGMA synchronous = FULL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(SCHEMA);
  globals.__hotelDb = db;
  return db;
}
