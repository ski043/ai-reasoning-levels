import { randomUUID } from "node:crypto";
import type { DatabaseSync, StatementSync } from "node:sqlite";
import { daysBetween, nightsOf, utcDate } from "./dates";
import { database, transaction } from "./db";
import { conflict, notFound } from "./errors";
import { refundFor } from "./refund";
import { ROOM } from "./room";
import type { Booking, BookingStatus, Night } from "./types";
import type { NewBooking, Stay } from "./validation";

interface Row {
  seq: number;
  id: string;
  guest_name: string;
  check_in: string;
  check_out: string;
  total_price: number;
  status: BookingStatus;
  hold_expires_ms: number | null;
  refund_amount: number;
}

/** Prepared statements, kept per connection. */
const statements = new WeakMap<DatabaseSync, Map<string, StatementSync>>();
function sql(db: DatabaseSync, text: string): StatementSync {
  let cache = statements.get(db);
  if (!cache) statements.set(db, (cache = new Map()));
  let statement = cache.get(text);
  if (!statement) cache.set(text, (statement = db.prepare(text)));
  return statement;
}

function toBooking(row: Row): Booking {
  return {
    id: row.id,
    guestName: row.guest_name,
    checkIn: row.check_in,
    checkOut: row.check_out,
    totalPrice: row.total_price,
    status: row.status,
    holdExpiresAt: row.hold_expires_ms === null ? null : new Date(row.hold_expires_ms).toISOString(),
    refundAmount: row.refund_amount,
  };
}

function holdMilliseconds(): number {
  const seconds = Number(process.env.HOLD_SECONDS || 600);
  return Math.round((Number.isFinite(seconds) && seconds > 0 ? seconds : 600) * 1000);
}

function priceOf(stay: Stay): number {
  return daysBetween(stay.checkIn, stay.checkOut) * ROOM.pricePerNight;
}

// --- Building blocks. All of these must run inside a transaction. ---

function find(db: DatabaseSync, id: string): Row {
  const row = sql(db, "SELECT * FROM bookings WHERE id = ?").get(id) as Row | undefined;
  if (!row) throw notFound("We could not find that booking.");
  return row;
}

/** True when no booking, other than `exceptId`, takes up any night of the stay. */
function isFree(db: DatabaseSync, stay: Stay, exceptId = ""): boolean {
  return !sql(db, "SELECT 1 FROM nights WHERE date >= ? AND date < ? AND booking_id <> ? LIMIT 1").get(
    stay.checkIn,
    stay.checkOut,
    exceptId,
  );
}

function occupy(db: DatabaseSync, id: string, stay: Stay): void {
  const insert = sql(db, "INSERT INTO nights (date, booking_id) VALUES (?, ?)");
  for (const night of nightsOf(stay.checkIn, stay.checkOut)) insert.run(night, id);
}

function release(db: DatabaseSync, id: string): void {
  sql(db, "DELETE FROM nights WHERE booking_id = ?").run(id);
}

/**
 * Serves the waiting list, oldest first. `today` is the date at the moment the nights became free,
 * which may lie in the past when we are catching up on holds that ran out while nobody was looking.
 */
function serveWaitingList(db: DatabaseSync, today: string): void {
  const next = sql(
    db,
    `SELECT * FROM bookings AS b
      WHERE b.status = 'waiting' AND b.seq > ? AND b.check_in >= ?
        AND NOT EXISTS (SELECT 1 FROM nights WHERE date >= b.check_in AND date < b.check_out)
      ORDER BY b.seq LIMIT 1`,
  );
  let after = 0;
  for (;;) {
    const row = next.get(after, today) as Row | undefined;
    if (!row) return;
    occupy(db, row.id, { checkIn: row.check_in, checkOut: row.check_out });
    sql(db, "UPDATE bookings SET status = 'confirmed' WHERE id = ?").run(row.id);
    after = row.seq;
  }
}

/**
 * Replays every hold that has run out by `now`, in the order they ran out, serving the waiting list
 * after each moment. The result is the same as if someone had been watching the clock the whole time.
 */
function settle(db: DatabaseSync, now: number): void {
  for (;;) {
    const due = sql(
      db,
      "SELECT min(hold_expires_ms) AS at FROM bookings WHERE status = 'held' AND hold_expires_ms <= ?",
    ).get(now) as { at: number | null };
    if (due.at === null) return;
    // Holds that end in the very same millisecond free their nights together.
    const expired = sql(db, "SELECT id FROM bookings WHERE status = 'held' AND hold_expires_ms = ?").all(due.at) as {
      id: string;
    }[];
    for (const { id } of expired) {
      release(db, id);
      sql(db, "UPDATE bookings SET status = 'expired', hold_expires_ms = NULL WHERE id = ?").run(id);
    }
    serveWaitingList(db, utcDate(due.at));
  }
}

/**
 * Wraps every operation: take the lock, read the clock, bring the books up to date, then do the work.
 * No response can show, or act on, a hold that has already ended.
 */
function atTheDesk<T>(work: (db: DatabaseSync, today: string, now: number) => T): T {
  // The clock is read before the work but after the lock, so time never runs backwards between requests.
  return transaction((db) => {
    const now = Date.now();
    settle(db, now);
    return work(db, utcDate(now), now);
  });
}

/** Reads skip the write lock unless a hold is due. */
function glance<T>(work: (db: DatabaseSync) => T): T {
  const db = database();
  const due = sql(db, "SELECT 1 FROM bookings WHERE status = 'held' AND hold_expires_ms <= ? LIMIT 1");
  return due.get(Date.now()) ? atTheDesk(work) : work(db);
}

// --- What guests can do. ---

export function listBookings(): Booking[] {
  return glance((db) => (sql(db, "SELECT * FROM bookings ORDER BY seq").all() as unknown as Row[]).map(toBooking));
}

export function getBooking(id: string): Booking {
  return glance((db) => toBooking(find(db, id)));
}

export function getAvailability(from: string, to: string): Night[] {
  return glance((db) => {
    const rows = sql(db, "SELECT date FROM nights WHERE date >= ? AND date < ?").all(from, to) as { date: string }[];
    const taken = new Set(rows.map((row) => row.date));
    return nightsOf(from, to).map((date) => ({ date, available: !taken.has(date) }));
  });
}

export function createBooking(request: NewBooking): Booking {
  return atTheDesk((db, today, now) => {
    request.assertNotPast(today);
    const free = isFree(db, request);
    if (!free && !request.waitlist) {
      throw conflict("Some of those nights are already taken. Choose other dates or join the waiting list.");
    }
    const status: BookingStatus = !free ? "waiting" : request.hold ? "held" : "confirmed";
    const id = randomUUID();
    sql(
      db,
      `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      request.guestName,
      request.checkIn,
      request.checkOut,
      priceOf(request),
      status,
      status === "held" ? now + holdMilliseconds() : null,
    );
    if (status !== "waiting") occupy(db, id, request);
    return toBooking(find(db, id));
  });
}

export function confirmBooking(id: string): Booking {
  return atTheDesk((db) => {
    const row = find(db, id);
    if (row.status === "confirmed") return toBooking(row);
    if (row.status !== "held") {
      throw conflict(
        {
          waiting: "This booking is on the waiting list. It is confirmed automatically when its nights become free.",
          cancelled: "This booking was cancelled, so it can no longer be confirmed.",
          expired: "This hold has run out. Please make a new booking.",
        }[row.status],
      );
    }
    sql(db, "UPDATE bookings SET status = 'confirmed', hold_expires_ms = NULL WHERE id = ?").run(id);
    return toBooking(find(db, id));
  });
}

export function moveBooking(id: string, parse: () => Stay & { assertNotPast(today: string): void }): Booking {
  return atTheDesk((db, today) => {
    const row = find(db, id);
    const stay = parse();
    stay.assertNotPast(today);
    if (row.status !== "confirmed") throw conflict("Only a confirmed booking can be moved to other dates.");
    if (!isFree(db, stay, id)) {
      throw conflict("Some of those nights are already taken. Your booking has not been changed.");
    }
    release(db, id);
    occupy(db, id, stay);
    sql(db, "UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE id = ?").run(
      stay.checkIn,
      stay.checkOut,
      priceOf(stay),
      id,
    );
    serveWaitingList(db, today);
    return toBooking(find(db, id));
  });
}

export function cancelBooking(id: string): Booking {
  return atTheDesk((db, today) => {
    const row = find(db, id);
    if (row.status === "cancelled") return toBooking(row);
    if (row.status === "expired") throw conflict("This hold has already run out, so there is nothing to cancel.");
    const refund = row.status === "confirmed" ? refundFor(row.total_price, today, row.check_in) : 0;
    release(db, id);
    sql(
      db,
      "UPDATE bookings SET status = 'cancelled', hold_expires_ms = NULL, refund_amount = ? WHERE id = ?",
    ).run(refund, id);
    if (row.status !== "waiting") serveWaitingList(db, today);
    return toBooking(find(db, id));
  });
}
