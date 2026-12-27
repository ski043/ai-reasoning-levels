/**
 * The booking book. Every public function runs as one SQLite transaction that
 * first settles all holds that have run out, so no response can ever show a
 * stale hold, and no one can slip in between a night becoming free and the
 * waiting list receiving it.
 */
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { dayOfTime, formatDay, parseDay, refundFor } from "../dates";
import { ROOM } from "../room-info";
import type { Booking, BookingStatus, Night } from "../types";
import { getDb } from "./db";
import { ApiError } from "./errors";
import { validateDateChange, validateNewBooking, validateRange } from "./validate";

const DEFAULT_HOLD_SECONDS = 600;
/** Keeps an absurd HOLD_SECONDS from producing a date that cannot be written. */
const LONGEST_HOLD_SECONDS = 100 * 365 * 86_400;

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

function holdMillis(): number {
  const raw = process.env.HOLD_SECONDS;
  const seconds = raw === undefined || raw.trim() === "" ? NaN : Number(raw);
  const valid = Number.isFinite(seconds) && seconds >= 0;
  return Math.round(Math.min(valid ? seconds : DEFAULT_HOLD_SECONDS, LONGEST_HOLD_SECONDS) * 1000);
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

function findRow(db: DatabaseSync, id: string): Row {
  const row = db.prepare("SELECT * FROM bookings WHERE id = ?").get(id) as Row | undefined;
  if (!row) throw new ApiError(404, "We couldn't find a booking with that number.");
  return row;
}

/** True when no other held or confirmed booking takes any night of the stay. */
function isFree(db: DatabaseSync, checkIn: string, checkOut: string, ownId = ""): boolean {
  return !db
    .prepare("SELECT 1 FROM nights WHERE night >= ? AND night < ? AND booking_id <> ? LIMIT 1")
    .get(checkIn, checkOut, ownId);
}

function takeNights(db: DatabaseSync, id: string, checkIn: string, checkOut: string): void {
  const insert = db.prepare("INSERT INTO nights (night, booking_id) VALUES (?, ?)");
  for (let day = parseDay(checkIn)!; day < parseDay(checkOut)!; day++) {
    insert.run(formatDay(day), id);
  }
}

function freeNights(db: DatabaseSync, id: string): void {
  db.prepare("DELETE FROM nights WHERE booking_id = ?").run(id);
}

/** Serves the waiting list, oldest first, as of the moment nights became free. */
function serveWaitingList(db: DatabaseSync, momentMs: number): void {
  const today = formatDay(dayOfTime(momentMs));
  const waiting = db
    .prepare("SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq")
    .all(today) as unknown as Row[];
  for (const row of waiting) {
    if (!isFree(db, row.check_in, row.check_out)) continue;
    db.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?").run(row.id);
    takeNights(db, row.id, row.check_in, row.check_out);
  }
}

/**
 * Expires every hold that has run out, one expiry moment at a time and in
 * order, serving the waiting list after each — exactly as if the app had been
 * awake at each `holdExpiresAt`.
 */
function settleHolds(db: DatabaseSync, now: number): void {
  const nextExpiry = db.prepare(
    "SELECT MIN(hold_expires_at) AS moment FROM bookings WHERE status = 'held' AND hold_expires_at <= ?",
  );
  const dueAt = db.prepare("SELECT id FROM bookings WHERE status = 'held' AND hold_expires_at = ?");
  for (;;) {
    const { moment } = nextExpiry.get(now) as { moment: number | null };
    if (moment === null) return;
    for (const { id } of dueAt.all(moment) as unknown as { id: string }[]) {
      db.prepare("UPDATE bookings SET status = 'expired', hold_expires_at = NULL WHERE id = ?").run(id);
      freeNights(db, id);
    }
    serveWaitingList(db, moment);
  }
}

/**
 * One atomic operation. Settled holds stay settled even when the operation
 * itself is rejected.
 */
function transaction<T>(operation: (db: DatabaseSync, now: number) => T): T {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  let rejection: ApiError | undefined;
  let result: T | undefined;
  try {
    const now = Date.now();
    settleHolds(db, now);
    db.exec("SAVEPOINT operation");
    try {
      result = operation(db, now);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      rejection = error;
      db.exec("ROLLBACK TO operation");
    }
    db.exec("RELEASE operation");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  if (rejection) throw rejection;
  return result as T;
}

export function availability(from: string | null, to: string | null): Night[] {
  const { start, end } = validateRange(from, to);
  return transaction((db) => {
    const taken = new Set(
      (
        db
          .prepare("SELECT night FROM nights WHERE night >= ? AND night < ?")
          .all(formatDay(start), formatDay(end)) as unknown as { night: string }[]
      ).map((row) => row.night),
    );
    return Array.from({ length: end - start }, (_, offset) => {
      const date = formatDay(start + offset);
      return { date, available: !taken.has(date) };
    });
  });
}

export function listBookings(): Booking[] {
  return transaction((db) =>
    (db.prepare("SELECT * FROM bookings ORDER BY seq").all() as unknown as Row[]).map(toBooking),
  );
}

export function getBooking(id: string): Booking {
  return transaction((db) => toBooking(findRow(db, id)));
}

export function createBooking(input: unknown): Booking {
  return transaction((db, now) => {
    const request = validateNewBooking(input, now);
    let status: BookingStatus;
    if (isFree(db, request.checkIn, request.checkOut)) {
      status = request.hold ? "held" : "confirmed";
    } else if (request.waitlist) {
      status = "waiting";
    } else {
      throw new ApiError(
        409,
        "Some of those nights are already taken. Try other dates, or join the waiting list.",
      );
    }

    const id = randomUUID();
    db.prepare(
      `INSERT INTO bookings
         (id, guest_name, check_in, check_out, total_price, status, hold_expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      request.guestName,
      request.checkIn,
      request.checkOut,
      request.nights * ROOM.pricePerNight,
      status,
      status === "held" ? now + holdMillis() : null,
      now,
    );
    if (status !== "waiting") takeNights(db, id, request.checkIn, request.checkOut);

    settleHolds(db, now); // only matters for a zero-length hold
    return toBooking(findRow(db, id));
  });
}

export function confirmBooking(id: string): Booking {
  return transaction((db) => {
    const row = findRow(db, id);
    if (row.status === "held") {
      db.prepare("UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE id = ?").run(id);
    } else if (row.status !== "confirmed") {
      const reason = {
        expired: "This hold has run out. Please book those nights again.",
        cancelled: "This booking was cancelled.",
        waiting: "This booking is still on the waiting list.",
      }[row.status];
      throw new ApiError(409, reason);
    }
    return toBooking(findRow(db, id));
  });
}

export function moveBooking(id: string, input: unknown): Booking {
  return transaction((db, now) => {
    const row = findRow(db, id);
    const stay = validateDateChange(input, now);
    if (row.status !== "confirmed") {
      throw new ApiError(409, "Only a confirmed booking can be moved to other dates.");
    }
    if (!isFree(db, stay.checkIn, stay.checkOut, id)) {
      throw new ApiError(409, "Some of the new nights are already taken. Your booking is unchanged.");
    }
    freeNights(db, id);
    takeNights(db, id, stay.checkIn, stay.checkOut);
    db.prepare("UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE id = ?").run(
      stay.checkIn,
      stay.checkOut,
      stay.nights * ROOM.pricePerNight,
      id,
    );
    serveWaitingList(db, now);
    return toBooking(findRow(db, id));
  });
}

export function cancelBooking(id: string): Booking {
  return transaction((db, now) => {
    const row = findRow(db, id);
    if (row.status === "cancelled") return toBooking(row);
    if (row.status === "expired") {
      throw new ApiError(409, "This hold has already run out, so there is nothing to cancel.");
    }

    const refund =
      row.status === "confirmed"
        ? refundFor(row.total_price, parseDay(row.check_in)! - dayOfTime(now))
        : 0;
    db.prepare(
      "UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE id = ?",
    ).run(refund, id);

    if (row.status !== "waiting") {
      freeNights(db, id);
      serveWaitingList(db, now);
    }
    return toBooking(findRow(db, id));
  });
}
