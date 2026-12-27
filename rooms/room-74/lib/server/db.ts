import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "./config";

const globalStore = globalThis as unknown as { __room74Db?: DatabaseSync };

/** Opened lazily, so that building the app never touches DATA_DIR. */
export function getDb(): DatabaseSync {
  if (globalStore.__room74Db) return globalStore.__room74Db;

  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(/* turbopackIgnore: true */ dir, "bookings.sqlite"));

  // WAL + synchronous=FULL: a committed booking survives crashes and power cuts.
  db.exec(`
    PRAGMA busy_timeout = 10000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;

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
      refund_amount   INTEGER NOT NULL DEFAULT 0,
      created_at      INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bookings_by_status ON bookings (status, check_in, check_out);
  `);

  globalStore.__room74Db = db;
  return db;
}
