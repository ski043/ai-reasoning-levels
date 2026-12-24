import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    seq             INTEGER PRIMARY KEY AUTOINCREMENT,
    id              TEXT    NOT NULL UNIQUE,
    guest_name      TEXT    NOT NULL,
    check_in        TEXT    NOT NULL,
    check_out       TEXT    NOT NULL,
    total_price     INTEGER NOT NULL,
    status          TEXT    NOT NULL
      CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
    hold_expires_at INTEGER,
    refund_amount   INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS bookings_holds
    ON bookings (hold_expires_at) WHERE status = 'held';
  CREATE INDEX IF NOT EXISTS bookings_waiting
    ON bookings (seq) WHERE status = 'waiting';

  -- One row per taken night. The primary key makes double booking impossible,
  -- whatever the application code does.
  CREATE TABLE IF NOT EXISTS nights (
    date       TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL REFERENCES bookings (id)
  );
  CREATE INDEX IF NOT EXISTS nights_booking ON nights (booking_id);
`;

type Cache = { file: string; db: DatabaseSync };

const globalCache = globalThis as typeof globalThis & {
  __room12db?: Cache;
};

export function dataDir(): string {
  return path.resolve(
    /* turbopackIgnore: true */ process.cwd(),
    process.env.DATA_DIR || "data",
  );
}

export function openDatabase(): DatabaseSync {
  const file = path.join(dataDir(), "bookings.sqlite");
  const cached = globalCache.__room12db;
  if (cached && cached.file === file) return cached.db;

  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  // A booking is on disk before the guest is told about it.
  db.exec("PRAGMA busy_timeout = 10000");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = FULL");
  db.exec("PRAGMA fullfsync = ON");
  db.exec("PRAGMA checkpoint_fullfsync = ON");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(SCHEMA);

  globalCache.__room12db = { file, db };
  return db;
}
