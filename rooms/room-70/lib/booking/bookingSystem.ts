import { randomUUID } from "node:crypto";
import type { DatabaseSync, StatementSync } from "node:sqlite";
import { inReadTransaction, inWriteTransaction } from "./database.ts";
import { addDays, datesBetween, utcDateOf } from "./dates.ts";
import { BookingError, bookingNotFound } from "./errors.ts";
import { refundFor, totalPrice } from "./pricing.ts";
import type { Booking, BookingStatus, IsoDate, NightAvailability, Stay } from "./types.ts";
import { parseBookingRequest, parseStay, requireAvailabilityRange, requireNotInPast } from "./validation.ts";
import { readableNights } from "./wording.ts";

export interface BookingSystemOptions {
  database: DatabaseSync;
  /** The current time in milliseconds since 1970. */
  now: () => number;
  /** How long a new hold lasts. */
  holdSeconds: () => number;
}

/** One request that changes bookings, for example `(bookings) => bookings.cancel(id)`. */
export type Change = (bookings: Pick<BookingSystem, "create" | "confirm" | "move" | "cancel">) => Booking;

interface BookingRow {
  seq: number;
  id: string;
  guest_name: string;
  check_in: IsoDate;
  check_out: IsoDate;
  status: BookingStatus;
  hold_expires_at: number | null;
  refund_amount: number;
}

/** The last moment that still has a four-digit year. */
const END_OF_TIME = new Date("9999-12-31T23:59:59.999Z").getTime();

/**
 * The hotel's one room and everybody who wants it.
 *
 * Nothing runs in the background. Instead, every call first settles the past: it lets each hold that
 * has run out expire, in order and as if at its exact moment, and serves the waiting list each time.
 * Only then does it do its own work, in the same transaction. So the answer is always right, even when
 * nobody has called for days or the app was not running.
 *
 * Methods throw a `BookingError` if the request has to be refused.
 */
export class BookingSystem {
  private readonly database: DatabaseSync;
  private readonly now: () => number;
  private readonly holdSeconds: () => number;
  private readonly statements: ReturnType<typeof prepareStatements>;
  private isInTransaction = false;

  constructor(options: BookingSystemOptions) {
    this.database = options.database;
    this.now = options.now;
    this.holdSeconds = options.holdSeconds;
    this.statements = prepareStatements(options.database);
  }

  availability(from: unknown, to: unknown): NightAvailability[] {
    const range = requireAvailabilityRange(from, to);
    return this.read(() => {
      const taken = new Set(this.takenNights(range.from, range.to));
      return datesBetween(range.from, range.to).map((date) => ({ date, available: !taken.has(date) }));
    });
  }

  /** All bookings of every status, oldest first. */
  list(): Booking[] {
    return this.read(() => (this.statements.allBookings.all() as BookingRow[]).map(toBooking));
  }

  get(id: string): Booking {
    return this.read(() => toBooking(this.find(id)));
  }

  create(body: unknown): Booking {
    const { guestName, stay, hold, waitlist } = parseBookingRequest(body);
    return this.write((now) => {
      requireNotInPast(stay, utcDateOf(now));
      const taken = this.takenNights(stay.checkIn, stay.checkOut);
      if (taken.length > 0 && !waitlist) {
        throw conflict(
          `We are sorry, the room is already taken for ${readableNights(taken)}. ` +
            "Please choose other dates or join the waiting list.",
        );
      }

      const status: BookingStatus = taken.length > 0 ? "waiting" : hold ? "held" : "confirmed";
      const id = randomUUID();
      const { lastInsertRowid } = this.statements.insertBooking.run(
        id,
        JSON.stringify(guestName),
        stay.checkIn,
        stay.checkOut,
        status,
        status === "held" ? this.holdExpiry(now) : null,
      );
      if (status !== "waiting") this.takeNights(Number(lastInsertRowid), stay);
      return toBooking(this.find(id));
    });
  }

  confirm(id: string): Booking {
    return this.write(() => {
      const booking = this.find(id);
      if (booking.status === "confirmed") return toBooking(booking);
      if (booking.status !== "held") throw conflict(WHY_NOT_CONFIRMED[booking.status]);
      this.statements.setStatus.run("confirmed", 0, booking.seq);
      return toBooking(this.find(id));
    });
  }

  /** Moves a confirmed booking to new dates. */
  move(id: string, body: unknown): Booking {
    const stay = parseStay(body);
    return this.write((now) => {
      const today = utcDateOf(now);
      requireNotInPast(stay, today);
      const booking = this.find(id);
      if (booking.status !== "confirmed") throw conflict(WHY_NOT_MOVED[booking.status]);

      const takenByOthers = this.takenNights(stay.checkIn, stay.checkOut, booking.seq);
      if (takenByOthers.length > 0) {
        throw conflict(
          `We are sorry, another guest has the room for ${readableNights(takenByOthers)}. ` +
            "Your booking has not been changed.",
        );
      }

      this.statements.freeNights.run(booking.seq);
      this.statements.setStay.run(stay.checkIn, stay.checkOut, booking.seq);
      this.takeNights(booking.seq, stay);
      this.serveWaitingList(today);
      return toBooking(this.find(id));
    });
  }

  cancel(id: string): Booking {
    return this.write((now) => {
      const today = utcDateOf(now);
      const booking = this.find(id);
      if (booking.status === "cancelled") return toBooking(booking);
      if (booking.status === "expired") {
        throw conflict("This hold has already run out, so there is nothing left to cancel.");
      }

      const refund = booking.status === "confirmed" ? refundFor(toStay(booking), today) : 0;
      this.statements.setStatus.run("cancelled", refund, booking.seq);
      this.statements.freeNights.run(booking.seq);
      this.serveWaitingList(today);
      return toBooking(this.find(id));
    });
  }

  /**
   * Does several changes one after the other, but in one transaction, so that they share the slow part:
   * the flush to the disk. A refused change does not disturb the others. Any other error undoes them all.
   */
  changeTogether(changes: readonly Change[]): (Booking | BookingError)[] {
    return this.transact(() => changes.map((change) => resultOrRefusal(() => change(this))));
  }

  /** Settles the past, then runs `work`, with nobody else writing in between. */
  private write<T>(work: (now: number) => T): T {
    const outcome = this.transact(() => {
      // Read the clock only now: getting the lock may have taken a while.
      const now = this.now();
      this.settle(now);
      return resultOrRefusal(() => work(now));
    });
    if (outcome instanceof BookingError) throw outcome;
    return outcome;
  }

  /** Runs `work` in a write transaction, which is the one of `changeTogether` if that has already begun. */
  private transact<T>(work: () => T): T {
    if (this.isInTransaction) return work();
    this.isInTransaction = true;
    try {
      return inWriteTransaction(this.database, work);
    } finally {
      this.isInTransaction = false;
    }
  }

  /** Runs `work` on settled data. Needs no write lock as long as no hold has run out. */
  private read<T>(work: () => T): T {
    const answer = inReadTransaction(this.database, () => {
      const nextExpiry = this.nextHoldExpiry();
      const isSettled = nextExpiry === null || nextExpiry > this.now();
      return isSettled ? { value: work() } : null;
    });
    return answer ? answer.value : this.write(work);
  }

  /** Brings the bookings to the state they have at `now` if every hold expired at its exact moment. */
  private settle(now: number): void {
    for (;;) {
      const expiry = this.nextHoldExpiry();
      if (expiry === null || expiry > now) return;
      this.statements.freeNightsOfHoldsExpiringAt.run(expiry);
      this.statements.expireHoldsExpiringAt.run(expiry);
      this.serveWaitingList(utcDateOf(expiry));
    }
  }

  /**
   * Confirms every waiting booking that fits, oldest first. Has to follow whenever nights become free.
   * One pass is enough: confirming only takes nights, so whoever was skipped still does not fit.
   */
  private serveWaitingList(today: IsoDate): void {
    let lastServed = 0;
    for (;;) {
      const next = this.statements.nextWaitingThatFits.get(lastServed, today) as BookingRow | undefined;
      if (!next) return;
      this.statements.setStatus.run("confirmed", 0, next.seq);
      this.takeNights(next.seq, toStay(next));
      lastServed = next.seq;
    }
  }

  private nextHoldExpiry(): number | null {
    return (this.statements.nextHoldExpiry.get() as { expiry: number | null }).expiry;
  }

  private holdExpiry(now: number): number {
    return Math.min(now + Math.round(this.holdSeconds() * 1000), END_OF_TIME);
  }

  private find(id: string): BookingRow {
    const row = this.statements.bookingById.get(id) as BookingRow | undefined;
    if (!row) throw bookingNotFound();
    return row;
  }

  /** Nights from `from` up to `to` that are not available, except those of the booking `ignoring`. */
  private takenNights(from: IsoDate, to: IsoDate, ignoring = 0): IsoDate[] {
    const rows = this.statements.takenNights.all(from, to, ignoring) as { night: IsoDate }[];
    return rows.map((row) => row.night);
  }

  private takeNights(seq: number, stay: Stay): void {
    for (const night of datesBetween(stay.checkIn, stay.checkOut)) this.statements.takeNight.run(night, seq);
  }
}

const WHY_NOT_CONFIRMED: Record<Exclude<BookingStatus, "held" | "confirmed">, string> = {
  waiting: "This booking is on the waiting list. It is confirmed by itself as soon as its nights become free.",
  cancelled: "This booking was cancelled, so it can no longer be confirmed. Please make a new one.",
  expired: "This hold has run out and its nights were released. Please make a new booking.",
};

const WHY_NOT_MOVED: Record<Exclude<BookingStatus, "confirmed">, string> = {
  held: "This booking is only on hold. Please confirm it first, then you can change its dates.",
  waiting: "This booking is still on the waiting list. To change its dates, cancel it and book again.",
  cancelled: "This booking was cancelled, so its dates can no longer be changed. Please make a new one.",
  expired: "This hold has run out, so its dates can no longer be changed. Please make a new booking.",
};

/**
 * Hands a refusal back instead of throwing it, because an error would undo the whole transaction. Every
 * refusal comes before the first change of its request, so there is nothing to undo, and what time has
 * done meanwhile gets stored.
 */
function resultOrRefusal<T>(work: () => T): T | BookingError {
  try {
    return work();
  } catch (error) {
    if (error instanceof BookingError) return error;
    throw error;
  }
}

function conflict(message: string): BookingError {
  return new BookingError("conflict", message);
}

function toStay(row: BookingRow): Stay {
  return { checkIn: row.check_in, checkOut: row.check_out };
}

function toBooking(row: BookingRow): Booking {
  const stay = toStay(row);
  return {
    id: row.id,
    guestName: JSON.parse(row.guest_name),
    ...stay,
    totalPrice: totalPrice(stay),
    status: row.status,
    holdExpiresAt: row.hold_expires_at === null ? null : new Date(row.hold_expires_at).toISOString(),
    refundAmount: row.refund_amount,
  };
}

function prepareStatements(database: DatabaseSync) {
  const prepare = (sql: string): StatementSync => database.prepare(sql);
  return {
    allBookings: prepare("SELECT * FROM bookings ORDER BY seq"),
    bookingById: prepare("SELECT * FROM bookings WHERE id = ?"),
    insertBooking: prepare(`
      INSERT INTO bookings (id, guest_name, check_in, check_out, status, hold_expires_at)
      VALUES (?, ?, ?, ?, ?, ?)`),
    // Whatever the new status is, it is not "held", so the hold is over.
    setStatus: prepare("UPDATE bookings SET status = ?, refund_amount = ?, hold_expires_at = NULL WHERE seq = ?"),
    setStay: prepare("UPDATE bookings SET check_in = ?, check_out = ? WHERE seq = ?"),

    takenNights: prepare("SELECT night FROM nights WHERE night >= ? AND night < ? AND booking <> ? ORDER BY night"),
    takeNight: prepare("INSERT INTO nights (night, booking) VALUES (?, ?)"),
    freeNights: prepare("DELETE FROM nights WHERE booking = ?"),

    nextHoldExpiry: prepare("SELECT MIN(hold_expires_at) AS expiry FROM bookings WHERE status = 'held'"),
    freeNightsOfHoldsExpiringAt: prepare(`
      DELETE FROM nights
      WHERE booking IN (SELECT seq FROM bookings WHERE status = 'held' AND hold_expires_at = ?)`),
    expireHoldsExpiringAt: prepare(`
      UPDATE bookings SET status = 'expired', hold_expires_at = NULL
      WHERE status = 'held' AND hold_expires_at = ?`),

    nextWaitingThatFits: prepare(`
      SELECT * FROM bookings
      WHERE status = 'waiting' AND seq > ? AND check_in >= ?
        AND NOT EXISTS (SELECT 1 FROM nights WHERE night >= check_in AND night < check_out)
      ORDER BY seq LIMIT 1`),
  };
}
