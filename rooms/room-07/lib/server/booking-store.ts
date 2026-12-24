import { randomUUID } from "node:crypto";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { dayOf, formatDate, parseDate } from "../shared/dates.ts";
import { refundFor } from "../shared/refund.ts";
import { ROOM } from "../shared/room.ts";
import type { Booking, BookingStatus, Night } from "../shared/types.ts";
import { conflict, isBookingError, notFound } from "./errors.ts";
import { parseMove, parseNewBooking, type Stay } from "./validation.ts";

/**
 * The booking system: one SQLite file, one table of bookings, one table of taken nights.
 *
 * - `nights.date` is the primary key, so the database itself refuses to give one night to
 *   two guests, whatever the code above it does.
 * - Every change runs in one `BEGIN IMMEDIATE` transaction. Changes happen one after the
 *   other, and a crash leaves either all of a change or none of it.
 * - Nothing is ever deleted from `bookings`. A booking only changes its status.
 * - Time is settled first. Before any request reads or writes, holds that ran out are
 *   expired in the order they ran out, and the waiting list is served as of each of those
 *   moments. The result is the same whether that happens at once or days later.
 */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    seq             INTEGER PRIMARY KEY AUTOINCREMENT,
    id              TEXT    NOT NULL UNIQUE,
    guest_name      TEXT    NOT NULL,
    check_in        TEXT    NOT NULL,
    check_out       TEXT    NOT NULL CHECK (check_out > check_in),
    total_price     INTEGER NOT NULL CHECK (total_price > 0),
    status          TEXT    NOT NULL
                    CHECK (status IN ('held', 'confirmed', 'waiting', 'cancelled', 'expired')),
    hold_expires_at INTEGER CHECK ((status = 'held') = (hold_expires_at IS NOT NULL)),
    refund_amount   INTEGER NOT NULL DEFAULT 0 CHECK (refund_amount BETWEEN 0 AND total_price),
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS nights (
    date    TEXT    PRIMARY KEY,
    booking INTEGER NOT NULL REFERENCES bookings (seq)
  ) STRICT, WITHOUT ROWID;

  CREATE INDEX IF NOT EXISTS nights_by_booking ON nights (booking);
  CREATE INDEX IF NOT EXISTS open_holds   ON bookings (hold_expires_at) WHERE status = 'held';
  CREATE INDEX IF NOT EXISTS waiting_list ON bookings (seq)             WHERE status = 'waiting';
`;

type Row = {
  seq: number;
  id: string;
  guest_name: string;
  check_in: string;
  check_out: string;
  total_price: number;
  status: BookingStatus;
  hold_expires_at: number | null;
  refund_amount: number;
};

function toBooking(row: Row): Booking {
  return {
    id: row.id,
    guestName: row.guest_name,
    checkIn: row.check_in,
    checkOut: row.check_out,
    totalPrice: row.total_price,
    status: row.status,
    holdExpiresAt:
      row.hold_expires_at === null ? null : new Date(row.hold_expires_at).toISOString(),
    refundAmount: row.refund_amount,
  };
}

export type StoreOptions = {
  /** Path of the SQLite file, or `:memory:`. */
  file: string;
  holdSeconds: number;
  /** Milliseconds since the epoch. Tests pass their own clock. */
  clock?: () => number;
};

export class BookingStore {
  readonly #db: DatabaseSync;
  readonly #holdMs: number;
  readonly #clock: () => number;
  readonly #sql: ReturnType<typeof prepareStatements>;

  constructor({ file, holdSeconds, clock = Date.now }: StoreOptions) {
    this.#holdMs = Math.round(holdSeconds * 1000);
    this.#clock = clock;
    this.#db = new DatabaseSync(file);
    // A change is answered only after it is on disk: the log is flushed on every commit,
    // on macOS all the way through the drive's own cache.
    this.#db.exec(`
      PRAGMA busy_timeout = 10000;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA fullfsync = ON;
      PRAGMA checkpoint_fullfsync = ON;
      PRAGMA foreign_keys = ON;
    `);
    this.#db.exec(`BEGIN IMMEDIATE; ${SCHEMA} COMMIT;`);
    this.#sql = prepareStatements(this.#db);
  }

  close(): void {
    this.#db.close();
  }

  /** Brings the books up to date. Every other method does this by itself. */
  settle(): void {
    this.#read(() => undefined);
  }

  /** When the next hold runs out, if there is one. */
  nextExpiry(): number | null {
    return this.#read(() => {
      const row = this.#sql.nextExpiry.get() as { at: number | null };
      return row.at;
    });
  }

  list(): Booking[] {
    return this.#read(() => (this.#sql.all.all() as Row[]).map(toBooking));
  }

  get(id: string): Booking {
    return this.#read(() => toBooking(this.#find(id)));
  }

  availability({ from, to }: { from: number; to: number }): Night[] {
    return this.#read(() => {
      const rows = this.#sql.takenBetween.all(formatDate(from), formatDate(to));
      const taken = new Set((rows as { date: string }[]).map((row) => row.date));
      return Array.from({ length: to - from }, (_, index) => {
        const date = formatDate(from + index);
        return { date, available: !taken.has(date) };
      });
    });
  }

  create(input: unknown): Booking {
    return this.#write((now) => {
      const { guestName, hold, waitlist, ...stay } = parseNewBooking(input, dayOf(now));
      const available = !this.#isTaken(stay);
      if (!available && !waitlist) {
        throw conflict(
          "The room is already taken for at least one of these nights. " +
            "Choose other dates or join the waiting list.",
        );
      }

      const status = !available ? "waiting" : hold ? "held" : "confirmed";
      const row = this.#sql.insert.get({
        id: randomUUID(),
        guestName,
        checkIn: formatDate(stay.checkIn),
        checkOut: formatDate(stay.checkOut),
        totalPrice: (stay.checkOut - stay.checkIn) * ROOM.pricePerNight,
        status,
        holdExpiresAt: status === "held" ? now + this.#holdMs : null,
        now,
      }) as Row;
      if (status !== "waiting") this.#takeNights(row.seq, stay);
      return toBooking(row);
    });
  }

  confirm(id: string): Booking {
    return this.#write((now) => {
      const row = this.#find(id);
      if (row.status === "confirmed") return toBooking(row);
      if (row.status !== "held") {
        throw conflict(
          {
            waiting: "This booking is still on the waiting list, so it cannot be confirmed yet.",
            cancelled: "This booking was cancelled, so it cannot be confirmed.",
            expired: "This hold has run out, so it can no longer be confirmed.",
          }[row.status],
        );
      }
      return this.#setStatus(row.seq, "confirmed", 0, now);
    });
  }

  move(id: string, input: unknown): Booking {
    return this.#write((now) => {
      const row = this.#find(id);
      const stay = parseMove(input, dayOf(now));
      if (row.status !== "confirmed") {
        throw conflict(
          `Only a confirmed booking can be moved to other dates. This one is ${row.status}.`,
        );
      }
      if (this.#isTaken(stay, row.seq)) {
        throw conflict(
          "The room is already taken for at least one of the new nights. " +
            "Your booking has not been changed.",
        );
      }

      this.#sql.freeNights.run(row.seq);
      this.#takeNights(row.seq, stay);
      const moved = this.#sql.setStay.get({
        seq: row.seq,
        checkIn: formatDate(stay.checkIn),
        checkOut: formatDate(stay.checkOut),
        totalPrice: (stay.checkOut - stay.checkIn) * ROOM.pricePerNight,
        now,
      }) as Row;
      this.#serveWaitingList(now);
      return toBooking(moved);
    });
  }

  cancel(id: string): Booking {
    return this.#write((now) => {
      const row = this.#find(id);
      if (row.status === "cancelled") return toBooking(row);
      if (row.status === "expired") {
        throw conflict("This hold has already run out, so there is nothing to cancel.");
      }

      const daysLeft = parseDate(row.check_in)! - dayOf(now);
      const refund = row.status === "confirmed" ? refundFor(row.total_price, daysLeft) : 0;
      const cancelled = this.#setStatus(row.seq, "cancelled", refund, now);
      if (row.status !== "waiting") {
        this.#sql.freeNights.run(row.seq);
        this.#serveWaitingList(now);
      }
      return cancelled;
    });
  }

  /** Runs a query against books that are up to date. */
  #read<T>(work: () => T): T {
    if (this.#sql.anyExpired.get(this.#clock())) this.#write(() => undefined);
    return work();
  }

  /** Runs one change alone, on books that are up to date, and saves it before returning. */
  #write<T>(work: (now: number) => T): T {
    let outcome: { result: T } | { refusal: unknown };
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const now = this.#clock();
      this.#expireHolds(now);
      this.#db.exec("SAVEPOINT request");
      try {
        outcome = { result: work(now) };
      } catch (error) {
        if (!isBookingError(error)) throw error;
        // The guest is refused, but the holds that ran out before stay expired.
        this.#db.exec("ROLLBACK TO request");
        outcome = { refusal: error };
      }
      this.#db.exec("COMMIT");
    } catch (error) {
      try {
        this.#db.exec("ROLLBACK");
      } catch {
        // SQLite has already rolled back by itself, for example because the disk is full.
      }
      throw error;
    }
    if ("refusal" in outcome) throw outcome.refusal;
    return outcome.result;
  }

  /**
   * Replays every hold that ran out by `now`, one moment at a time. The waiting list is
   * served as of that moment, so "today" is the day the hold ran out, not the day we notice.
   * Holds that run out in the same millisecond free their nights together.
   */
  #expireHolds(now: number): void {
    for (;;) {
      const { at } = this.#sql.nextExpiry.get() as { at: number | null };
      if (at === null || at > now) return;
      this.#sql.freeNightsHeldUntil.run(at);
      this.#sql.expireHeldUntil.run({ at });
      this.#serveWaitingList(at);
    }
  }

  /**
   * Goes through the waiting list from oldest to newest and confirms every booking whose
   * nights are all free. Those that still do not fit are skipped and keep their place.
   */
  #serveWaitingList(at: number): void {
    const today = formatDate(dayOf(at));
    let after = 0;
    for (;;) {
      const next = this.#sql.nextWaitingThatFits.get({ after, today }) as Row | undefined;
      if (!next) return;
      this.#takeNights(next.seq, {
        checkIn: parseDate(next.check_in)!,
        checkOut: parseDate(next.check_out)!,
      });
      this.#setStatus(next.seq, "confirmed", 0, at);
      after = next.seq;
    }
  }

  #find(id: string): Row {
    const row = this.#sql.byId.get(id) as Row | undefined;
    if (!row) throw notFound("There is no booking with this id.");
    return row;
  }

  #isTaken(stay: Stay, exceptBy = 0): boolean {
    const from = formatDate(stay.checkIn);
    const to = formatDate(stay.checkOut);
    return this.#sql.anyTaken.get(from, to, exceptBy) !== undefined;
  }

  #takeNights(seq: number, stay: Stay): void {
    for (let day = stay.checkIn; day < stay.checkOut; day++) {
      this.#sql.takeNight.run(formatDate(day), seq);
    }
  }

  #setStatus(seq: number, status: BookingStatus, refund: number, now: number): Booking {
    return toBooking(this.#sql.setStatus.get({ seq, status, refund, now }) as Row);
  }
}

function prepareStatements(db: DatabaseSync) {
  const sql = (text: string): StatementSync => db.prepare(text);
  return {
    all: sql("SELECT * FROM bookings ORDER BY seq"),
    byId: sql("SELECT * FROM bookings WHERE id = ?"),
    insert: sql(`
      INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status,
                            hold_expires_at, created_at, updated_at)
      VALUES ($id, $guestName, $checkIn, $checkOut, $totalPrice, $status,
              $holdExpiresAt, $now, $now)
      RETURNING *`),
    setStatus: sql(`
      UPDATE bookings
      SET status = $status, hold_expires_at = NULL, refund_amount = $refund, updated_at = $now
      WHERE seq = $seq
      RETURNING *`),
    setStay: sql(`
      UPDATE bookings
      SET check_in = $checkIn, check_out = $checkOut, total_price = $totalPrice,
          updated_at = $now
      WHERE seq = $seq
      RETURNING *`),

    takenBetween: sql("SELECT date FROM nights WHERE date >= ? AND date < ?"),
    anyTaken: sql("SELECT 1 FROM nights WHERE date >= ? AND date < ? AND booking <> ? LIMIT 1"),
    takeNight: sql("INSERT INTO nights (date, booking) VALUES (?, ?)"),
    freeNights: sql("DELETE FROM nights WHERE booking = ?"),

    anyExpired: sql("SELECT 1 FROM bookings WHERE status = 'held' AND hold_expires_at <= ? LIMIT 1"),
    nextExpiry: sql("SELECT min(hold_expires_at) AS at FROM bookings WHERE status = 'held'"),
    freeNightsHeldUntil: sql(`
      DELETE FROM nights
      WHERE booking IN (SELECT seq FROM bookings WHERE status = 'held' AND hold_expires_at = ?)`),
    expireHeldUntil: sql(`
      UPDATE bookings
      SET status = 'expired', hold_expires_at = NULL, updated_at = $at
      WHERE status = 'held' AND hold_expires_at = $at`),

    nextWaitingThatFits: sql(`
      SELECT * FROM bookings AS waiting
      WHERE status = 'waiting' AND seq > $after AND check_in >= $today
        AND NOT EXISTS (
          SELECT 1 FROM nights
          WHERE nights.date >= waiting.check_in AND nights.date < waiting.check_out
        )
      ORDER BY seq
      LIMIT 1`),
  };
}
