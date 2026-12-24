import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { dayOfInstant, formatDay, parseDay } from "./dates";
import { openDatabase } from "./db";
import { ApiError, isApiError } from "./errors";
import { ROOM } from "./room";
import type { Booking, Night, Status } from "./types";

const MAX_NIGHTS = 30;
const MAX_NAME_LENGTH = 100;
/** A century: far beyond any real question, small enough to answer at once. */
const MAX_AVAILABILITY_DAYS = 36_600;

type Row = {
  seq: number;
  id: string;
  guest_name: string;
  check_in: string;
  check_out: string;
  total_price: number;
  status: Status;
  hold_expires_at: number | null;
  refund_amount: number;
};

type Stay = { checkIn: string; checkOut: string; nights: number };

function toBooking(row: Row): Booking {
  return {
    id: row.id,
    guestName: row.guest_name,
    checkIn: row.check_in,
    checkOut: row.check_out,
    totalPrice: row.total_price,
    status: row.status,
    holdExpiresAt:
      row.hold_expires_at === null
        ? null
        : new Date(row.hold_expires_at).toISOString(),
    refundAmount: row.refund_amount,
  };
}

function holdMilliseconds(): number {
  const raw = process.env.HOLD_SECONDS;
  const seconds = raw === undefined || raw.trim() === "" ? NaN : Number(raw);
  return Math.round((Number.isFinite(seconds) && seconds >= 0 ? seconds : 600) * 1000);
}

// ---------------------------------------------------------------- validation

function requireObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ApiError(400, "The request body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}

function parseName(value: unknown): string {
  if (typeof value !== "string") {
    throw new ApiError(400, "Please tell us your name (guestName).");
  }
  const name = value.replace(/\u0000/g, "").trim();
  const length = [...name].length;
  if (length < 1) {
    throw new ApiError(400, "Please tell us your name. It cannot be empty.");
  }
  if (length > MAX_NAME_LENGTH) {
    throw new ApiError(400, `Names can be at most ${MAX_NAME_LENGTH} characters long.`);
  }
  return name;
}

function parseDateField(value: unknown, field: string): number {
  const day = parseDay(value);
  if (day === null) {
    throw new ApiError(400, `${field} must be a real date written as YYYY-MM-DD.`);
  }
  return day;
}

function parseStay(body: Record<string, unknown>, now: number): Stay {
  const checkIn = parseDateField(body.checkIn, "checkIn");
  const checkOut = parseDateField(body.checkOut, "checkOut");
  if (checkIn < dayOfInstant(now)) {
    throw new ApiError(400, "Check-in cannot be in the past.");
  }
  const nights = checkOut - checkIn;
  if (nights < 1) {
    throw new ApiError(400, "Check-out must be at least one night after check-in.");
  }
  if (nights > MAX_NIGHTS) {
    throw new ApiError(400, `A stay can be at most ${MAX_NIGHTS} nights.`);
  }
  return { checkIn: formatDay(checkIn), checkOut: formatDay(checkOut), nights };
}

function parseFlag(value: unknown, field: string): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") {
    throw new ApiError(400, `${field} must be true or false.`);
  }
  return value;
}

// ------------------------------------------------------------------- storage

function findRow(db: DatabaseSync, id: string): Row {
  const row = db.prepare("SELECT * FROM bookings WHERE id = ?").get(id) as Row | undefined;
  if (!row) throw new ApiError(404, "We have no booking with that reference.");
  return row;
}

function nightsTaken(
  db: DatabaseSync,
  checkIn: string,
  checkOut: string,
  ignoreId = "",
): boolean {
  return (
    db
      .prepare(
        "SELECT 1 FROM nights WHERE date >= ? AND date < ? AND booking_id <> ? LIMIT 1",
      )
      .get(checkIn, checkOut, ignoreId) !== undefined
  );
}

function takeNights(db: DatabaseSync, id: string, checkIn: string, checkOut: string) {
  const insert = db.prepare("INSERT INTO nights (date, booking_id) VALUES (?, ?)");
  const end = parseDay(checkOut)!;
  for (let day = parseDay(checkIn)!; day < end; day++) insert.run(formatDay(day), id);
}

function releaseNights(db: DatabaseSync, id: string) {
  db.prepare("DELETE FROM nights WHERE booking_id = ?").run(id);
}

/** Serves the waiting list, oldest first, as it stands at the instant `at`. */
function serveWaitingList(db: DatabaseSync, at: number) {
  const waiting = db
    .prepare("SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq")
    .all(formatDay(dayOfInstant(at))) as Row[];
  for (const row of waiting) {
    if (nightsTaken(db, row.check_in, row.check_out)) continue;
    db.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?").run(row.id);
    takeNights(db, row.id, row.check_in, row.check_out);
  }
}

/**
 * Expires every hold that has run out, one instant at a time and in order, serving
 * the waiting list after each. The result is the same whether this runs at the
 * exact moment or days later.
 */
function settle(db: DatabaseSync, now: number) {
  const nextExpiry = db.prepare(
    "SELECT hold_expires_at AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ? ORDER BY hold_expires_at LIMIT 1",
  );
  for (;;) {
    const next = nextExpiry.get(now) as { at: number } | undefined;
    if (!next) return;
    const due = db
      .prepare("SELECT id FROM bookings WHERE status = 'held' AND hold_expires_at = ?")
      .all(next.at) as { id: string }[];
    for (const { id } of due) {
      db.prepare(
        "UPDATE bookings SET status = 'expired', hold_expires_at = NULL WHERE id = ?",
      ).run(id);
      releaseNights(db, id);
    }
    serveWaitingList(db, next.at);
  }
}

/**
 * Runs `work` in one write transaction on up-to-date data. Everything here is
 * synchronous, so no other request can slip in between a check and its write.
 */
function transaction<T>(work: (db: DatabaseSync, now: number) => T): T {
  const db = openDatabase();
  db.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now();
    settle(db, now);
    db.exec("SAVEPOINT request");
    let result: T;
    try {
      result = work(db, now);
    } catch (error) {
      if (!isApiError(error)) throw error;
      // A refused request still keeps the expired holds that were settled.
      db.exec("ROLLBACK TO request");
      db.exec("COMMIT");
      throw error;
    }
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // already committed or rolled back: nothing left to undo
    }
    throw error;
  }
}

// ------------------------------------------------------------------- actions

export function availability(from: unknown, to: unknown): Night[] {
  const start = parseDateField(from, "from");
  const end = parseDateField(to, "to");
  if (end < start) throw new ApiError(400, "'to' cannot be before 'from'.");
  if (end - start > MAX_AVAILABILITY_DAYS) {
    throw new ApiError(400, `Please ask for at most ${MAX_AVAILABILITY_DAYS} nights at once.`);
  }
  return transaction((db) => {
    const taken = new Set(
      (
        db
          .prepare("SELECT date FROM nights WHERE date >= ? AND date < ?")
          .all(formatDay(start), formatDay(end)) as { date: string }[]
      ).map((row) => row.date),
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
  return transaction((db) =>
    (db.prepare("SELECT * FROM bookings ORDER BY seq").all() as Row[]).map(toBooking),
  );
}

export function getBooking(id: string): Booking {
  return transaction((db) => toBooking(findRow(db, id)));
}

export function createBooking(input: unknown): Booking {
  return transaction((db, now) => {
    const body = requireObject(input);
    const name = parseName(body.guestName);
    const stay = parseStay(body, now);
    const hold = parseFlag(body.hold, "hold");
    const waitlist = parseFlag(body.waitlist, "waitlist");
    if (hold && waitlist) {
      throw new ApiError(400, "Choose either hold or waitlist, not both.");
    }

    let status: Status = hold ? "held" : "confirmed";
    if (nightsTaken(db, stay.checkIn, stay.checkOut)) {
      if (!waitlist) {
        throw new ApiError(
          409,
          "At least one of those nights is already taken. Pick other dates or join the waiting list.",
        );
      }
      status = "waiting";
    }

    const id = randomUUID();
    db.prepare(
      `INSERT INTO bookings
         (id, guest_name, check_in, check_out, total_price, status, hold_expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      name,
      stay.checkIn,
      stay.checkOut,
      stay.nights * ROOM.pricePerNight,
      status,
      status === "held" ? now + holdMilliseconds() : null,
    );
    if (status !== "waiting") takeNights(db, id, stay.checkIn, stay.checkOut);
    return toBooking(findRow(db, id));
  });
}

export function confirmBooking(id: string): Booking {
  return transaction((db) => {
    const row = findRow(db, id);
    if (row.status === "held") {
      db.prepare(
        "UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE id = ?",
      ).run(id);
    } else if (row.status !== "confirmed") {
      const reason = {
        waiting: "This booking is still on the waiting list, so it cannot be confirmed yet.",
        cancelled: "This booking was cancelled.",
        expired: "This hold ran out. Please book the dates again.",
      }[row.status];
      throw new ApiError(409, reason);
    }
    return toBooking(findRow(db, id));
  });
}

export function moveBooking(id: string, input: unknown): Booking {
  return transaction((db, now) => {
    const row = findRow(db, id);
    const stay = parseStay(requireObject(input), now);
    if (row.status !== "confirmed") {
      throw new ApiError(409, "Only confirmed bookings can be moved to other dates.");
    }
    if (nightsTaken(db, stay.checkIn, stay.checkOut, id)) {
      throw new ApiError(
        409,
        "At least one of the new nights is already taken. Your booking is unchanged.",
      );
    }
    releaseNights(db, id);
    takeNights(db, id, stay.checkIn, stay.checkOut);
    db.prepare(
      "UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE id = ?",
    ).run(stay.checkIn, stay.checkOut, stay.nights * ROOM.pricePerNight, id);
    serveWaitingList(db, now);
    return toBooking(findRow(db, id));
  });
}

export function refundFor(totalPrice: number, daysUntilCheckIn: number): number {
  if (daysUntilCheckIn >= 7) return totalPrice;
  if (daysUntilCheckIn >= 2) return Math.floor(totalPrice / 2);
  return 0;
}

export function cancelBooking(id: string): Booking {
  return transaction((db, now) => {
    const row = findRow(db, id);
    if (row.status === "cancelled") return toBooking(row);
    if (row.status === "expired") {
      throw new ApiError(409, "This hold already ran out, so there is nothing to cancel.");
    }
    const refund =
      row.status === "confirmed"
        ? refundFor(row.total_price, parseDay(row.check_in)! - dayOfInstant(now))
        : 0;
    db.prepare(
      "UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE id = ?",
    ).run(refund, id);
    releaseNights(db, id);
    if (row.status !== "waiting") serveWaitingList(db, now);
    return toBooking(findRow(db, id));
  });
}
