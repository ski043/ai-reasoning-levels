import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { daysBetween, eachDay, toDay } from "./dates";
import { transaction } from "./db";
import { conflict, notFound } from "./errors";
import { refundFor } from "./refund";
import { ROOM } from "./room";
import type { Booking, BookingStatus, Night } from "./types";
import { parseBookingRequest, parseRange, parseStay } from "./validate";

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

const DEFAULT_HOLD_SECONDS = 600;

function holdMilliseconds(): number {
  const seconds = Number(process.env.HOLD_SECONDS?.trim() || DEFAULT_HOLD_SECONDS);
  const usable = Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_HOLD_SECONDS;
  return Math.max(1, Math.round(usable * 1000));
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

const priceOf = (checkIn: string, checkOut: string) =>
  daysBetween(checkIn, checkOut) * ROOM.pricePerNight;

// --- Nights -----------------------------------------------------------------

/** Is the whole stay free? Nights taken by `except` count as free. */
function isFree(db: DatabaseSync, checkIn: string, checkOut: string, except = ""): boolean {
  return (
    db
      .prepare(
        "SELECT 1 FROM occupied_nights WHERE night >= ? AND night < ? AND booking_id <> ? LIMIT 1",
      )
      .get(checkIn, checkOut, except) === undefined
  );
}

function occupy(db: DatabaseSync, id: string, checkIn: string, checkOut: string): void {
  const insert = db.prepare("INSERT INTO occupied_nights (night, booking_id) VALUES (?, ?)");
  for (const night of eachDay(checkIn, checkOut)) insert.run(night, id);
}

function release(db: DatabaseSync, id: string): void {
  db.prepare("DELETE FROM occupied_nights WHERE booking_id = ?").run(id);
}

// --- The waiting list and running time ----------------------------------------

/**
 * Offers free nights to the waiting list, oldest first. Whoever fits is
 * confirmed; whoever does not keeps their place. `today` is the day on which
 * the nights became free, which may be in the past when catching up.
 */
function serveWaitingList(db: DatabaseSync, today: string): void {
  const waiting = db
    .prepare("SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq")
    .all(today) as unknown as Row[];
  const confirm = db.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?");
  for (const guest of waiting) {
    if (!isFree(db, guest.check_in, guest.check_out)) continue;
    occupy(db, guest.id, guest.check_in, guest.check_out);
    confirm.run(guest.id);
  }
}

/**
 * Brings the books up to `now`. Holds that ran out are handled one moment at a
 * time, each followed by the waiting list, exactly as if someone had been at
 * the desk when it happened. Every request does this first, inside its own
 * transaction, so nobody can ever see or use a stale night.
 */
function settle(db: DatabaseSync, now: number): void {
  const nextExpiry = db.prepare(
    "SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?",
  );
  const expiring = db.prepare(
    "SELECT id FROM bookings WHERE status = 'held' AND hold_expires_at = ?",
  );
  const expire = db.prepare("UPDATE bookings SET status = 'expired' WHERE id = ?");
  for (;;) {
    const { at } = nextExpiry.get(now) as { at: number | null };
    if (at === null) return;
    for (const { id } of expiring.all(at) as { id: string }[]) {
      expire.run(id);
      release(db, id);
    }
    serveWaitingList(db, toDay(at));
  }
}

/**
 * Handles one request against up-to-date books, at a single agreed moment.
 *
 * If `work` turns the guest away, only its own changes are undone. What
 * `settle` recorded is history and is always kept, so the refusal is thrown
 * after the commit.
 */
function atTheDesk<T>(work: (db: DatabaseSync, now: number, today: string) => T): T {
  const outcome = transaction((db) => {
    // Read the clock only once the lock is ours.
    const now = Date.now();
    settle(db, now);
    db.exec("SAVEPOINT request");
    try {
      const value = work(db, now, toDay(now));
      db.exec("RELEASE request");
      return { ok: true as const, value };
    } catch (error) {
      db.exec("ROLLBACK TO request");
      db.exec("RELEASE request");
      return { ok: false as const, error };
    }
  });
  if (!outcome.ok) throw outcome.error;
  return outcome.value;
}

function find(db: DatabaseSync, id: string): Row {
  const row = db.prepare("SELECT * FROM bookings WHERE id = ?").get(id) as Row | undefined;
  if (!row) throw notFound("We could not find a booking with that reference.");
  return row;
}

// --- What guests can do ---------------------------------------------------------

export function getAvailability(params: URLSearchParams): Night[] {
  const { from, to } = parseRange(params);
  return atTheDesk((db) => {
    const taken = new Set(
      (
        db
          .prepare("SELECT night FROM occupied_nights WHERE night >= ? AND night < ?")
          .all(from, to) as { night: string }[]
      ).map((row) => row.night),
    );
    return eachDay(from, to).map((date) => ({ date, available: !taken.has(date) }));
  });
}

export function createBooking(body: unknown): Booking {
  return atTheDesk((db, now, today) => {
    const request = parseBookingRequest(body, today);
    const { guestName, checkIn, checkOut } = request;
    const free = isFree(db, checkIn, checkOut);
    if (!free && !request.waitlist) {
      throw conflict(
        "The room is already taken on at least one of those nights. Choose other dates or join the waiting list.",
      );
    }
    const status: BookingStatus = !free ? "waiting" : request.hold ? "held" : "confirmed";
    const id = randomUUID();
    db.prepare(
      `INSERT INTO bookings
         (id, guest_name, check_in, check_out, total_price, status, hold_expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      guestName,
      checkIn,
      checkOut,
      priceOf(checkIn, checkOut),
      status,
      status === "held" ? now + holdMilliseconds() : null,
      now,
    );
    if (status !== "waiting") occupy(db, id, checkIn, checkOut);
    return toBooking(find(db, id));
  });
}

export function listBookings(): Booking[] {
  return atTheDesk((db) =>
    (db.prepare("SELECT * FROM bookings ORDER BY seq").all() as unknown as Row[]).map(toBooking),
  );
}

export function getBooking(id: string): Booking {
  return atTheDesk((db) => toBooking(find(db, id)));
}

export function confirmBooking(id: string): Booking {
  return atTheDesk((db) => {
    const booking = find(db, id);
    switch (booking.status) {
      case "confirmed":
        return toBooking(booking);
      case "held":
        db.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?").run(id);
        return toBooking(find(db, id));
      case "waiting":
        throw conflict(
          "This booking is on the waiting list. It is confirmed automatically as soon as its nights are free.",
        );
      case "cancelled":
        throw conflict("This booking was cancelled, so it can no longer be confirmed.");
      case "expired":
        throw conflict("This hold has run out, so it can no longer be confirmed. Please book again.");
    }
  });
}

export function moveBooking(id: string, body: unknown): Booking {
  return atTheDesk((db, _now, today) => {
    const booking = find(db, id);
    const { checkIn, checkOut } = parseStay(body, today);
    if (booking.status !== "confirmed") {
      throw conflict(
        `Only a confirmed booking can be moved to other dates. This one is ${booking.status}.`,
      );
    }
    if (!isFree(db, checkIn, checkOut, id)) {
      throw conflict(
        "The room is already taken on at least one of the new nights. Your booking stays as it was.",
      );
    }
    release(db, id);
    occupy(db, id, checkIn, checkOut);
    db.prepare("UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE id = ?").run(
      checkIn,
      checkOut,
      priceOf(checkIn, checkOut),
      id,
    );
    serveWaitingList(db, today);
    return toBooking(find(db, id));
  });
}

export function cancelBooking(id: string): Booking {
  return atTheDesk((db, _now, today) => {
    const booking = find(db, id);
    if (booking.status === "cancelled") return toBooking(booking);
    if (booking.status === "expired") {
      throw conflict("This hold has already run out, so there is nothing left to cancel.");
    }
    const refund =
      booking.status === "confirmed" ? refundFor(booking.total_price, today, booking.check_in) : 0;
    db.prepare("UPDATE bookings SET status = 'cancelled', refund_amount = ? WHERE id = ?").run(
      refund,
      id,
    );
    if (booking.status !== "waiting") {
      release(db, id);
      serveWaitingList(db, today);
    }
    return toBooking(find(db, id));
  });
}
