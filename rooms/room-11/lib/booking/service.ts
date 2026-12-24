import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { holdSeconds, MAX_AVAILABILITY_NIGHTS, MAX_NAME_LENGTH, MAX_STAY_NIGHTS, ROOM } from "./config";
import { dayOf, formatDay, parseDay } from "./dates";
import { transaction } from "./db";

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

export interface Result {
  status: number;
  body: unknown;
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

interface Context {
  db: DatabaseSync;
  now: number;
  today: number;
}

const ok = (body: unknown, status = 200): Result => ({ status, body });
const fail = (status: number, error: string): Result => ({ status, body: { error } });

const NOT_FOUND = () => fail(404, "We can't find a booking with that reference.");
const TAKEN = () => fail(409, "Sorry, at least one of those nights is already taken.");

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

// ---------------------------------------------------------------------------
// Time: hold expiry and the waiting list
// ---------------------------------------------------------------------------

function isFree(db: DatabaseSync, checkIn: string, checkOut: string, exceptSeq = -1): boolean {
  return (
    db
      .prepare(
        `SELECT 1 FROM bookings
          WHERE status IN ('held','confirmed') AND check_in < ? AND check_out > ? AND seq <> ?
          LIMIT 1`,
      )
      .get(checkOut, checkIn, exceptSeq) === undefined
  );
}

/** Confirms, oldest first, every waiting booking that fits as of the instant `at`. */
function serveWaitingList(db: DatabaseSync, at: number): void {
  const waiting = db
    .prepare(`SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq`)
    .all(formatDay(dayOf(at))) as unknown as Row[];
  const confirm = db.prepare(`UPDATE bookings SET status = 'confirmed' WHERE seq = ?`);
  for (const row of waiting) {
    if (isFree(db, row.check_in, row.check_out)) confirm.run(row.seq);
  }
}

/**
 * Brings the database up to the instant `now`: each distinct hold expiry is
 * replayed in order, serving the waiting list as of that exact moment.
 */
function settle(db: DatabaseSync, now: number): void {
  const next = db.prepare(
    `SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?`,
  );
  const expire = db.prepare(
    `UPDATE bookings SET status = 'expired', hold_expires_at = NULL WHERE status = 'held' AND hold_expires_at <= ?`,
  );
  for (;;) {
    const { at } = next.get(now) as { at: number | null };
    if (at === null) return;
    expire.run(at);
    serveWaitingList(db, at);
  }
}

/** Every operation sees a settled database and one consistent "now". */
function run(operation: (ctx: Context) => Result): Result {
  return transaction((db) => {
    const now = Date.now();
    settle(db, now);
    return operation({ db, now, today: dayOf(now) });
  });
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

type Stay = { checkIn: string; checkOut: string; nights: number };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStay(body: Record<string, unknown>, today: number): Stay | string {
  const start = parseDay(body.checkIn);
  if (start === null) return "Check-in must be a real date written as YYYY-MM-DD.";
  const end = parseDay(body.checkOut);
  if (end === null) return "Check-out must be a real date written as YYYY-MM-DD.";
  if (start < today) return "Check-in can't be in the past.";
  const nights = end - start;
  if (nights < 1) return "Check-out must be at least one night after check-in.";
  if (nights > MAX_STAY_NIGHTS) return `A stay can be at most ${MAX_STAY_NIGHTS} nights.`;
  return { checkIn: formatDay(start), checkOut: formatDay(end), nights };
}

const find = (db: DatabaseSync, id: string) =>
  db.prepare(`SELECT * FROM bookings WHERE id = ?`).get(id) as unknown as Row | undefined;

const view = (db: DatabaseSync, id: string) => toBooking(find(db, id)!);

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const newId = () => "NP-" + Array.from(randomBytes(10), (b) => ALPHABET[b % ALPHABET.length]).join("");

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

export function availability(from: string | null, to: string | null): Result {
  const start = parseDay(from);
  const end = parseDay(to);
  if (start === null || end === null) return fail(400, "Give 'from' and 'to' as real dates written as YYYY-MM-DD.");
  if (end < start) return fail(400, "'to' can't be earlier than 'from'.");
  if (end - start > MAX_AVAILABILITY_NIGHTS) return fail(400, "That range is too long. Ask for fewer nights at once.");

  return run(({ db }) => {
    const rows = db
      .prepare(
        `SELECT check_in, check_out FROM bookings
          WHERE status IN ('held','confirmed') AND check_in < ? AND check_out > ?`,
      )
      .all(formatDay(end), formatDay(start)) as unknown as Pick<Row, "check_in" | "check_out">[];
    const taken = new Set<number>();
    for (const row of rows) {
      const last = Math.min(parseDay(row.check_out)!, end);
      for (let day = Math.max(parseDay(row.check_in)!, start); day < last; day++) taken.add(day);
    }
    const nights = [];
    for (let day = start; day < end; day++) nights.push({ date: formatDay(day), available: !taken.has(day) });
    return ok({ nights });
  });
}

export function createBooking(body: unknown): Result {
  return run(({ db, now, today }) => {
    if (!isObject(body)) return fail(400, "Send the booking as a JSON object.");
    const name = typeof body.guestName === "string" ? body.guestName.trim() : "";
    const length = Array.from(name).length;
    if (length < 1 || length > MAX_NAME_LENGTH) {
      return fail(400, `Please give a guest name of 1 to ${MAX_NAME_LENGTH} characters.`);
    }
    const stay = parseStay(body, today);
    if (typeof stay === "string") return fail(400, stay);
    const { hold = false, waitlist = false } = body;
    if (typeof hold !== "boolean" || typeof waitlist !== "boolean") {
      return fail(400, "'hold' and 'waitlist' must be true or false.");
    }
    if (hold && waitlist) return fail(400, "A booking can't be both a hold and a waiting list place.");

    const free = isFree(db, stay.checkIn, stay.checkOut);
    if (!free && !waitlist) return TAKEN();
    const status: Status = !free ? "waiting" : hold ? "held" : "confirmed";

    const id = newId();
    db.prepare(
      `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
    ).run(
      id,
      name,
      stay.checkIn,
      stay.checkOut,
      stay.nights * ROOM.pricePerNight,
      status,
      status === "held" ? now + Math.round(holdSeconds() * 1000) : null,
    );
    return ok(view(db, id), 201);
  });
}

export function listBookings(): Result {
  return run(({ db }) => {
    const rows = db.prepare(`SELECT * FROM bookings ORDER BY seq`).all() as unknown as Row[];
    return ok({ bookings: rows.map(toBooking) });
  });
}

export function getBooking(id: string): Result {
  return run(({ db }) => {
    const row = find(db, id);
    return row ? ok(toBooking(row)) : NOT_FOUND();
  });
}

export function confirmBooking(id: string): Result {
  return run(({ db }) => {
    const row = find(db, id);
    if (!row) return NOT_FOUND();
    if (row.status === "confirmed") return ok(toBooking(row));
    if (row.status === "expired") return fail(409, "That hold has run out, so it can't be confirmed.");
    if (row.status === "waiting") return fail(409, "You're still on the waiting list. It confirms by itself when the nights free up.");
    if (row.status === "cancelled") return fail(409, "That booking was cancelled.");
    db.prepare(`UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE seq = ?`).run(row.seq);
    return ok(view(db, id));
  });
}

export function moveBooking(id: string, body: unknown): Result {
  return run(({ db, now, today }) => {
    const row = find(db, id);
    if (!row) return NOT_FOUND();
    if (!isObject(body)) return fail(400, "Send the new dates as a JSON object.");
    const stay = parseStay(body, today);
    if (typeof stay === "string") return fail(400, stay);
    if (row.status !== "confirmed") return fail(409, "Only a confirmed booking can be moved.");
    if (!isFree(db, stay.checkIn, stay.checkOut, row.seq)) return TAKEN();
    db.prepare(`UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE seq = ?`).run(
      stay.checkIn,
      stay.checkOut,
      stay.nights * ROOM.pricePerNight,
      row.seq,
    );
    serveWaitingList(db, now);
    return ok(view(db, id));
  });
}

export function refundFor(totalPrice: number, daysUntilCheckIn: number): number {
  if (daysUntilCheckIn >= 7) return totalPrice;
  if (daysUntilCheckIn >= 2) return Math.floor(totalPrice / 2);
  return 0;
}

export function cancelBooking(id: string): Result {
  return run(({ db, now, today }) => {
    const row = find(db, id);
    if (!row) return NOT_FOUND();
    if (row.status === "cancelled") return ok(toBooking(row));
    if (row.status === "expired") return fail(409, "That hold has already run out. There is nothing to cancel.");
    const refund = row.status === "confirmed" ? refundFor(row.total_price, parseDay(row.check_in)! - today) : 0;
    db.prepare(
      `UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE seq = ?`,
    ).run(refund, row.seq);
    if (row.status !== "waiting") serveWaitingList(db, now);
    return ok(view(db, id));
  });
}
