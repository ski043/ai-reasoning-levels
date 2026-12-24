import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const globalStore = globalThis as unknown as { __hotelDb?: DatabaseSync };

export function getDb(): DatabaseSync {
  if (globalStore.__hotelDb) return globalStore.__hotelDb;

  const dir = path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "./data");
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, "hotel.sqlite"));
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS bookings (
      seq            INTEGER PRIMARY KEY AUTOINCREMENT,
      id             TEXT    NOT NULL UNIQUE,
      guest_name     TEXT    NOT NULL,
      check_in       TEXT    NOT NULL,
      check_out      TEXT    NOT NULL,
      total_price    INTEGER NOT NULL,
      status         TEXT    NOT NULL CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
      hold_expires_at INTEGER,
      refund_amount  INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS bookings_status ON bookings (status, check_in);
  `);
  globalStore.__hotelDb = db;
  return db;
}
