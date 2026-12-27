// SQLite storage through Node's built-in node:sqlite (no dependency to install).
// The database is opened on first use, never while the app is being built.

import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

type SqlValue = string | number | null;

export interface Statement {
  run(...params: SqlValue[]): unknown;
  get(...params: SqlValue[]): unknown;
  all(...params: SqlValue[]): unknown[];
}

export interface Database {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  close(): void;
}

// `nights` enforces "one guest per night" in the schema itself: only held and
// confirmed bookings have rows there, and a night can appear only once.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    seq             INTEGER PRIMARY KEY AUTOINCREMENT,
    id              TEXT    NOT NULL UNIQUE,
    guest_name      TEXT    NOT NULL,
    check_in        TEXT    NOT NULL,
    check_out       TEXT    NOT NULL,
    total_price     INTEGER NOT NULL,
    status          TEXT    NOT NULL
                    CHECK (status IN ('held', 'confirmed', 'waiting', 'cancelled', 'expired')),
    hold_expires_at INTEGER,
    refund_amount   INTEGER NOT NULL DEFAULT 0,
    CHECK ((status = 'held') = (hold_expires_at IS NOT NULL)),
    CHECK (check_in < check_out)
  );
  CREATE INDEX IF NOT EXISTS bookings_holds ON bookings (hold_expires_at) WHERE status = 'held';
  CREATE INDEX IF NOT EXISTS bookings_waiting ON bookings (seq) WHERE status = 'waiting';
  CREATE TABLE IF NOT EXISTS nights (
    night      TEXT NOT NULL PRIMARY KEY,
    booking_id TEXT NOT NULL REFERENCES bookings (id)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS nights_booking ON nights (booking_id);
`;

interface Handle {
  file: string;
  db: Database;
}

// Cached on globalThis: every route bundle of the server shares one connection.
const cache = globalThis as typeof globalThis & { __yearKeeperLedger?: Handle };

function sleep(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function open(file: string): Database {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as {
    DatabaseSync: new (location: string) => Database;
  };
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout = 10000');
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA synchronous = FULL');
    db.exec('PRAGMA foreign_keys = ON');
    db.exec(`BEGIN IMMEDIATE; ${SCHEMA} COMMIT;`);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

export function database(): Database {
  const cached = cache.__yearKeeperLedger;
  // Reopen if somebody removed the data folder under a running server.
  if (cached && existsSync(cached.file)) return cached.db;
  if (cached) {
    cache.__yearKeeperLedger = undefined;
    cached.db.close();
  }

  const dir = path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.DATA_DIR || 'data');
  mkdirSync(dir, { recursive: true });
  const file = path.join(/* turbopackIgnore: true */ dir, 'bookings.sqlite');

  // Switching a brand-new file to WAL can report "busy" at once (without honouring
  // busy_timeout) if a second process is opening it at the same moment.
  for (let attempt = 1; ; attempt++) {
    try {
      const db = open(file);
      cache.__yearKeeperLedger = { file, db };
      return db;
    } catch (error) {
      if (attempt >= 20 || !/locked|busy/i.test(String((error as Error).message))) throw error;
      sleep(25 * attempt);
    }
  }
}
