import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// `nights` holds one row per occupied night. Its primary key makes a double
// booking impossible at the database level, whatever the code above it does.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    guest_name TEXT NOT NULL,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL,
    total_price INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
    hold_expires_at INTEGER,
    refund_amount INTEGER NOT NULL DEFAULT 0,
    CHECK ((status = 'held') = (hold_expires_at IS NOT NULL))
  ) STRICT;
  CREATE INDEX IF NOT EXISTS bookings_by_status ON bookings (status, seq);
  CREATE TABLE IF NOT EXISTS nights (
    date TEXT PRIMARY KEY,
    booking_seq INTEGER NOT NULL REFERENCES bookings (seq)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS nights_by_booking ON nights (booking_seq);
`;

const store = globalThis as typeof globalThis & { __roomDb?: DatabaseSync };

export function db(): DatabaseSync {
  if (!store.__roomDb) {
    const dir = path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "./data");
    mkdirSync(dir, { recursive: true });
    const database = new DatabaseSync(path.join(dir, "bookings.sqlite"));
    database.exec("PRAGMA busy_timeout = 10000");
    database.exec("PRAGMA journal_mode = WAL");
    database.exec("PRAGMA synchronous = FULL");
    database.exec("PRAGMA foreign_keys = ON");
    database.exec(SCHEMA);
    store.__roomDb = database;
  }
  return store.__roomDb;
}

/** Takes the write lock up front, so everything `run` reads stays true until it commits. */
export function transaction<T>(run: (database: DatabaseSync) => T): T {
  const database = db();
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = run(database);
    database.exec("COMMIT");
    return result;
  } catch (error) {
    if (database.isTransaction) database.exec("ROLLBACK");
    throw error;
  }
}
