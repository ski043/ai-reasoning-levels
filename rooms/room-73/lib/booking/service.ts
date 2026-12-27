import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { dateOfInstant, formatDay, parseDay } from "./dates";
import { getDb } from "./db";
import { ApiError } from "./errors";
import { MAX_STAY_NIGHTS, ROOM } from "./room";
import type { Booking, BookingStatus, Night } from "./types";

/*
 * Every operation runs inside one "BEGIN IMMEDIATE" transaction, so only one of them
 * changes the database at a time. Each transaction first expires the holds that have
 * run out, and every time nights become free the waiting list is served before the
 * transaction ends. Nobody can therefore get between a freed night and the guest
 * who has been waiting for it.
 */

const MAX_RANGE_NIGHTS = 36_600;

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

interface Tx {
  db: DatabaseSync;
  now: number;
  today: string;
}

function transact<T>(run: (tx: Tx) => T): T {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  let open = true;
  try {
    const now = Date.now();
    expireHolds(db, now);
    db.exec("SAVEPOINT operation");
    let result: T;
    try {
      result = run({ db, now, today: dateOfInstant(now) });
    } catch (error) {
      db.exec("ROLLBACK TO operation");
      // A refused request must still keep the holds that expired above.
      if (error instanceof ApiError) {
        db.exec("COMMIT");
        open = false;
      }
      throw error;
    }
    db.exec("COMMIT");
    open = false;
    return result;
  } finally {
    if (open) db.exec("ROLLBACK");
  }
}

/**
 * Expires holds one instant at a time, oldest first, serving the waiting list after each
 * one as if it had been handled at that exact moment. This gives the same result however
 * long the app was stopped or idle.
 */
function expireHolds(db: DatabaseSync, now: number) {
  const nextExpiry = db.prepare(
    "SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?",
  );
  const free = db.prepare(
    "DELETE FROM nights WHERE booking_seq IN (SELECT seq FROM bookings WHERE status = 'held' AND hold_expires_at = ?)",
  );
  const expire = db.prepare(
    "UPDATE bookings SET status = 'expired', hold_expires_at = NULL WHERE status = 'held' AND hold_expires_at = ?",
  );
  for (;;) {
    const at = (nextExpiry.get(now) as { at: number | null }).at;
    if (at === null) return;
    free.run(at);
    expire.run(at);
    serveWaitingList(db, dateOfInstant(at));
  }
}

/** Confirms, oldest first, every waiting booking whose nights are now all free. */
function serveWaitingList(db: DatabaseSync, today: string) {
  const waiting = db
    .prepare("SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq")
    .all(today) as unknown as Row[];
  if (waiting.length === 0) return;
  const confirm = db.prepare("UPDATE bookings SET status = 'confirmed' WHERE seq = ?");
  for (const row of waiting) {
    if (!isFree(db, row.check_in, row.check_out)) continue;
    confirm.run(row.seq);
    takeNights(db, row.seq, row.check_in, row.check_out);
  }
}

function isFree(db: DatabaseSync, checkIn: string, checkOut: string, ignoreSeq = -1): boolean {
  return !db
    .prepare("SELECT 1 FROM nights WHERE night >= ? AND night < ? AND booking_seq <> ? LIMIT 1")
    .get(checkIn, checkOut, ignoreSeq);
}

function takeNights(db: DatabaseSync, seq: number, checkIn: string, checkOut: string) {
  const insert = db.prepare("INSERT INTO nights (night, booking_seq) VALUES (?, ?)");
  for (let day = parseDay(checkIn)!; day < parseDay(checkOut)!; day++) {
    insert.run(formatDay(day), seq);
  }
}

function releaseNights(db: DatabaseSync, seq: number) {
  db.prepare("DELETE FROM nights WHERE booking_seq = ?").run(seq);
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

function findRow(db: DatabaseSync, id: string): Row {
  const row = db.prepare("SELECT * FROM bookings WHERE id = ?").get(id) as Row | undefined;
  if (!row) throw new ApiError(404, "We could not find a booking with that reference.");
  return row;
}

function holdMillis(): number {
  const seconds = Number(process.env.HOLD_SECONDS);
  return (process.env.HOLD_SECONDS && Number.isFinite(seconds) && seconds > 0 ? seconds : 600) * 1000;
}

/* ---------------------------------------------------------------- validation */

function asObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ApiError(400, "The request must be a JSON object.");
  }
  return body as Record<string, unknown>;
}

function parseStay(body: Record<string, unknown>, today: string) {
  const checkIn = parseDay(body.checkIn);
  const checkOut = parseDay(body.checkOut);
  if (checkIn === null) throw new ApiError(400, "checkIn must be a real date written as YYYY-MM-DD.");
  if (checkOut === null) throw new ApiError(400, "checkOut must be a real date written as YYYY-MM-DD.");
  if (checkIn < parseDay(today)!) throw new ApiError(400, "Check-in cannot be in the past.");
  const nights = checkOut - checkIn;
  if (nights < 1) throw new ApiError(400, "Check-out must be at least one night after check-in.");
  if (nights > MAX_STAY_NIGHTS) {
    throw new ApiError(400, `A stay can be at most ${MAX_STAY_NIGHTS} nights.`);
  }
  return {
    checkIn: formatDay(checkIn),
    checkOut: formatDay(checkOut),
    totalPrice: nights * ROOM.pricePerNight,
  };
}

function parseFlag(body: Record<string, unknown>, name: "hold" | "waitlist"): boolean {
  const value = body[name];
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new ApiError(400, `${name} must be true or false.`);
  return value;
}

function parseName(value: unknown): string {
  if (typeof value !== "string") throw new ApiError(400, "Please tell us the guest's name.");
  const name = value.trim();
  const length = [...name].length;
  if (length < 1 || length > 100) {
    throw new ApiError(400, "The guest's name must be between 1 and 100 characters.");
  }
  return name;
}

/* ---------------------------------------------------------------- operations */

export function getAvailability(from: string | null, to: string | null): Night[] {
  const start = parseDay(from);
  const end = parseDay(to);
  if (start === null || end === null) {
    throw new ApiError(400, "from and to must be real dates written as YYYY-MM-DD.");
  }
  if (end < start) throw new ApiError(400, "The to date cannot be before the from date.");
  if (end - start > MAX_RANGE_NIGHTS) throw new ApiError(400, "That date range is too long.");
  return transact(({ db }) => {
    const taken = new Set(
      (
        db.prepare("SELECT night FROM nights WHERE night >= ? AND night < ?").all(from, to) as {
          night: string;
        }[]
      ).map((row) => row.night),
    );
    const nights: Night[] = [];
    for (let day = start; day < end; day++) {
      const date = formatDay(day);
      nights.push({ date, available: !taken.has(date) });
    }
    return nights;
  });
}

export function listBookings(): Booking[] {
  return transact(({ db }) =>
    (db.prepare("SELECT * FROM bookings ORDER BY seq").all() as unknown as Row[]).map(toBooking),
  );
}

export function getBooking(id: string): Booking {
  return transact(({ db }) => toBooking(findRow(db, id)));
}

export function createBooking(body: unknown): Booking {
  return transact(({ db, now, today }) => {
    const input = asObject(body);
    const guestName = parseName(input.guestName);
    const { checkIn, checkOut, totalPrice } = parseStay(input, today);
    const hold = parseFlag(input, "hold");
    const waitlist = parseFlag(input, "waitlist");
    if (hold && waitlist) throw new ApiError(400, "A stay cannot be both held and waitlisted.");

    let status: BookingStatus = hold ? "held" : "confirmed";
    if (!isFree(db, checkIn, checkOut)) {
      if (!waitlist) throw new ApiError(409, "Sorry, at least one of those nights is already taken.");
      status = "waiting";
    }

    const id = randomUUID();
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, guestName, checkIn, checkOut, totalPrice, status, hold ? now + holdMillis() : null, now);
    if (status !== "waiting") takeNights(db, Number(lastInsertRowid), checkIn, checkOut);
    return toBooking(findRow(db, id));
  });
}

export function confirmBooking(id: string): Booking {
  return transact(({ db }) => {
    const row = findRow(db, id);
    if (row.status === "confirmed") return toBooking(row);
    if (row.status !== "held") {
      const reason = {
        waiting: "This stay is still on the waiting list. It confirms itself when the nights become free.",
        cancelled: "This stay was cancelled, so it cannot be confirmed.",
        expired: "The hold ran out, so it cannot be confirmed. Please book again.",
      }[row.status];
      throw new ApiError(409, reason);
    }
    db.prepare("UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE seq = ?").run(row.seq);
    return toBooking(findRow(db, id));
  });
}

export function moveBooking(id: string, body: unknown): Booking {
  return transact(({ db, today }) => {
    const row = findRow(db, id);
    const { checkIn, checkOut, totalPrice } = parseStay(asObject(body), today);
    if (row.status !== "confirmed") throw new ApiError(409, "Only a confirmed stay can be moved.");
    if (!isFree(db, checkIn, checkOut, row.seq)) {
      throw new ApiError(409, "Sorry, at least one of the new nights is already taken.");
    }
    releaseNights(db, row.seq);
    db.prepare("UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE seq = ?").run(
      checkIn,
      checkOut,
      totalPrice,
      row.seq,
    );
    takeNights(db, row.seq, checkIn, checkOut);
    serveWaitingList(db, today);
    return toBooking(findRow(db, id));
  });
}

export function cancelBooking(id: string): Booking {
  return transact(({ db, today }) => {
    const row = findRow(db, id);
    if (row.status === "cancelled") return toBooking(row);
    if (row.status === "expired") {
      throw new ApiError(409, "This hold has already run out, so there is nothing to cancel.");
    }
    let refund = 0;
    if (row.status === "confirmed") {
      const days = parseDay(row.check_in)! - parseDay(today)!;
      if (days >= 7) refund = row.total_price;
      else if (days >= 2) refund = Math.floor(row.total_price / 2);
    }
    db.prepare(
      "UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE seq = ?",
    ).run(refund, row.seq);
    if (row.status !== "waiting") {
      releaseNights(db, row.seq);
      serveWaitingList(db, today);
    }
    return toBooking(findRow(db, id));
  });
}
