import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const globalStore = globalThis as unknown as { __hotelDb?: DatabaseSync };

/** Opened on the first request, never while building. */
export function db(): DatabaseSync {
  if (globalStore.__hotelDb) return globalStore.__hotelDb;
  const dir = path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.DATA_DIR || "./data");
  mkdirSync(dir, { recursive: true });
  const d = new DatabaseSync(path.join(dir, "bookings.sqlite"));
  // WAL + synchronous=FULL: a booking is on disk before the guest hears "yes".
  d.exec(`
    PRAGMA busy_timeout = 10000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA fullfsync = ON;
    CREATE TABLE IF NOT EXISTS bookings (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      guest_name TEXT NOT NULL,
      check_in INTEGER NOT NULL,
      check_out INTEGER NOT NULL,
      total_price INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
      hold_expires_at INTEGER,
      refund_amount INTEGER NOT NULL DEFAULT 0,
      CHECK (check_out > check_in),
      CHECK ((status = 'held') = (hold_expires_at IS NOT NULL))
    );
    CREATE INDEX IF NOT EXISTS active_stays ON bookings (check_in, check_out) WHERE status IN ('held','confirmed');
    CREATE INDEX IF NOT EXISTS holds ON bookings (hold_expires_at) WHERE status = 'held';
    CREATE INDEX IF NOT EXISTS waiting ON bookings (seq) WHERE status = 'waiting';
    -- Last line of defence: the database itself refuses a double booking.
    CREATE TRIGGER IF NOT EXISTS no_double_insert BEFORE INSERT ON bookings
      WHEN NEW.status IN ('held','confirmed') AND EXISTS (
        SELECT 1 FROM bookings WHERE status IN ('held','confirmed')
          AND check_in < NEW.check_out AND check_in > NEW.check_in - 30 AND check_out > NEW.check_in)
      BEGIN SELECT RAISE(ABORT, 'double booking'); END;
    CREATE TRIGGER IF NOT EXISTS no_double_update BEFORE UPDATE ON bookings
      WHEN NEW.status IN ('held','confirmed') AND EXISTS (
        SELECT 1 FROM bookings WHERE status IN ('held','confirmed') AND seq <> NEW.seq
          AND check_in < NEW.check_out AND check_in > NEW.check_in - 30 AND check_out > NEW.check_in)
      BEGIN SELECT RAISE(ABORT, 'double booking'); END;
  `);
  globalStore.__hotelDb = d;
  return d;
}
