import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { daysBetween, nightsOf, parseDate, parseStay, utcDate } from "./dates";
import { transaction } from "./db";
import { ApiError } from "./http";
import { ROOM } from "./room";

export type Status = "held" | "confirmed" | "waiting" | "cancelled" | "expired";

export interface Booking {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: Status;
  holdExpiresAt: string | null;
  refundAmount: number;
}

interface Row {
  seq: number;
  id: string;
  guest_name: string;
  check_in: string;
  check_out: string;
  total_price: number;
  status: Status;
  hold_expires_at: number | null;
  refund_amount: number;
}

type Stay = { checkIn: string; checkOut: string };

const MAX_AVAILABILITY_NIGHTS = 3660;

const toBooking = (row: Row): Booking => ({
  id: row.id,
  guestName: row.guest_name,
  checkIn: row.check_in,
  checkOut: row.check_out,
  totalPrice: row.total_price,
  status: row.status,
  holdExpiresAt: row.hold_expires_at === null ? null : new Date(row.hold_expires_at).toISOString(),
  refundAmount: row.refund_amount,
});

const priceOf = (stay: Stay) => daysBetween(stay.checkIn, stay.checkOut) * ROOM.pricePerNight;

function holdMilliseconds(): number {
  const seconds = Number(process.env.HOLD_SECONDS || 600);
  return Math.round((Number.isFinite(seconds) && seconds > 0 ? seconds : 600) * 1000);
}

function isFree(db: DatabaseSync, stay: Stay, exceptSeq = -1): boolean {
  return !db
    .prepare("SELECT 1 FROM nights WHERE date >= ? AND date < ? AND booking_seq <> ? LIMIT 1")
    .get(stay.checkIn, stay.checkOut, exceptSeq);
}

function takeNights(db: DatabaseSync, seq: number, stay: Stay) {
  const insert = db.prepare("INSERT INTO nights (date, booking_seq) VALUES (?, ?)");
  for (const night of nightsOf(stay.checkIn, stay.checkOut)) insert.run(night, seq);
}

function freeNights(db: DatabaseSync, seq: number) {
  db.prepare("DELETE FROM nights WHERE booking_seq = ?").run(seq);
}

/** Runs whenever nights became free, inside the transaction that freed them. */
function serveWaitingList(db: DatabaseSync, today: string) {
  const waiting = db
    .prepare("SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq")
    .all(today) as unknown as Row[];
  for (const row of waiting) {
    const stay = { checkIn: row.check_in, checkOut: row.check_out };
    if (!isFree(db, stay)) continue;
    takeNights(db, row.seq, stay);
    db.prepare("UPDATE bookings SET status = 'confirmed' WHERE seq = ?").run(row.seq);
  }
}

/**
 * Replays every hold that ran out up to `now`, one expiry moment at a time, so
 * the result does not depend on when somebody happened to ask.
 */
function settleHolds(db: DatabaseSync, now: number) {
  const next = db.prepare(
    "SELECT min(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?",
  );
  for (;;) {
    const at = (next.get(now) as { at: number | null }).at;
    if (at === null) return;
    const expired = db
      .prepare("SELECT seq FROM bookings WHERE status = 'held' AND hold_expires_at = ?")
      .all(at) as { seq: number }[];
    for (const { seq } of expired) {
      freeNights(db, seq);
      db.prepare("UPDATE bookings SET status = 'expired', hold_expires_at = NULL WHERE seq = ?").run(seq);
    }
    serveWaitingList(db, utcDate(at));
  }
}

/** Every operation goes through here: one write lock, one clock reading, holds settled first. */
function operate<T>(run: (db: DatabaseSync, now: number, today: string) => T): T {
  let failure: ApiError | undefined;
  const result = transaction((db) => {
    const now = Date.now();
    settleHolds(db, now);
    try {
      return run(db, now, utcDate(now));
    } catch (error) {
      // Rejections are raised before anything is written. Settled holds must still be saved.
      if (!(error instanceof ApiError)) throw error;
      failure = error;
    }
  });
  if (failure) throw failure;
  return result as T;
}

function find(db: DatabaseSync, id: string): Row {
  const row = db.prepare("SELECT * FROM bookings WHERE id = ?").get(id) as unknown as Row | undefined;
  if (!row) throw new ApiError(404, "There is no booking with this id.");
  return row;
}

function parseGuestName(value: unknown): string {
  if (typeof value !== "string") throw new ApiError(400, "guestName is required and must be text.");
  const name = value.trim();
  const length = [...name].length;
  if (length < 1) throw new ApiError(400, "guestName must not be empty.");
  if (length > 100) throw new ApiError(400, "guestName can be at most 100 characters.");
  if (name.includes("\0") || !name.isWellFormed()) {
    throw new ApiError(400, "guestName contains characters that cannot be stored.");
  }
  return name;
}

function parseFlag(value: unknown, field: string): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new ApiError(400, `${field} must be true or false.`);
  return value;
}

export function listBookings(): Booking[] {
  return operate((db) =>
    (db.prepare("SELECT * FROM bookings ORDER BY seq").all() as unknown as Row[]).map(toBooking),
  );
}

export const getBooking = (id: string): Booking => operate((db) => toBooking(find(db, id)));

export function availability(fromValue: unknown, toValue: unknown) {
  const from = parseDate(fromValue, "from");
  const to = parseDate(toValue, "to");
  if (to < from) throw new ApiError(400, "to must not be before from.");
  if (daysBetween(from, to) > MAX_AVAILABILITY_NIGHTS) {
    throw new ApiError(400, `Please ask for at most ${MAX_AVAILABILITY_NIGHTS} nights at once.`);
  }
  return operate((db) => {
    const rows = db.prepare("SELECT date FROM nights WHERE date >= ? AND date < ?").all(from, to);
    const taken = new Set((rows as { date: string }[]).map((row) => row.date));
    return nightsOf(from, to).map((date) => ({ date, available: !taken.has(date) }));
  });
}

export function createBooking(body: Record<string, unknown>): Booking {
  return operate((db, now, today) => {
    const guestName = parseGuestName(body.guestName);
    const stay = parseStay(body.checkIn, body.checkOut, today);
    const hold = parseFlag(body.hold, "hold");
    const waitlist = parseFlag(body.waitlist, "waitlist");
    if (hold && waitlist) throw new ApiError(400, "Choose either hold or waitlist, not both.");

    const free = isFree(db, stay);
    if (!free && !waitlist) {
      throw new ApiError(409, "Another guest already has at least one of these nights.");
    }
    const status: Status = !free ? "waiting" : hold ? "held" : "confirmed";
    const id = randomUUID();
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        guestName,
        stay.checkIn,
        stay.checkOut,
        priceOf(stay),
        status,
        status === "held" ? now + holdMilliseconds() : null,
      );
    if (status !== "waiting") takeNights(db, Number(lastInsertRowid), stay);
    return toBooking(find(db, id));
  });
}

export function confirmBooking(id: string): Booking {
  return operate((db) => {
    const row = find(db, id);
    if (row.status === "confirmed") return toBooking(row);
    if (row.status !== "held") {
      const reason = {
        waiting: "This booking is still on the waiting list and cannot be confirmed yet.",
        cancelled: "This booking was cancelled and cannot be confirmed.",
        expired: "This hold has run out and cannot be confirmed any more.",
      }[row.status];
      throw new ApiError(409, reason);
    }
    db.prepare("UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE seq = ?").run(row.seq);
    return toBooking(find(db, id));
  });
}

export function moveBooking(id: string, body: Record<string, unknown>): Booking {
  return operate((db, _now, today) => {
    const row = find(db, id);
    const stay = parseStay(body.checkIn, body.checkOut, today);
    if (row.status !== "confirmed") {
      throw new ApiError(409, `Only confirmed bookings can be moved. This one is ${row.status}.`);
    }
    if (!isFree(db, stay, row.seq)) {
      throw new ApiError(409, "Another guest already has at least one of the new nights.");
    }
    freeNights(db, row.seq);
    takeNights(db, row.seq, stay);
    db.prepare("UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE seq = ?").run(
      stay.checkIn,
      stay.checkOut,
      priceOf(stay),
      row.seq,
    );
    serveWaitingList(db, today);
    return toBooking(find(db, id));
  });
}

function refundFor(row: Row, today: string): number {
  const days = daysBetween(today, row.check_in);
  if (days >= 7) return row.total_price;
  if (days >= 2) return Math.floor(row.total_price / 2);
  return 0;
}

export function cancelBooking(id: string): Booking {
  return operate((db, _now, today) => {
    const row = find(db, id);
    if (row.status === "cancelled") return toBooking(row);
    if (row.status === "expired") throw new ApiError(409, "This hold has already run out.");
    const refund = row.status === "confirmed" ? refundFor(row, today) : 0;
    db.prepare(
      "UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE seq = ?",
    ).run(refund, row.seq);
    if (row.status !== "waiting") {
      freeNights(db, row.seq);
      serveWaitingList(db, today);
    }
    return toBooking(find(db, id));
  });
}
