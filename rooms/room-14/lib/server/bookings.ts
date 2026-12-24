import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { dateFromDayNumber, dayNumber, nightsBetween, utcDate } from "./dates";
import { database } from "./db";
import { ApiError } from "./errors";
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
  status: Status;
  hold_expires_at: number | null;
  refund_amount: number;
}

const MAX_NIGHTS = 30;
/** Keeps `holdExpiresAt` a four-digit year whatever HOLD_SECONDS says. */
const MAX_HOLD_SECONDS = 1_000 * 365 * 86_400;
const MAX_NAME_LENGTH = 100;
/** A century of nights: far more than any calendar needs, still a small response. */
const MAX_AVAILABILITY_NIGHTS = 36_600;

function holdMs(): number {
  const raw = process.env.HOLD_SECONDS?.trim();
  const seconds = raw ? Number(raw) : NaN;
  const valid = Number.isFinite(seconds) && seconds >= 0 ? seconds : 600;
  return Math.round(Math.min(valid, MAX_HOLD_SECONDS) * 1000);
}

function toBooking(row: Row): Booking {
  return {
    id: row.id,
    guestName: row.guest_name,
    checkIn: row.check_in,
    checkOut: row.check_out,
    totalPrice: nightsBetween(row.check_in, row.check_out) * ROOM.pricePerNight,
    status: row.status,
    holdExpiresAt:
      row.hold_expires_at === null ? null : new Date(row.hold_expires_at).toISOString(),
    refundAmount: row.refund_amount,
  };
}

/* ------------------------------------------------------------------ queries */

function isFree(db: DatabaseSync, checkIn: string, checkOut: string, ignoreSeq = -1): boolean {
  return !db
    .prepare(
      `SELECT 1 FROM bookings WHERE status IN ('held','confirmed')
         AND check_in < ? AND check_out > ? AND seq <> ? LIMIT 1`,
    )
    .get(checkOut, checkIn, ignoreSeq);
}

function findRow(db: DatabaseSync, id: string): Row {
  const row = db.prepare("SELECT * FROM bookings WHERE id = ?").get(id) as unknown as
    | Row
    | undefined;
  if (!row) throw new ApiError(404, "We could not find a booking with that reference.");
  return row;
}

/** Serve the waiting list, oldest first, as things stood on the date `today`. */
function serveWaitingList(db: DatabaseSync, today: string): void {
  const waiting = db
    .prepare("SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq")
    .all(today) as unknown as Row[];
  const confirm = db.prepare("UPDATE bookings SET status = 'confirmed' WHERE seq = ?");
  for (const row of waiting) {
    if (isFree(db, row.check_in, row.check_out)) confirm.run(row.seq);
  }
}

/**
 * Expire every hold that has run out, one instant at a time and in order, so the
 * result is the same as if each had been handled exactly when it lapsed, even
 * if the app was switched off at that moment.
 */
function expireHolds(db: DatabaseSync, now: number): void {
  const next = db.prepare(
    "SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?",
  );
  const expire = db.prepare(
    `UPDATE bookings SET status = 'expired', hold_expires_at = NULL
       WHERE status = 'held' AND hold_expires_at = ?`,
  );
  for (;;) {
    const { at } = next.get(now) as unknown as { at: number | null };
    if (at === null) return;
    expire.run(at);
    serveWaitingList(db, utcDate(at));
  }
}

/**
 * Every read and write runs through here. The work is synchronous inside one
 * IMMEDIATE transaction, so concurrent guests are served strictly one at a
 * time. Lapsed holds are settled first and stay settled even if `work` fails.
 */
function transact<T>(work: (db: DatabaseSync, now: number) => T): T {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now();
    expireHolds(db, now);
    db.exec("SAVEPOINT work");
    let result: T;
    try {
      result = work(db, now);
    } catch (error) {
      db.exec("ROLLBACK TO work");
      db.exec("COMMIT");
      throw error;
    }
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Already committed above: nothing left to undo.
    }
    throw error;
  }
}

/* --------------------------------------------------------------- validation */

interface Stay {
  checkIn: string;
  checkOut: string;
}

function parseStay(input: Record<string, unknown>, now: number): Stay {
  const { checkIn, checkOut } = input;
  const from = dayNumber(checkIn);
  const to = dayNumber(checkOut);
  if (from === null) throw new ApiError(400, "Check-in must be a real date written as YYYY-MM-DD.");
  if (to === null) throw new ApiError(400, "Check-out must be a real date written as YYYY-MM-DD.");
  if ((checkIn as string) < utcDate(now)) {
    throw new ApiError(400, "Check-in cannot be in the past.");
  }
  if (to <= from) throw new ApiError(400, "Check-out must be after check-in.");
  if (to - from > MAX_NIGHTS) {
    throw new ApiError(400, `A stay can be at most ${MAX_NIGHTS} nights.`);
  }
  return { checkIn: checkIn as string, checkOut: checkOut as string };
}

function parseName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) throw new ApiError(400, "Please tell us the guest's name.");
  if ([...name].length > MAX_NAME_LENGTH) {
    throw new ApiError(400, `The guest's name can be at most ${MAX_NAME_LENGTH} characters.`);
  }
  return name;
}

function parseFlag(input: Record<string, unknown>, key: "hold" | "waitlist"): boolean {
  const value = input[key];
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new ApiError(400, `"${key}" must be true or false.`);
  return value;
}

/** A short reference a guest can write down. 32 symbols, no 0/O or 1/I. */
function newId(): string {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const code = Array.from(randomBytes(10), (byte) => alphabet[byte % 32]).join("");
  return `R14-${code.slice(0, 5)}-${code.slice(5)}`;
}

/* --------------------------------------------------------------- operations */

export function availability(from: string | null, to: string | null) {
  const start = dayNumber(from);
  const end = dayNumber(to);
  if (start === null || end === null) {
    throw new ApiError(400, "Give both 'from' and 'to' as real dates written as YYYY-MM-DD.");
  }
  if (end < start) throw new ApiError(400, "'to' cannot be before 'from'.");
  if (end - start > MAX_AVAILABILITY_NIGHTS) {
    throw new ApiError(400, "That date range is too long. Please ask for fewer nights.");
  }
  const taken = transact(
    (db) =>
      db
        .prepare(
          `SELECT check_in, check_out FROM bookings WHERE status IN ('held','confirmed')
             AND check_in < ? AND check_out > ?`,
        )
        .all(to, from) as unknown as Pick<Row, "check_in" | "check_out">[],
  );
  const busy = new Set<number>();
  for (const row of taken) {
    const last = Math.min(dayNumber(row.check_out)!, end);
    for (let day = Math.max(dayNumber(row.check_in)!, start); day < last; day++) busy.add(day);
  }
  return Array.from({ length: end - start }, (_, i) => ({
    date: dateFromDayNumber(start + i),
    available: !busy.has(start + i),
  }));
}

export function listBookings(): Booking[] {
  return transact((db) =>
    (db.prepare("SELECT * FROM bookings ORDER BY seq").all() as unknown as Row[]).map(toBooking),
  );
}

export function getBooking(id: string): Booking {
  return transact((db) => toBooking(findRow(db, id)));
}

export function createBooking(input: Record<string, unknown>): Booking {
  return transact((db, now) => {
    const name = parseName(input.guestName);
    const { checkIn, checkOut } = parseStay(input, now);
    const hold = parseFlag(input, "hold");
    const waitlist = parseFlag(input, "waitlist");
    if (hold && waitlist) {
      throw new ApiError(400, "A stay cannot be both held and put on the waiting list.");
    }

    const free = isFree(db, checkIn, checkOut);
    if (!free && !waitlist) {
      throw new ApiError(
        409,
        "Some of those nights are already taken. Choose other dates or join the waiting list.",
      );
    }
    const status: Status = !free ? "waiting" : hold ? "held" : "confirmed";
    const id = newId();
    db.prepare(
      `INSERT INTO bookings (id, guest_name, check_in, check_out, status, hold_expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, name, checkIn, checkOut, status, status === "held" ? now + holdMs() : null);
    expireHolds(db, now); // only matters when HOLD_SECONDS is 0
    return toBooking(findRow(db, id));
  });
}

export function confirmBooking(id: string): Booking {
  return transact((db) => {
    const row = findRow(db, id);
    if (row.status === "confirmed") return toBooking(row);
    if (row.status !== "held") {
      const why = {
        waiting: "This stay is still on the waiting list, so it cannot be confirmed yet.",
        cancelled: "This booking was cancelled, so it cannot be confirmed.",
        expired: "The hold on these nights ran out. Please book them again.",
      }[row.status];
      throw new ApiError(409, why);
    }
    db.prepare(
      "UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE seq = ?",
    ).run(row.seq);
    return toBooking(findRow(db, id));
  });
}

export function moveBooking(id: string, input: () => Record<string, unknown>): Booking {
  return transact((db, now) => {
    const row = findRow(db, id); // an unknown booking is 404, whatever the body says
    const { checkIn, checkOut } = parseStay(input(), now);
    if (row.status !== "confirmed") {
      throw new ApiError(409, "Only a confirmed booking can be moved to other dates.");
    }
    if (!isFree(db, checkIn, checkOut, row.seq)) {
      throw new ApiError(409, "Some of the new nights are taken. Your booking has not changed.");
    }
    db.prepare("UPDATE bookings SET check_in = ?, check_out = ? WHERE seq = ?").run(
      checkIn,
      checkOut,
      row.seq,
    );
    serveWaitingList(db, utcDate(now));
    return toBooking(findRow(db, id));
  });
}

/** All of it from 7 days out, half (rounded down) from 2 days out, else nothing. */
function refundFor(row: Row, now: number): number {
  const days = dayNumber(row.check_in)! - dayNumber(utcDate(now))!;
  const total = nightsBetween(row.check_in, row.check_out) * ROOM.pricePerNight;
  if (days >= 7) return total;
  if (days >= 2) return Math.floor(total / 2);
  return 0;
}

export function cancelBooking(id: string): Booking {
  return transact((db, now) => {
    const row = findRow(db, id);
    if (row.status === "cancelled") return toBooking(row);
    if (row.status === "expired") {
      throw new ApiError(409, "That hold already ran out, so there is nothing to cancel.");
    }
    const refund = row.status === "confirmed" ? refundFor(row, now) : 0;
    db.prepare(
      `UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ?
         WHERE seq = ?`,
    ).run(refund, row.seq);
    if (row.status !== "waiting") serveWaitingList(db, utcDate(now));
    return toBooking(findRow(db, id));
  });
}
