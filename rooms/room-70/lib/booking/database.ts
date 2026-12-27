import { DatabaseSync } from "node:sqlite";

/** `PRAGMA user_version` counts the migrations that a database file has already had. Only ever append here. */
const MIGRATIONS = [
  `
  CREATE TABLE bookings (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, -- order of creation
    id TEXT NOT NULL UNIQUE,               -- the public, unguessable id
    guest_name TEXT NOT NULL,              -- as a JSON string, so that every possible character survives
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('held', 'confirmed', 'waiting', 'cancelled', 'expired')),
    hold_expires_at INTEGER,               -- milliseconds since 1970
    refund_amount INTEGER NOT NULL DEFAULT 0 CHECK (refund_amount >= 0),
    CHECK (check_in < check_out),
    CHECK ((status = 'held') = (hold_expires_at IS NOT NULL))
  ) STRICT;

  CREATE INDEX holds_by_expiry ON bookings (hold_expires_at) WHERE status = 'held';
  CREATE INDEX waiting_list ON bookings (seq) WHERE status = 'waiting';

  -- One row for each night that a held or confirmed booking takes up.
  -- The primary key makes it impossible to give a night to two guests.
  CREATE TABLE nights (
    night TEXT PRIMARY KEY,
    booking INTEGER NOT NULL REFERENCES bookings (seq)
  ) STRICT, WITHOUT ROWID;

  CREATE INDEX nights_by_booking ON nights (booking);
  `,
];

/** Opens a database file (or ":memory:") and brings its tables up to date. */
export function openDatabase(file: string): DatabaseSync {
  const database = new DatabaseSync(file);
  try {
    // Another process on the same file is waited for, not failed on.
    database.exec("PRAGMA busy_timeout = 10000");
    switchToWriteAheadLog(database);
    // A booking is on the disk before the guest hears about it. On macOS only a "full" fsync gets
    // through the drive's own cache; it costs about 5 ms for each write.
    database.exec("PRAGMA synchronous = FULL");
    database.exec("PRAGMA fullfsync = 1");
    database.exec("PRAGMA checkpoint_fullfsync = 1");
    database.exec("PRAGMA foreign_keys = ON");
    migrate(database);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

/**
 * The switch needs the file for itself for a moment, and SQLite does not wait for that even with a busy_timeout.
 * So if several processes open a new file at once, all but one have to try again.
 */
function switchToWriteAheadLog(database: DatabaseSync): void {
  const SQLITE_BUSY = 5;
  for (let triesLeft = 200; ; triesLeft--) {
    try {
      return database.exec("PRAGMA journal_mode = WAL");
    } catch (error) {
      if ((error as { errcode?: number }).errcode !== SQLITE_BUSY || triesLeft === 0) throw error;
      sleep(25);
    }
  }
}

/** Blocks the whole thread. Only for the few moments while the database is being opened. */
function sleep(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

/** Runs `work` as one all-or-nothing transaction that no other writer can get in between. */
export function inWriteTransaction<T>(database: DatabaseSync, work: () => T): T {
  return inTransaction(database, "BEGIN IMMEDIATE", work);
}

/** Runs `work` on one unchanging snapshot of the data, without waiting for writers. */
export function inReadTransaction<T>(database: DatabaseSync, work: () => T): T {
  return inTransaction(database, "BEGIN", work);
}

function inTransaction<T>(database: DatabaseSync, begin: string, work: () => T): T {
  database.exec(begin);
  try {
    const result = work();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch {
      // SQLite has already rolled back by itself, for example because the disk is full.
    }
    throw error;
  }
}

function migrate(database: DatabaseSync): void {
  inWriteTransaction(database, () => {
    const { user_version: version } = database.prepare("PRAGMA user_version").get() as { user_version: number };
    if (version > MIGRATIONS.length) {
      throw new Error(`The booking database has version ${version}, but this app only knows ${MIGRATIONS.length}.`);
    }
    for (const migration of MIGRATIONS.slice(version)) database.exec(migration);
    database.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
  });
}
