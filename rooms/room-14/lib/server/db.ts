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
    status          TEXT    NOT NULL
                    CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
    hold_expires_at INTEGER,                            -- ms since epoch, only while held
    refund_amount   INTEGER NOT NULL DEFAULT 0,
    CHECK (check_in < check_out),
    CHECK ((status = 'held') = (hold_expires_at IS NOT NULL))
  );
  CREATE INDEX IF NOT EXISTS bookings_by_status ON bookings (status, check_in, check_out);
  CREATE INDEX IF NOT EXISTS bookings_holds ON bookings (hold_expires_at) WHERE status = 'held';

  -- Last line of defence: the database itself refuses two guests for one night.
  CREATE TRIGGER IF NOT EXISTS one_guest_per_night_insert
  BEFORE INSERT ON bookings WHEN NEW.status IN ('held','confirmed')
  BEGIN
    SELECT RAISE(ABORT, 'double booking') WHERE EXISTS (
      SELECT 1 FROM bookings WHERE status IN ('held','confirmed')
        AND check_in < NEW.check_out AND check_out > NEW.check_in);
  END;
  CREATE TRIGGER IF NOT EXISTS one_guest_per_night_update
  BEFORE UPDATE ON bookings WHEN NEW.status IN ('held','confirmed')
  BEGIN
    SELECT RAISE(ABORT, 'double booking') WHERE EXISTS (
      SELECT 1 FROM bookings WHERE status IN ('held','confirmed') AND seq <> NEW.seq
        AND check_in < NEW.check_out AND check_out > NEW.check_in);
  END;
`;

// One connection per process, even if the bundler loads this module twice.
const store = globalThis as typeof globalThis & { __room14db?: DatabaseSync };

export function database(): DatabaseSync {
  if (store.__room14db) return store.__room14db;
  const dir = path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "data");
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, "bookings.sqlite"));
  // A booking is only acknowledged once it is really on disk.
  db.exec(`
    PRAGMA busy_timeout = 10000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA fullfsync = ON;
    PRAGMA checkpoint_fullfsync = ON;
  `);
  db.exec(SCHEMA);
  store.__room14db = db;
  return db;
}
