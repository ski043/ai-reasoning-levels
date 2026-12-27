// The reservation ledger: every rule of SPEC.md that concerns bookings.
//
// Each request runs as ONE write transaction with a single "now". Expired holds are
// settled first, so nothing a request reads or writes can be out of date, and no
// two requests can ever interleave.

import { randomUUID } from 'node:crypto';
import { database, type Database } from './db';
import { dayOfInstant, formatDay, parseDate } from './dates';
import { ApiError, conflict, notFound } from './errors';
import { ROOM } from './room';
import type { Booking, BookingStatus, NightAvailability } from './types';
import { validateMove, validateNewBooking, validateRange } from './validate';

const DEFAULT_HOLD_SECONDS = 600;
/** Keeps an absurd HOLD_SECONDS from producing a date that cannot be written down. */
const LATEST_EXPIRY = Date.UTC(9999, 11, 31);

interface Row {
  id: string;
  guest_name: string;
  check_in: string;
  check_out: string;
  total_price: number;
  status: BookingStatus;
  hold_expires_at: number | null;
  refund_amount: number;
}

function holdDurationMs(): number {
  const seconds = Number(process.env.HOLD_SECONDS?.trim() || NaN);
  const usable = Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_HOLD_SECONDS;
  return Math.ceil(usable * 1000);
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

/** Refund for cancelling a confirmed booking `days` days before check-in. */
function refundFor(totalPrice: number, days: number): number {
  if (days >= 7) return totalPrice;
  if (days >= 2) return Math.floor(totalPrice / 2);
  return 0;
}

export class Ledger {
  /** Day number of today's UTC date. */
  private readonly today: number;

  constructor(
    private readonly db: Database,
    private readonly now: number,
  ) {
    this.today = dayOfInstant(now);
  }

  // ------------------------------------------------------------ operations

  list(): Booking[] {
    const rows = this.db.prepare('SELECT * FROM bookings ORDER BY seq').all() as Row[];
    return rows.map(toBooking);
  }

  get(id: string): Booking {
    return toBooking(this.row(id));
  }

  availability(query: URLSearchParams): NightAvailability[] {
    const { fromDay, toDay } = validateRange(query);
    const rows = this.db
      .prepare('SELECT night FROM nights WHERE night >= ? AND night < ?')
      .all(formatDay(fromDay), formatDay(toDay)) as { night: string }[];
    const taken = new Set(rows.map((r) => r.night));
    return Array.from({ length: toDay - fromDay }, (_, i) => {
      const date = formatDay(fromDay + i);
      return { date, available: !taken.has(date) };
    });
  }

  create(body: string): Booking {
    const request = validateNewBooking(body, this.today);
    const free = this.isFree(request.checkIn, request.checkOut);
    if (!free && !request.waitlist) {
      throw conflict('Some of those nights are already taken. Choose other dates, or join the waiting list.');
    }
    const status: BookingStatus = !free ? 'waiting' : request.hold ? 'held' : 'confirmed';
    const id = randomUUID();
    const expiresAt = status === 'held' ? Math.min(this.now + holdDurationMs(), LATEST_EXPIRY) : null;
    this.db
      .prepare(
        `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        request.guestName,
        request.checkIn,
        request.checkOut,
        request.nights * ROOM.pricePerNight,
        status,
        expiresAt,
      );
    if (status !== 'waiting') this.occupy(id, request.checkIn, request.checkOut);
    return this.get(id);
  }

  confirm(id: string): Booking {
    const { status } = this.row(id);
    switch (status) {
      case 'held':
        this.db.prepare("UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE id = ?").run(id);
        break;
      case 'confirmed':
        break;
      case 'waiting':
        throw conflict('This booking is still on the waiting list. It confirms itself as soon as the nights are free.');
      case 'cancelled':
        throw conflict('This booking was cancelled, so it cannot be confirmed.');
      case 'expired':
        throw conflict('The hold has run out. Please make a new booking.');
    }
    return this.get(id);
  }

  move(id: string, body: string): Booking {
    const current = this.row(id); // unknown id (404) before anything about the request (400)
    const stay = validateMove(body, this.today);
    if (current.status !== 'confirmed') {
      throw conflict('Only a confirmed booking can be moved to new dates.');
    }
    if (!this.isFree(stay.checkIn, stay.checkOut, id)) {
      throw conflict('Some of those nights are already taken, so your booking stays as it was.');
    }
    this.release(id);
    this.occupy(id, stay.checkIn, stay.checkOut);
    this.db
      .prepare('UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE id = ?')
      .run(stay.checkIn, stay.checkOut, stay.nights * ROOM.pricePerNight, id);
    this.serveWaitingList(this.today);
    return this.get(id);
  }

  cancel(id: string): Booking {
    const current = this.row(id);
    if (current.status === 'cancelled') return toBooking(current);
    if (current.status === 'expired') {
      throw conflict('That hold has already run out, so there is nothing left to cancel.');
    }
    const refund =
      current.status === 'confirmed'
        ? refundFor(current.total_price, parseDate(current.check_in)! - this.today)
        : 0;
    this.release(id);
    this.db
      .prepare("UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE id = ?")
      .run(refund, id);
    // A waiting booking holds no nights, so cancelling one frees nothing.
    if (current.status !== 'waiting') this.serveWaitingList(this.today);
    return this.get(id);
  }

  // ------------------------------------------------------------ rules

  /**
   * Expire every hold that has run out, in the order they ran out. Holds sharing an
   * instant expire together and the waiting list is then served as of that instant,
   * so the outcome is the same as if each had been handled exactly on time, even if
   * the app was not running.
   */
  settle(): void {
    const nextExpiry = this.db.prepare(
      "SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?",
    );
    for (;;) {
      const { at } = nextExpiry.get(this.now) as { at: number | null };
      if (at === null) return;
      this.db
        .prepare(
          `DELETE FROM nights WHERE booking_id IN
             (SELECT id FROM bookings WHERE status = 'held' AND hold_expires_at = ?)`,
        )
        .run(at);
      this.db
        .prepare(
          "UPDATE bookings SET status = 'expired', hold_expires_at = NULL WHERE status = 'held' AND hold_expires_at = ?",
        )
        .run(at);
      this.serveWaitingList(dayOfInstant(at));
    }
  }

  /** Oldest first: confirm each waiting booking that now fits and has not yet started. */
  private serveWaitingList(onDay: number): void {
    const waiting = this.db
      .prepare("SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq")
      .all(formatDay(onDay)) as Row[];
    for (const row of waiting) {
      if (!this.isFree(row.check_in, row.check_out)) continue;
      this.occupy(row.id, row.check_in, row.check_out);
      this.db.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?").run(row.id);
    }
  }

  // ------------------------------------------------------------ helpers

  private row(id: string): Row {
    const row = this.db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as Row | undefined;
    if (!row) throw notFound('We could not find that booking.');
    return row;
  }

  /** Whether no booking other than `exceptId` takes up any night of the stay. */
  private isFree(checkIn: string, checkOut: string, exceptId = ''): boolean {
    const clash = this.db
      .prepare('SELECT 1 FROM nights WHERE night >= ? AND night < ? AND booking_id <> ? LIMIT 1')
      .get(checkIn, checkOut, exceptId);
    return clash === undefined;
  }

  private occupy(id: string, checkIn: string, checkOut: string): void {
    // The primary key on `night` rejects a double booking even if a rule above were wrong.
    const insert = this.db.prepare('INSERT INTO nights (night, booking_id) VALUES (?, ?)');
    const end = parseDate(checkOut)!;
    for (let day = parseDate(checkIn)!; day < end; day++) insert.run(formatDay(day), id);
  }

  private release(id: string): void {
    this.db.prepare('DELETE FROM nights WHERE booking_id = ?').run(id);
  }
}

/**
 * Run `operation` inside one write transaction, after settling expired holds.
 * A refused request (ApiError) changes nothing of its own, but the settling is kept.
 * `operation` must be synchronous.
 */
export function withLedger<T>(operation: (ledger: Ledger) => T): T {
  const db = database();
  db.exec('BEGIN IMMEDIATE');
  let outcome: { ok: true; value: T } | { ok: false; refusal: ApiError };
  try {
    // Taken after the write lock is ours, so "now" never runs behind an earlier commit.
    const ledger = new Ledger(db, Date.now());
    ledger.settle();
    db.exec('SAVEPOINT request');
    try {
      outcome = { ok: true, value: operation(ledger) };
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      db.exec('ROLLBACK TO request');
      outcome = { ok: false, refusal: error };
    }
    db.exec('RELEASE request');
    db.exec('COMMIT');
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // SQLite already rolled the transaction back.
    }
    throw error;
  }
  if (!outcome.ok) throw outcome.refusal;
  return outcome.value;
}
