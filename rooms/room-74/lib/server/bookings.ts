/**
 * Every booking rule lives here.
 *
 * Each request runs inside one `BEGIN IMMEDIATE` SQLite transaction: first all
 * holds that have run out are settled (in the order they ran out, serving the
 * waiting list after each), then the request is applied to that settled state.
 * Nothing inside a transaction is asynchronous, so requests cannot interleave.
 */
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { MAX_AVAILABILITY_DAYS, MAX_NAME_LENGTH, MAX_NIGHTS, ROOM, holdSeconds } from "./config";
import { dateString, dayNumber, utcDate } from "./dates";
import { getDb } from "./db";
import { conflict, invalid, notFound } from "./errors";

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

const toBooking = (row: Row): Booking => ({
  id: row.id,
  guestName: row.guest_name,
  checkIn: row.check_in,
  checkOut: row.check_out,
  totalPrice: row.total_price,
  status: row.status,
  holdExpiresAt:
    row.status === "held" && row.hold_expires_at !== null ? new Date(row.hold_expires_at).toISOString() : null,
  refundAmount: row.refund_amount,
});

/* ------------------------------------------------------------------ core */

/** Are all nights of [checkIn, checkOut) free of held and confirmed bookings? */
function isFree(db: DatabaseSync, checkIn: string, checkOut: string, ignoreSeq = -1): boolean {
  return (
    db
      .prepare(
        `SELECT 1 FROM bookings
          WHERE status IN ('held','confirmed') AND check_in < ? AND check_out > ? AND seq <> ?
          LIMIT 1`,
      )
      .get(checkOut, checkIn, ignoreSeq) === undefined
  );
}

/** Oldest first, confirm every waiting booking that now fits, as of instant `at`. */
function serveWaitingList(db: DatabaseSync, at: number) {
  const waiting = db
    .prepare(`SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq`)
    .all(utcDate(at)) as unknown as Row[];
  const confirm = db.prepare(`UPDATE bookings SET status = 'confirmed' WHERE seq = ?`);
  for (const row of waiting) {
    if (isFree(db, row.check_in, row.check_out)) confirm.run(row.seq);
  }
}

/**
 * Expire every hold that has run out by `now`, one expiry instant at a time, so
 * the result is the same as if each had been handled exactly when it happened,
 * even if the app was not running then.
 */
function settle(db: DatabaseSync, now: number) {
  const nextExpiry = db.prepare(
    `SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?`,
  );
  const expire = db.prepare(
    `UPDATE bookings SET status = 'expired', hold_expires_at = NULL
      WHERE status = 'held' AND hold_expires_at = ?`,
  );
  for (;;) {
    const at = (nextExpiry.get(now) as { at: number | null }).at;
    if (at === null) return;
    expire.run(at);
    serveWaitingList(db, at);
  }
}

function transaction<T>(work: (db: DatabaseSync, now: number) => T): T {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now();
    settle(db, now);
    // A rejected request must not undo the settling above.
    db.exec("SAVEPOINT request");
    let result: T;
    try {
      result = work(db, now);
    } catch (error) {
      db.exec("ROLLBACK TO request");
      db.exec("RELEASE request");
      db.exec("COMMIT");
      throw error;
    }
    db.exec("RELEASE request");
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

function findRow(db: DatabaseSync, id: string): Row {
  const row = db.prepare(`SELECT * FROM bookings WHERE id = ?`).get(id) as unknown as Row | undefined;
  if (!row) throw notFound();
  return row;
}

const reload = (db: DatabaseSync, id: string) => toBooking(findRow(db, id));

/* ------------------------------------------------------------ validation */

interface Stay {
  checkIn: string;
  checkOut: string;
  nights: number;
}

function parseStay(body: Record<string, unknown>, now: number): Stay {
  const { checkIn, checkOut } = body;
  const from = dayNumber(checkIn);
  if (from === null) throw invalid("Please give a real check-in date, written as YYYY-MM-DD.");
  const to = dayNumber(checkOut);
  if (to === null) throw invalid("Please give a real check-out date, written as YYYY-MM-DD.");
  if (from < dayNumber(utcDate(now))!) throw invalid("Check-in cannot be in the past.");
  const nights = to - from;
  if (nights < 1) throw invalid("Check-out must be at least one night after check-in.");
  if (nights > MAX_NIGHTS) throw invalid(`A stay can be at most ${MAX_NIGHTS} nights.`);
  return { checkIn: checkIn as string, checkOut: checkOut as string, nights };
}

function parseName(value: unknown): string {
  if (typeof value !== "string") throw invalid("Please tell us your name.");
  const name = value.trim();
  if (name.length === 0) throw invalid("Please tell us your name.");
  if ([...name].length > MAX_NAME_LENGTH) throw invalid(`A name can be at most ${MAX_NAME_LENGTH} characters.`);
  return name;
}

function parseFlag(body: Record<string, unknown>, field: "hold" | "waitlist"): boolean {
  const value = body[field];
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw invalid(`"${field}" must be true or false.`);
  return value;
}

/* ------------------------------------------------------------ operations */

export function availability(from: unknown, to: unknown) {
  const start = dayNumber(from);
  const end = dayNumber(to);
  if (start === null || end === null) {
    throw invalid('Please give "from" and "to" as real dates, written as YYYY-MM-DD.');
  }
  if (end < start) throw invalid('"to" cannot be before "from".');
  if (end - start > MAX_AVAILABILITY_DAYS) {
    throw invalid(`Please ask for at most ${MAX_AVAILABILITY_DAYS} nights at a time.`);
  }

  return transaction((db) => {
    const taken = db
      .prepare(
        `SELECT check_in, check_out FROM bookings
          WHERE status IN ('held','confirmed') AND check_in < ? AND check_out > ?`,
      )
      .all(to as string, from as string) as unknown as Pick<Row, "check_in" | "check_out">[];

    const busy = new Set<number>();
    for (const row of taken) {
      const last = Math.min(dayNumber(row.check_out)!, end);
      for (let day = Math.max(dayNumber(row.check_in)!, start); day < last; day++) busy.add(day);
    }
    return Array.from({ length: end - start }, (_, i) => ({
      date: dateString(start + i),
      available: !busy.has(start + i),
    }));
  });
}

export function createBooking(body: Record<string, unknown>): Booking {
  return transaction((db, now) => {
    const guestName = parseName(body.guestName);
    const stay = parseStay(body, now);
    const hold = parseFlag(body, "hold");
    const waitlist = parseFlag(body, "waitlist");
    if (hold && waitlist) throw invalid("A stay cannot be held and waitlisted at the same time.");

    let status: Status;
    if (isFree(db, stay.checkIn, stay.checkOut)) status = hold ? "held" : "confirmed";
    else if (waitlist) status = "waiting";
    else throw conflict("Sorry, at least one of those nights is already taken.");

    const id = randomUUID();
    db.prepare(
      `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      guestName,
      stay.checkIn,
      stay.checkOut,
      stay.nights * ROOM.pricePerNight,
      status,
      status === "held" ? now + Math.round(holdSeconds() * 1000) : null,
      now,
    );
    // A hold of zero seconds has already run out.
    settle(db, now);
    return reload(db, id);
  });
}

export function listBookings(): Booking[] {
  return transaction((db) =>
    (db.prepare(`SELECT * FROM bookings ORDER BY seq`).all() as unknown as Row[]).map(toBooking),
  );
}

export function getBooking(id: string): Booking {
  return transaction((db) => reload(db, id));
}

export function confirmBooking(id: string): Booking {
  return transaction((db) => {
    const row = findRow(db, id);
    if (row.status === "confirmed") return toBooking(row);
    if (row.status !== "held") {
      const why = {
        waiting: "This stay is still on the waiting list.",
        cancelled: "This booking was cancelled.",
        expired: "This hold has run out.",
      }[row.status];
      throw conflict(why);
    }
    db.prepare(`UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE seq = ?`).run(row.seq);
    return reload(db, id);
  });
}

export function moveBooking(id: string, body: Record<string, unknown>): Booking {
  return transaction((db, now) => {
    const row = findRow(db, id);
    const stay = parseStay(body, now);
    if (row.status !== "confirmed") throw conflict("Only a confirmed booking can be moved to new dates.");
    if (!isFree(db, stay.checkIn, stay.checkOut, row.seq)) {
      throw conflict("Sorry, at least one of those nights is already taken. Your booking is unchanged.");
    }
    db.prepare(`UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE seq = ?`).run(
      stay.checkIn,
      stay.checkOut,
      stay.nights * ROOM.pricePerNight,
      row.seq,
    );
    serveWaitingList(db, now);
    return reload(db, id);
  });
}

export function refundFor(totalPrice: number, checkIn: string, now: number): number {
  const days = dayNumber(checkIn)! - dayNumber(utcDate(now))!;
  if (days >= 7) return totalPrice;
  if (days >= 2) return Math.floor(totalPrice / 2);
  return 0;
}

export function cancelBooking(id: string): Booking {
  return transaction((db, now) => {
    const row = findRow(db, id);
    if (row.status === "cancelled") return toBooking(row);
    if (row.status === "expired") throw conflict("This hold had already run out, so there is nothing to cancel.");
    const refund = row.status === "confirmed" ? refundFor(row.total_price, row.check_in, now) : 0;
    db.prepare(
      `UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE seq = ?`,
    ).run(refund, row.seq);
    if (row.status !== "waiting") serveWaitingList(db, now);
    return reload(db, id);
  });
}
