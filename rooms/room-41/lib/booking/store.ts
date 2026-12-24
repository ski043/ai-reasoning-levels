import { randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync, StatementSync } from "node:sqlite";
import { daysBetween, nightsBetween, utcDate } from "./dates.ts";
import { assertNotPast, refundFor } from "./rules.ts";
import { BookingError, isBookingError, type Booking, type BookingStatus, type NewBooking, type Night, type Stay } from "./types.ts";

// Node's own SQLite. Loaded at run time so that no bundler tries to resolve it.
const { DatabaseSync: Database } = process.getBuiltinModule("node:sqlite");

interface Row {
  seq: number;
  id: string;
  guest_name: string;
  check_in: string;
  check_out: string;
  total_price: number;
  status: BookingStatus;
  hold_expires_at: number | null;
  refund_amount: number;
}

export interface StoreOptions {
  dataDir: string;
  pricePerNight: number;
  holdSeconds: number;
  now?: () => number;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    seq             INTEGER PRIMARY KEY AUTOINCREMENT,
    id              TEXT    NOT NULL UNIQUE,
    guest_name      TEXT    NOT NULL,
    check_in        TEXT    NOT NULL,
    check_out       TEXT    NOT NULL CHECK (check_out > check_in),
    total_price     INTEGER NOT NULL,
    status          TEXT    NOT NULL CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
    hold_expires_at INTEGER CHECK ((status = 'held') = (hold_expires_at IS NOT NULL)),
    refund_amount   INTEGER NOT NULL DEFAULT 0,
    created_at      INTEGER NOT NULL
  ) STRICT;

  -- One row per occupied night. The primary key is what makes a double booking
  -- impossible, whatever the code above it does.
  CREATE TABLE IF NOT EXISTS nights (
    date        TEXT    PRIMARY KEY,
    booking_seq INTEGER NOT NULL REFERENCES bookings (seq)
  ) STRICT, WITHOUT ROWID;

  CREATE INDEX IF NOT EXISTS nights_by_booking ON nights (booking_seq);
  CREATE INDEX IF NOT EXISTS open_holds ON bookings (hold_expires_at) WHERE status = 'held';
  CREATE INDEX IF NOT EXISTS waiting_list ON bookings (seq) WHERE status = 'waiting';
`;

// No I, L, O or U: a reference can be read aloud or copied by hand.
const REFERENCE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function newReference(): string {
  const part = () =>
    Array.from({ length: 5 }, () => REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)]).join("");
  return `LR-${part()}-${part()}-${part()}`;
}

/** SQLite does not wait here if a second server is preparing the same new file, so ask again until it is done. */
function startWal(db: DatabaseSync): void {
  const BUSY = 5, giveUp = Date.now() + 10_000;
  for (;;) {
    try {
      return db.exec("PRAGMA journal_mode = WAL");
    } catch (error) {
      const code = error instanceof Error && "errcode" in error ? Number(error.errcode) & 0xff : 0;
      if (code !== BUSY || Date.now() > giveUp) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

function toBooking(row: Row): Booking {
  return {
    id: row.id,
    guestName: row.guest_name,
    checkIn: row.check_in,
    checkOut: row.check_out,
    totalPrice: row.total_price,
    status: row.status,
    holdExpiresAt: row.hold_expires_at === null ? null : new Date(row.hold_expires_at).toISOString(),
    refundAmount: row.refund_amount,
  };
}

/**
 * The booking ledger.
 *
 * Every public method first brings the ledger up to the current moment: holds
 * that have run out are expired one instant at a time, in order, and the waiting
 * list is served at each of those instants. Because that happens inside the same
 * write lock as the request itself, nobody can see or take a night in between,
 * and it makes no difference whether the app was busy, idle or switched off when
 * a hold ran out.
 */
export class BookingStore {
  private readonly db: DatabaseSync;
  private readonly now: () => number;
  private readonly pricePerNight: number;
  private readonly holdMs: number;
  private readonly sql: Record<
    | "byId" | "all" | "nextExpiry" | "expireAt" | "freeExpired" | "nextWaiting" | "takenInRange"
    | "conflict" | "occupy" | "free" | "insert" | "confirm" | "cancel" | "move",
    StatementSync
  >;

  constructor(options: StoreOptions) {
    mkdirSync(options.dataDir, { recursive: true });
    this.now = options.now ?? Date.now;
    this.pricePerNight = options.pricePerNight;
    this.holdMs = Math.round(options.holdSeconds * 1000);

    const db = new Database(path.join(options.dataDir, "bookings.db"), { timeout: 10_000 });
    this.db = db;
    startWal(db);
    // A 201 is a promise: the commit is on disk before the guest hears about it.
    db.exec("PRAGMA synchronous = FULL; PRAGMA fullfsync = ON; PRAGMA foreign_keys = ON;");
    db.exec(`BEGIN IMMEDIATE; ${SCHEMA} COMMIT;`);

    const columns =
      "seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount";
    this.sql = {
      byId: db.prepare(`SELECT ${columns} FROM bookings WHERE id = ?`),
      all: db.prepare(`SELECT ${columns} FROM bookings ORDER BY seq`),
      nextExpiry: db.prepare(
        "SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?",
      ),
      freeExpired: db.prepare(
        "DELETE FROM nights WHERE booking_seq IN (SELECT seq FROM bookings WHERE status = 'held' AND hold_expires_at = ?)",
      ),
      expireAt: db.prepare(
        "UPDATE bookings SET status = 'expired', hold_expires_at = NULL WHERE status = 'held' AND hold_expires_at = ?",
      ),
      nextWaiting: db.prepare(
        `SELECT ${columns} FROM bookings AS b
         WHERE status = 'waiting' AND seq > ? AND check_in >= ?
           AND NOT EXISTS (SELECT 1 FROM nights WHERE date >= b.check_in AND date < b.check_out)
         ORDER BY seq LIMIT 1`,
      ),
      takenInRange: db.prepare("SELECT date FROM nights WHERE date >= ? AND date < ?"),
      conflict: db.prepare("SELECT 1 AS taken FROM nights WHERE date >= ? AND date < ? AND booking_seq <> ? LIMIT 1"),
      occupy: db.prepare("INSERT INTO nights (date, booking_seq) VALUES (?, ?)"),
      free: db.prepare("DELETE FROM nights WHERE booking_seq = ?"),
      insert: db.prepare(
        `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ),
      confirm: db.prepare("UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE seq = ?"),
      cancel: db.prepare(
        "UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE seq = ?",
      ),
      move: db.prepare("UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE seq = ?"),
    };
  }

  close(): void {
    this.db.close();
  }

  availability(from: string, to: string): Night[] {
    return this.read(() => {
      const taken = new Set((this.sql.takenInRange.all(from, to) as unknown as { date: string }[]).map((r) => r.date));
      return nightsBetween(from, to).map((date) => ({ date, available: !taken.has(date) }));
    });
  }

  list(): Booking[] {
    return this.read(() => (this.sql.all.all() as unknown as Row[]).map(toBooking));
  }

  get(id: string): Booking {
    return this.read(() => toBooking(this.find(id)));
  }

  create(request: NewBooking): Booking {
    return this.write((now) => {
      assertNotPast(request, utcDate(now));
      const available = !this.isTaken(request);
      if (!available && !request.waitlist) {
        throw new BookingError(409, "Some of those nights are already taken. Choose other dates or join the waiting list.");
      }
      const status: BookingStatus = !available ? "waiting" : request.hold ? "held" : "confirmed";
      const id = newReference();
      const { lastInsertRowid } = this.sql.insert.run(
        id,
        request.guestName,
        request.checkIn,
        request.checkOut,
        this.priceOf(request),
        status,
        status === "held" ? now + this.holdMs : null,
        now,
      );
      if (available) this.occupy(Number(lastInsertRowid), request);
      return toBooking(this.find(id));
    });
  }

  confirm(id: string): Booking {
    return this.write(() => {
      const row = this.find(id);
      if (row.status === "confirmed") return toBooking(row);
      if (row.status !== "held") {
        throw new BookingError(409, {
          waiting: "This stay is still on the waiting list. It is confirmed automatically when the nights become free.",
          cancelled: "This stay was cancelled, so it cannot be confirmed.",
          expired: "This hold has run out, so it cannot be confirmed. Please book the nights again.",
        }[row.status]);
      }
      this.sql.confirm.run(row.seq);
      return toBooking(this.find(id));
    });
  }

  move(id: string, stay: Stay): Booking {
    return this.write((now) => {
      const row = this.find(id);
      const today = utcDate(now);
      assertNotPast(stay, today);
      if (row.status !== "confirmed") {
        throw new BookingError(409, `Only a confirmed stay can be moved. This one is ${row.status}.`);
      }
      if (this.isTaken(stay, row.seq)) {
        throw new BookingError(409, "Some of those nights belong to another guest. Your stay has not been changed.");
      }
      this.sql.free.run(row.seq);
      this.sql.move.run(stay.checkIn, stay.checkOut, this.priceOf(stay), row.seq);
      this.occupy(row.seq, stay);
      this.serveWaitingList(today);
      return toBooking(this.find(id));
    });
  }

  cancel(id: string): Booking {
    return this.write((now) => {
      const row = this.find(id);
      if (row.status === "cancelled") return toBooking(row);
      if (row.status === "expired") {
        throw new BookingError(409, "This hold has already run out, so there is nothing to cancel.");
      }
      const today = utcDate(now);
      const refund = row.status === "confirmed" ? refundFor(row.total_price, row.check_in, today) : 0;
      this.sql.free.run(row.seq);
      this.sql.cancel.run(refund, row.seq);
      this.serveWaitingList(today);
      return toBooking(this.find(id));
    });
  }

  /** Expire every hold that is due. Requests do this themselves; it is also run at startup. */
  settle(): void {
    this.read(() => undefined);
  }

  private priceOf(stay: Stay): number {
    return daysBetween(stay.checkIn, stay.checkOut) * this.pricePerNight;
  }

  private find(id: string): Row {
    const row = this.sql.byId.get(id) as unknown as Row | undefined;
    if (!row) throw new BookingError(404, "There is no booking with that reference.");
    return row;
  }

  private isTaken(stay: Stay, exceptSeq = -1): boolean {
    return this.sql.conflict.get(stay.checkIn, stay.checkOut, exceptSeq) !== undefined;
  }

  private occupy(seq: number, stay: Stay): void {
    for (const night of nightsBetween(stay.checkIn, stay.checkOut)) this.sql.occupy.run(night, seq);
  }

  private hasDueHolds(now: number): boolean {
    return (this.sql.nextExpiry.get(now) as unknown as { at: number | null }).at !== null;
  }

  private expireDueHolds(now: number): void {
    for (;;) {
      const { at } = this.sql.nextExpiry.get(now) as unknown as { at: number | null };
      if (at === null) return;
      // Holds that share an instant end together, before anyone on the list is served.
      this.sql.freeExpired.run(at);
      this.sql.expireAt.run(at);
      this.serveWaitingList(utcDate(at));
    }
  }

  /** Oldest first; guests who still do not fit keep their place. `today` is the day the nights became free. */
  private serveWaitingList(today: string): void {
    let after = 0;
    for (;;) {
      const row = this.sql.nextWaiting.get(after, today) as unknown as Row | undefined;
      if (!row) return;
      this.sql.confirm.run(row.seq);
      this.occupy(row.seq, { checkIn: row.check_in, checkOut: row.check_out });
      after = row.seq;
    }
  }

  private read<T>(query: () => T): T {
    this.db.exec("BEGIN");
    try {
      if (!this.hasDueHolds(this.now())) return query();
    } finally {
      this.db.exec("COMMIT");
    }
    return this.write(query);
  }

  private write<T>(change: (now: number) => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      // The clock is read under the lock, so time never runs backwards between two guests.
      const now = this.now();
      this.expireDueHolds(now);
      let result: T;
      try {
        result = change(now);
      } catch (error) {
        // A refused request changes nothing itself, but the holds that ended still ended.
        if (isBookingError(error)) this.db.exec("COMMIT");
        throw error;
      }
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
