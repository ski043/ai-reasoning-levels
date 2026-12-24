import "server-only";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { DAY_MS, fromDayNumber, toDayNumber, todayAt } from "./dates";
import { getDb } from "./db";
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

export class ApiError extends Error {
  constructor(public status: 400 | 404 | 409, message: string) {
    super(message);
  }
}

const MAX_NIGHTS = 30;
const MAX_RANGE_NIGHTS = 3660;

function toBooking(r: Row): Booking {
  return {
    id: r.id,
    guestName: r.guest_name,
    checkIn: r.check_in,
    checkOut: r.check_out,
    totalPrice: r.total_price,
    status: r.status,
    holdExpiresAt:
      r.status === "held" && r.hold_expires_at !== null ? new Date(r.hold_expires_at).toISOString() : null,
    refundAmount: r.refund_amount,
  };
}

function holdSeconds(): number {
  const n = Number(process.env.HOLD_SECONDS);
  return Number.isFinite(n) && n > 0 ? n : 600;
}

// ---------------------------------------------------------------- core rules

/** True if a held or confirmed booking (other than `ignoreSeq`) takes up any night of the stay. */
function isTaken(db: DatabaseSync, checkIn: string, checkOut: string, ignoreSeq = -1): boolean {
  return (
    db
      .prepare(
        `SELECT 1 FROM bookings
         WHERE status IN ('held','confirmed') AND check_in < ? AND check_out > ? AND seq <> ?
         LIMIT 1`,
      )
      .get(checkOut, checkIn, ignoreSeq) !== undefined
  );
}

/** Serve the waiting list, oldest first, as of the moment `atMs` at which nights became free. */
function promoteWaiting(db: DatabaseSync, atMs: number): void {
  const waiting = db
    .prepare(`SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq`)
    .all(todayAt(atMs)) as unknown as Row[];
  const confirm = db.prepare(`UPDATE bookings SET status = 'confirmed' WHERE seq = ?`);
  for (const w of waiting) {
    if (!isTaken(db, w.check_in, w.check_out)) confirm.run(w.seq);
  }
}

/**
 * Bring the database up to `now`: handle every hold that has run out, one expiry
 * instant at a time and in order, exactly as if it had been handled on the dot.
 */
function settle(db: DatabaseSync, now: number): void {
  const nextExpiry = db.prepare(
    `SELECT MIN(hold_expires_at) AS t FROM bookings WHERE status = 'held' AND hold_expires_at <= ?`,
  );
  const expire = db.prepare(
    `UPDATE bookings SET status = 'expired', hold_expires_at = NULL WHERE status = 'held' AND hold_expires_at = ?`,
  );
  for (;;) {
    const { t } = nextExpiry.get(now) as { t: number | null };
    if (t === null) return;
    expire.run(t);
    promoteWaiting(db, t);
  }
}

/**
 * Every read and write goes through here: one exclusive transaction that first
 * settles expired holds. SQLite calls are synchronous, so nothing interleaves.
 * ApiErrors must be thrown before the operation writes anything.
 */
function transaction<T>(operation: (db: DatabaseSync, now: number) => T): T {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  let rejected: ApiError | null = null;
  let result: T | undefined;
  try {
    const now = Date.now();
    settle(db, now);
    try {
      result = operation(db, now);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      rejected = err;
    }
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // SQLite has already rolled the transaction back
    }
    throw err;
  }
  if (rejected) throw rejected;
  return result as T;
}

// ---------------------------------------------------------------- validation

function asObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ApiError(400, "The request body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}

function parseDate(value: unknown, field: string): number {
  if (value === undefined || value === null || value === "") {
    throw new ApiError(400, `Please give a ${field} date.`);
  }
  const day = typeof value === "string" ? toDayNumber(value) : null;
  if (day === null) throw new ApiError(400, `${field} must be a real date written as YYYY-MM-DD.`);
  return day;
}

function parseStay(body: Record<string, unknown>, now: number) {
  const from = parseDate(body.checkIn, "checkIn");
  const to = parseDate(body.checkOut, "checkOut");
  if (from < toDayNumber(todayAt(now))!) throw new ApiError(400, "Check-in cannot be in the past.");
  const nights = to - from;
  if (nights < 1) throw new ApiError(400, "Check-out must be after check-in.");
  if (nights > MAX_NIGHTS) throw new ApiError(400, `A stay can be at most ${MAX_NIGHTS} nights.`);
  return {
    checkIn: fromDayNumber(from),
    checkOut: fromDayNumber(to),
    totalPrice: nights * ROOM.pricePerNight,
  };
}

function parseFlag(value: unknown, field: string): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new ApiError(400, `${field} must be true or false.`);
  return value;
}

function findRow(db: DatabaseSync, id: string): Row {
  const row = db.prepare(`SELECT * FROM bookings WHERE id = ?`).get(id) as unknown as Row | undefined;
  if (!row) throw new ApiError(404, "We could not find a booking with that reference.");
  return row;
}

const reload = (db: DatabaseSync, id: string) => toBooking(findRow(db, id));

// ---------------------------------------------------------------- operations

export function availability(from: string | null, to: string | null) {
  const start = parseDate(from, "from");
  const end = parseDate(to, "to");
  if (end < start) throw new ApiError(400, "'to' must not be before 'from'.");
  if (end - start > MAX_RANGE_NIGHTS) {
    throw new ApiError(400, `Please ask for at most ${MAX_RANGE_NIGHTS} nights at a time.`);
  }
  return transaction((db) => {
    const taken = db
      .prepare(
        `SELECT check_in, check_out FROM bookings
         WHERE status IN ('held','confirmed') AND check_in < ? AND check_out > ?`,
      )
      .all(fromDayNumber(end), fromDayNumber(start)) as unknown as Pick<Row, "check_in" | "check_out">[];
    const busy = new Set<number>();
    for (const b of taken) {
      const last = Math.min(toDayNumber(b.check_out)!, end);
      for (let d = Math.max(toDayNumber(b.check_in)!, start); d < last; d++) busy.add(d);
    }
    const nights = [];
    for (let d = start; d < end; d++) nights.push({ date: fromDayNumber(d), available: !busy.has(d) });
    return { nights };
  });
}

export function listBookings() {
  return transaction((db) => ({
    bookings: (db.prepare(`SELECT * FROM bookings ORDER BY seq`).all() as unknown as Row[]).map(toBooking),
  }));
}

export function getBooking(id: string) {
  return transaction((db) => reload(db, id));
}

export function createBooking(body: unknown) {
  return transaction((db, now) => {
    const input = asObject(body);
    const guestName = typeof input.guestName === "string" ? input.guestName.trim() : "";
    const length = [...guestName].length;
    if (length < 1 || length > 100) {
      throw new ApiError(400, "Please give a guest name of 1 to 100 characters.");
    }
    const stay = parseStay(input, now);
    const hold = parseFlag(input.hold, "hold");
    const waitlist = parseFlag(input.waitlist, "waitlist");
    if (hold && waitlist) throw new ApiError(400, "A booking cannot be both a hold and a waiting list request.");

    let status: Status = hold ? "held" : "confirmed";
    if (isTaken(db, stay.checkIn, stay.checkOut)) {
      if (!waitlist) throw new ApiError(409, "Sorry, at least one of those nights is already taken.");
      status = "waiting";
    }
    const id = randomUUID();
    const expires = status === "held" ? Math.min(now + Math.round(holdSeconds() * 1000), now + 3650 * DAY_MS) : null;
    db.prepare(
      `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, guestName, stay.checkIn, stay.checkOut, stay.totalPrice, status, expires);
    return reload(db, id);
  });
}

export function confirmBooking(id: string) {
  return transaction((db) => {
    const row = findRow(db, id);
    if (row.status === "confirmed") return toBooking(row);
    if (row.status !== "held") {
      const why = {
        waiting: "This booking is still on the waiting list.",
        cancelled: "This booking was cancelled.",
        expired: "This hold has run out. Please book again.",
      }[row.status];
      throw new ApiError(409, why);
    }
    db.prepare(`UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE seq = ?`).run(row.seq);
    return reload(db, id);
  });
}

export function moveBooking(id: string, body: unknown) {
  return transaction((db, now) => {
    const row = findRow(db, id);
    const stay = parseStay(asObject(body), now);
    if (row.status !== "confirmed") throw new ApiError(409, "Only a confirmed booking can be moved.");
    if (isTaken(db, stay.checkIn, stay.checkOut, row.seq)) {
      throw new ApiError(409, "Those new nights are not all free. Your booking is unchanged.");
    }
    db.prepare(`UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE seq = ?`).run(
      stay.checkIn,
      stay.checkOut,
      stay.totalPrice,
      row.seq,
    );
    promoteWaiting(db, now);
    return reload(db, id);
  });
}

export function cancelBooking(id: string) {
  return transaction((db, now) => {
    const row = findRow(db, id);
    if (row.status === "cancelled") return toBooking(row);
    if (row.status === "expired") throw new ApiError(409, "This hold has already run out, so there is nothing to cancel.");

    let refund = 0;
    if (row.status === "confirmed") {
      const daysAhead = toDayNumber(row.check_in)! - toDayNumber(todayAt(now))!;
      if (daysAhead >= 7) refund = row.total_price;
      else if (daysAhead >= 2) refund = Math.floor(row.total_price / 2);
    }
    db.prepare(
      `UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE seq = ?`,
    ).run(refund, row.seq);
    if (row.status !== "waiting") promoteWaiting(db, now);
    return reload(db, id);
  });
}
