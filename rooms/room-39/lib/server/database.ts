import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

let connection: DatabaseSync | undefined;

function initialize(db: DatabaseSync) {
  db.exec(`
    PRAGMA busy_timeout = 10000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    BEGIN IMMEDIATE;

    CREATE TABLE IF NOT EXISTS bookings (
      sequence INTEGER PRIMARY KEY,
      id TEXT NOT NULL UNIQUE,
      guestName TEXT NOT NULL,
      checkIn TEXT NOT NULL,
      checkOut TEXT NOT NULL,
      totalPrice INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
      holdExpiresAt TEXT,
      refundAmount INTEGER NOT NULL DEFAULT 0,
      CHECK (checkIn < checkOut),
      CHECK ((status = 'held') = (holdExpiresAt IS NOT NULL))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS active ON bookings(checkOut, checkIn)
      WHERE status IN ('held','confirmed');
    CREATE INDEX IF NOT EXISTS deadlines ON bookings(holdExpiresAt)
      WHERE status = 'held';
    CREATE INDEX IF NOT EXISTS queue ON bookings(sequence)
      WHERE status = 'waiting';
    COMMIT;
  `);
}

function openDatabase() {
  const directory = process.env.DATA_DIR || "./data";
  mkdirSync(directory, { recursive: true });
  const filename = join(directory, "bookings.sqlite");
  // On the very first open, two processes can try to switch the empty database
  // into WAL at once. SQLite may return SQLITE_BUSY without invoking its busy
  // handler for this lock upgrade. Drop the old handle before retrying setup.
  const deadline = Date.now() + 10_000;
  for (let wait = 5; ; wait = Math.min(wait * 2, 100)) {
    const db = new DatabaseSync(filename);
    try {
      initialize(db);
      return db;
    } catch (error) {
      db.close();
      if ((error as { errcode?: number }).errcode !== 5 || Date.now() >= deadline) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    }
  }
}

// Take the writer lock before reading availability or the clock. Even a read
// can release expired holds and change the queue. No asynchronous work inside.
export function transaction<T>(work: (db: DatabaseSync, now: number) => T): T {
  const db = (connection ??= openDatabase());
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work(db, Date.now());
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
