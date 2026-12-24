import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  holdMilliseconds,
  MAX_AVAILABILITY_NIGHTS,
  MAX_NAME_LENGTH,
  MAX_STAY_NIGHTS,
  ROOM,
} from "./config";
import { database } from "./db";
import { dayOf, formatDate, parseDate } from "./dates";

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

export type Outcome<T> =
  | { ok: true; status: 200 | 201; body: T }
  | { ok: false; status: 400 | 404 | 409; error: string };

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

interface Stay {
  checkIn: number;
  checkOut: number;
}

const fail = (status: 400 | 404 | 409, error: string) => ({ ok: false, status, error }) as const;
const done = <T>(body: T, status: 200 | 201 = 200) => ({ ok: true, status, body }) as const;
const NOT_FOUND = fail(404, "We have no booking with that reference.");

// ---------------------------------------------------------------------------
// Transactions, hold expiry and the waiting list
// ---------------------------------------------------------------------------

/**
 * Every operation runs in one write transaction that first brings the books up
 * to date. `work` reports refusals by returning them (not throwing), so hold
 * expiries applied on the way are kept even when the request itself is refused.
 */
function transaction<T>(work: (db: DatabaseSync, now: number) => T): T {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now();
    expireHolds(db, now);
    const result = work(db, now);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/**
 * Expires every hold that has run out by `now`, one expiry instant at a time, in
 * order. After each instant the waiting list is served as of that instant, so
 * the result is the same as if the app had been awake to see it happen.
 */
function expireHolds(db: DatabaseSync, now: number): void {
  const nextExpiry = db.prepare(
    "SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?",
  );
  for (;;) {
    const { at } = nextExpiry.get(now) as { at: number | null };
    if (at === null) return;
    db.prepare(
      "DELETE FROM nights WHERE booking_seq IN " +
        "(SELECT seq FROM bookings WHERE status = 'held' AND hold_expires_at <= ?)",
    ).run(at);
    db.prepare(
      "UPDATE bookings SET status = 'expired' WHERE status = 'held' AND hold_expires_at <= ?",
    ).run(at);
    serveWaitingList(db, dayOf(at));
  }
}

/** Confirms, oldest first, every waiting booking that now fits. */
function serveWaitingList(db: DatabaseSync, today: number): void {
  const waiting = db
    .prepare("SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq")
    .all(formatDate(today)) as unknown as Row[];
  for (const row of waiting) {
    if (!isFree(db, row.check_in, row.check_out)) continue;
    db.prepare("UPDATE bookings SET status = 'confirmed' WHERE seq = ?").run(row.seq);
    occupy(db, row.seq, parseDate(row.check_in)!, parseDate(row.check_out)!);
  }
}

function isFree(db: DatabaseSync, checkIn: string, checkOut: string, ignoreSeq = -1): boolean {
  return !db
    .prepare("SELECT 1 FROM nights WHERE date >= ? AND date < ? AND booking_seq != ? LIMIT 1")
    .get(checkIn, checkOut, ignoreSeq);
}

function occupy(db: DatabaseSync, seq: number, checkIn: number, checkOut: number): void {
  const insert = db.prepare("INSERT INTO nights (date, booking_seq) VALUES (?, ?)");
  for (let day = checkIn; day < checkOut; day++) insert.run(formatDate(day), seq);
}

function release(db: DatabaseSync, seq: number): void {
  db.prepare("DELETE FROM nights WHERE booking_seq = ?").run(seq);
}

function findRow(db: DatabaseSync, id: string): Row | undefined {
  return db.prepare("SELECT * FROM bookings WHERE id = ?").get(id) as Row | undefined;
}

function toBooking(row: Row): Booking {
  return {
    id: row.id,
    guestName: row.guest_name,
    checkIn: row.check_in,
    checkOut: row.check_out,
    totalPrice: row.total_price,
    status: row.status,
    holdExpiresAt:
      row.status === "held" && row.hold_expires_at !== null
        ? new Date(row.hold_expires_at).toISOString()
        : null,
    refundAmount: row.refund_amount,
  };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Returns the stay, or a sentence saying what is wrong with it. */
function readStay(body: Record<string, unknown>, today: number): Stay | string {
  const checkIn = parseDate(body.checkIn);
  if (checkIn === null) return "checkIn must be a real date written as YYYY-MM-DD.";
  const checkOut = parseDate(body.checkOut);
  if (checkOut === null) return "checkOut must be a real date written as YYYY-MM-DD.";
  if (checkIn < today) return "checkIn cannot be in the past. Today is " + formatDate(today) + " (UTC).";
  if (checkOut <= checkIn) return "checkOut must be after checkIn.";
  if (checkOut - checkIn > MAX_STAY_NIGHTS) return `A stay can be at most ${MAX_STAY_NIGHTS} nights.`;
  return { checkIn, checkOut };
}

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

export function availability(from: unknown, to: unknown) {
  const first = parseDate(from);
  const end = parseDate(to);
  if (first === null || end === null) {
    return fail(400, "Both from and to are required, as real dates written as YYYY-MM-DD.");
  }
  if (end < first) return fail(400, "to must not be before from.");
  if (end - first > MAX_AVAILABILITY_NIGHTS) return fail(400, "That range is too long.");

  return transaction((db) => {
    const taken = new Set(
      db
        .prepare("SELECT date FROM nights WHERE date >= ? AND date < ?")
        .all(formatDate(first), formatDate(end))
        .map((row) => (row as { date: string }).date),
    );
    const nights: { date: string; available: boolean }[] = [];
    for (let day = first; day < end; day++) {
      const date = formatDate(day);
      nights.push({ date, available: !taken.has(date) });
    }
    return done({ nights });
  });
}

export function listBookings() {
  return transaction((db) => {
    const rows = db.prepare("SELECT * FROM bookings ORDER BY seq").all() as unknown as Row[];
    return done({ bookings: rows.map(toBooking) });
  });
}

export function getBooking(id: string): Outcome<Booking> {
  return transaction((db) => {
    const row = findRow(db, id);
    return row ? done(toBooking(row)) : NOT_FOUND;
  });
}

export function createBooking(body: unknown): Outcome<Booking> {
  return transaction((db, now): Outcome<Booking> => {
    if (!isObject(body)) return fail(400, "Send a JSON object with guestName, checkIn and checkOut.");

    const guestName = typeof body.guestName === "string" ? body.guestName.trim() : "";
    const length = [...guestName].length;
    if (length < 1 || length > MAX_NAME_LENGTH) {
      return fail(400, `guestName must be 1 to ${MAX_NAME_LENGTH} characters.`);
    }
    for (const flag of ["hold", "waitlist"] as const) {
      if (body[flag] !== undefined && typeof body[flag] !== "boolean") {
        return fail(400, `${flag} must be true or false.`);
      }
    }
    const hold = body.hold === true;
    const waitlist = body.waitlist === true;
    if (hold && waitlist) return fail(400, "A booking cannot both hold nights and join the waiting list.");

    const stay = readStay(body, dayOf(now));
    if (typeof stay === "string") return fail(400, stay);

    const checkIn = formatDate(stay.checkIn);
    const checkOut = formatDate(stay.checkOut);
    let status: Status = hold ? "held" : "confirmed";
    if (!isFree(db, checkIn, checkOut)) {
      if (!waitlist) return fail(409, "Some of those nights are already taken.");
      status = "waiting";
    }

    const id = randomUUID();
    const { lastInsertRowid } = db
      .prepare(
        "INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at, created_at) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        id,
        guestName,
        checkIn,
        checkOut,
        (stay.checkOut - stay.checkIn) * ROOM.pricePerNight,
        status,
        status === "held" ? now + holdMilliseconds() : null,
        now,
      );
    if (status !== "waiting") occupy(db, Number(lastInsertRowid), stay.checkIn, stay.checkOut);

    return done(toBooking(findRow(db, id)!), 201);
  });
}

export function confirmBooking(id: string): Outcome<Booking> {
  return transaction((db): Outcome<Booking> => {
    const row = findRow(db, id);
    if (!row) return NOT_FOUND;
    if (row.status === "confirmed") return done(toBooking(row));
    if (row.status === "expired") return fail(409, "That hold has run out, so it cannot be confirmed.");
    if (row.status !== "held") return fail(409, `A ${row.status} booking cannot be confirmed.`);
    db.prepare("UPDATE bookings SET status = 'confirmed' WHERE seq = ?").run(row.seq);
    return done(toBooking(findRow(db, id)!));
  });
}

export function moveBooking(id: string, body: unknown): Outcome<Booking> {
  return transaction((db, now): Outcome<Booking> => {
    const row = findRow(db, id);
    if (!row) return NOT_FOUND;
    if (!isObject(body)) return fail(400, "Send a JSON object with checkIn and checkOut.");
    const stay = readStay(body, dayOf(now));
    if (typeof stay === "string") return fail(400, stay);
    if (row.status !== "confirmed") {
      return fail(409, `Only a confirmed booking can be moved. This one is ${row.status}.`);
    }

    const checkIn = formatDate(stay.checkIn);
    const checkOut = formatDate(stay.checkOut);
    if (!isFree(db, checkIn, checkOut, row.seq)) {
      return fail(409, "Some of those nights are already taken. Your booking is unchanged.");
    }

    release(db, row.seq);
    occupy(db, row.seq, stay.checkIn, stay.checkOut);
    db.prepare("UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE seq = ?").run(
      checkIn,
      checkOut,
      (stay.checkOut - stay.checkIn) * ROOM.pricePerNight,
      row.seq,
    );
    serveWaitingList(db, dayOf(now));
    return done(toBooking(findRow(db, id)!));
  });
}

/** The share of a confirmed booking's price that goes back to the guest. */
export function refundFor(totalPrice: number, daysUntilCheckIn: number): number {
  if (daysUntilCheckIn >= 7) return totalPrice;
  if (daysUntilCheckIn >= 2) return Math.floor(totalPrice / 2);
  return 0;
}

export function cancelBooking(id: string): Outcome<Booking> {
  return transaction((db, now): Outcome<Booking> => {
    const row = findRow(db, id);
    if (!row) return NOT_FOUND;
    if (row.status === "cancelled") return done(toBooking(row));
    if (row.status === "expired") return fail(409, "That hold already ran out; there is nothing to cancel.");

    const refund =
      row.status === "confirmed"
        ? refundFor(row.total_price, parseDate(row.check_in)! - dayOf(now))
        : 0;
    db.prepare("UPDATE bookings SET status = 'cancelled', refund_amount = ? WHERE seq = ?").run(
      refund,
      row.seq,
    );
    if (row.status !== "waiting") {
      release(db, row.seq);
      serveWaitingList(db, dayOf(now));
    }
    return done(toBooking(findRow(db, id)!));
  });
}
