import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { daysBetween, eachNight, utcDate } from "./dates.ts";
import { conflict, isBookingError, notFound } from "./errors.ts";
import { ROOM, holdMilliseconds } from "./room.ts";
import type { Booking, BookingStatus, Night } from "./types.ts";
import { assertNotPast, type NewBooking, type StayDates } from "./validate.ts";

/*
 * How this stays correct
 *
 * - `nights` has one row for each night that is taken. Its primary key is the date, so the database
 *   itself refuses to give one night to two bookings.
 * - Every change runs in one BEGIN IMMEDIATE transaction, so changes happen strictly one after another,
 *   even if two servers share the same folder.
 * - Nothing depends on a timer. Before anything is read or changed, `settle` replays every hold that has
 *   run out since the last time, in the order they ran out, and serves the waiting list after each one.
 */

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    seq             INTEGER PRIMARY KEY AUTOINCREMENT,
    id              TEXT    NOT NULL UNIQUE,
    guest_name      TEXT    NOT NULL,
    check_in        TEXT    NOT NULL,
    check_out       TEXT    NOT NULL,
    total_price     INTEGER NOT NULL CHECK (total_price > 0),
    status          TEXT    NOT NULL CHECK (status IN ('held', 'confirmed', 'waiting', 'cancelled', 'expired')),
    hold_expires_at INTEGER,
    refund_amount   INTEGER NOT NULL DEFAULT 0 CHECK (refund_amount BETWEEN 0 AND total_price),
    created_at      INTEGER NOT NULL,
    CHECK (check_in < check_out),
    CHECK ((status = 'held') = (hold_expires_at IS NOT NULL))
  ) STRICT;

  CREATE INDEX IF NOT EXISTS bookings_holds ON bookings (hold_expires_at) WHERE status = 'held';
  CREATE INDEX IF NOT EXISTS bookings_waiting ON bookings (seq) WHERE status = 'waiting';

  CREATE TABLE IF NOT EXISTS nights (
    date        TEXT    PRIMARY KEY,
    booking_seq INTEGER NOT NULL REFERENCES bookings (seq)
  ) STRICT, WITHOUT ROWID;

  CREATE INDEX IF NOT EXISTS nights_booking ON nights (booking_seq);
`;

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

function priceOf(stay: StayDates): number {
  return daysBetween(stay.checkIn, stay.checkOut) * ROOM.pricePerNight;
}

export function refundFor(totalPrice: number, checkIn: string, today: string): number {
  const days = daysBetween(today, checkIn);
  if (days >= 7) return totalPrice;
  if (days >= 2) return Math.floor(totalPrice / 2);
  return 0;
}

export class BookingStore {
  readonly #db: DatabaseSync;
  readonly #clock: () => number;
  readonly #statements = new Map<string, StatementSync>();

  constructor(file: string, clock: () => number = Date.now) {
    this.#clock = clock;
    this.#db = new DatabaseSync(file);
    this.#db.exec("PRAGMA busy_timeout = 10000");
    this.#useWriteAheadLog();
    // FULL makes a change reach the disk before the guest is told that it worked.
    this.#db.exec("PRAGMA synchronous = FULL");
    // On a Mac, only this makes the drive itself write everything down.
    this.#db.exec("PRAGMA fullfsync = ON");
    this.#db.exec("PRAGMA foreign_keys = ON");
    this.#db.exec(SCHEMA);
  }

  /** SQLite does not wait for other processes here, and two servers may open a new database at the same moment. */
  #useWriteAheadLog(): void {
    const patience = Date.now() + 10_000;
    for (;;) {
      try {
        this.#db.exec("PRAGMA journal_mode = WAL");
        return;
      } catch (error) {
        if ((error as { errcode?: number }).errcode !== 5 || Date.now() > patience) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
      }
    }
  }

  close(): void {
    this.#db.close();
  }

  availability(from: string, to: string): Night[] {
    this.#settleIfDue();
    const taken = new Set(
      (this.#sql("SELECT date FROM nights WHERE date >= ? AND date < ?").all(from, to) as { date: string }[]).map(
        (row) => row.date,
      ),
    );
    return eachNight(from, to).map((date) => ({ date, available: !taken.has(date) }));
  }

  list(): Booking[] {
    this.#settleIfDue();
    return (this.#sql("SELECT * FROM bookings ORDER BY seq").all() as unknown as Row[]).map(toBooking);
  }

  get(id: string): Booking {
    this.#settleIfDue();
    return toBooking(this.#find(id));
  }

  create(request: NewBooking): Booking {
    return this.#change((now) => {
      assertNotPast(request.checkIn, utcDate(now));
      const taken = this.#firstTakenNight(request);
      if (taken !== null && !request.waitlist) {
        throw conflict(`The room is already taken on the night of ${taken}. Choose other dates, or join the waiting list.`);
      }
      const status: BookingStatus = taken !== null ? "waiting" : request.hold ? "held" : "confirmed";
      const id = randomUUID();
      const { lastInsertRowid } = this.#sql(
        `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        request.guestName,
        request.checkIn,
        request.checkOut,
        priceOf(request),
        status,
        status === "held" ? now + holdMilliseconds() : null,
        now,
      );
      if (status !== "waiting") this.#takeNights(Number(lastInsertRowid), request);
      return this.#find(id);
    });
  }

  confirm(id: string): Booking {
    return this.#change(() => {
      const row = this.#find(id);
      if (row.status === "confirmed") return row;
      if (row.status === "expired") throw conflict("This hold has run out, so it can no longer be confirmed.");
      if (row.status !== "held") throw conflict(`Only a held booking can be confirmed. This one is ${row.status}.`);
      this.#sql("UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE seq = ?").run(row.seq);
      return this.#find(id);
    });
  }

  move(id: string, stay: StayDates): Booking {
    return this.#change((now) => {
      assertNotPast(stay.checkIn, utcDate(now));
      const row = this.#find(id);
      if (row.status !== "confirmed") {
        throw conflict(`Only a confirmed booking can be moved to other dates. This one is ${row.status}.`);
      }
      const taken = this.#firstTakenNight(stay, row.seq);
      if (taken !== null) {
        throw conflict(`The room is already taken on the night of ${taken}. Your booking has not been changed.`);
      }
      this.#freeNights(row.seq);
      this.#takeNights(row.seq, stay);
      this.#sql("UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE seq = ?").run(
        stay.checkIn,
        stay.checkOut,
        priceOf(stay),
        row.seq,
      );
      this.#serveWaitingList(now);
      return this.#find(id);
    });
  }

  cancel(id: string): Booking {
    return this.#change((now) => {
      const row = this.#find(id);
      if (row.status === "cancelled") return row;
      if (row.status === "expired") throw conflict("This hold has already run out, so there is nothing to cancel.");
      const refund = row.status === "confirmed" ? refundFor(row.total_price, row.check_in, utcDate(now)) : 0;
      this.#sql(
        "UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE seq = ?",
      ).run(refund, row.seq);
      if (row.status !== "waiting") {
        this.#freeNights(row.seq);
        this.#serveWaitingList(now);
      }
      return this.#find(id);
    });
  }

  /** Runs one change as a single transaction, with everything that is overdue settled first. */
  #change(work: (now: number) => Row): Booking {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      // Read the clock only once we hold the write lock, so that changes are stamped in the order they happen.
      const now = this.#clock();
      this.#settle(now);
      const row = work(now);
      this.#db.exec("COMMIT");
      return toBooking(row);
    } catch (error) {
      // A BookingError is always thrown before the change writes anything, so only settled holds are kept.
      this.#db.exec(isBookingError(error) ? "COMMIT" : "ROLLBACK");
      throw error;
    }
  }

  #settleIfDue(): void {
    const due = this.#sql(
      "SELECT 1 FROM bookings WHERE status = 'held' AND hold_expires_at <= ? LIMIT 1",
    ).get(this.#clock());
    if (!due) return;
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      this.#settle(this.#clock());
      this.#db.exec("COMMIT");
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Replays every hold that has run out by `now`, each at its own moment and in order. */
  #settle(now: number): void {
    for (;;) {
      const next = this.#sql(
        "SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?",
      ).get(now) as { at: number | null };
      if (next.at === null) return;
      this.#sql(
        "DELETE FROM nights WHERE booking_seq IN (SELECT seq FROM bookings WHERE status = 'held' AND hold_expires_at = ?)",
      ).run(next.at);
      this.#sql(
        "UPDATE bookings SET status = 'expired', hold_expires_at = NULL WHERE status = 'held' AND hold_expires_at = ?",
      ).run(next.at);
      this.#serveWaitingList(next.at);
    }
  }

  /** Confirms, oldest first, every waiting booking that fits. `at` is the moment the nights became free. */
  #serveWaitingList(at: number): void {
    const today = utcDate(at);
    let lastSeq = 0;
    for (;;) {
      const row = this.#sql(
        `SELECT * FROM bookings AS b
         WHERE status = 'waiting' AND seq > ? AND check_in >= ?
           AND NOT EXISTS (SELECT 1 FROM nights WHERE date >= b.check_in AND date < b.check_out)
         ORDER BY seq LIMIT 1`,
      ).get(lastSeq, today) as unknown as Row | undefined;
      if (!row) return;
      this.#takeNights(row.seq, { checkIn: row.check_in, checkOut: row.check_out });
      this.#sql("UPDATE bookings SET status = 'confirmed' WHERE seq = ?").run(row.seq);
      lastSeq = row.seq;
    }
  }

  #find(id: string): Row {
    const row = this.#sql("SELECT * FROM bookings WHERE id = ?").get(id) as unknown as Row | undefined;
    if (!row) throw notFound();
    return row;
  }

  #firstTakenNight(stay: StayDates, exceptSeq = -1): string | null {
    const row = this.#sql(
      "SELECT MIN(date) AS date FROM nights WHERE date >= ? AND date < ? AND booking_seq <> ?",
    ).get(stay.checkIn, stay.checkOut, exceptSeq) as { date: string | null };
    return row.date;
  }

  #takeNights(seq: number, stay: StayDates): void {
    const insert = this.#sql("INSERT INTO nights (date, booking_seq) VALUES (?, ?)");
    for (const date of eachNight(stay.checkIn, stay.checkOut)) insert.run(date, seq);
  }

  #freeNights(seq: number): void {
    this.#sql("DELETE FROM nights WHERE booking_seq = ?").run(seq);
  }

  #sql(text: string): StatementSync {
    let statement = this.#statements.get(text);
    if (!statement) {
      statement = this.#db.prepare(text);
      this.#statements.set(text, statement);
    }
    return statement;
  }
}

// Next.js bundles each route separately, so the one shared connection has to live on globalThis.
const shared = globalThis as typeof globalThis & { __bookingStore?: BookingStore };

export function bookingStore(): BookingStore {
  if (!shared.__bookingStore) {
    const folder = path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.DATA_DIR || "data");
    mkdirSync(folder, { recursive: true });
    shared.__bookingStore = new BookingStore(path.join(folder, "bookings.sqlite"));
  }
  return shared.__bookingStore;
}
