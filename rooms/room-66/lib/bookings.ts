import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { dayOf, formatDay, parseDay } from "./dates";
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

/** Days are stored as whole days since 1970-01-01, times as epoch milliseconds. */
interface Row {
  seq: number;
  id: string;
  guest_name: string;
  check_in: number;
  check_out: number;
  total_price: number;
  status: Status;
  hold_expires_at: number | null;
  refund_amount: number;
}

export class BookingError extends Error {
  constructor(
    public readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

const MAX_NIGHTS = 30;
const MAX_NAME = 100;
const MAX_RANGE = 3660;

// ---------------------------------------------------------------- database

const store = globalThis as typeof globalThis & { __smallHoursDb?: DatabaseSync };

function db(): DatabaseSync {
  if (store.__smallHoursDb) return store.__smallHoursDb;

  const dir = path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "./data");
  mkdirSync(dir, { recursive: true });
  // Loaded this way so that the bundler leaves Node's built-in SQLite alone.
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const conn = new DatabaseSync(path.join(dir, "bookings.db"));
  conn.exec(`
    PRAGMA busy_timeout = 10000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA fullfsync = ON;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS bookings (
      seq             INTEGER PRIMARY KEY AUTOINCREMENT,
      id              TEXT NOT NULL UNIQUE,
      guest_name      TEXT NOT NULL,
      check_in        INTEGER NOT NULL,
      check_out       INTEGER NOT NULL CHECK (check_out > check_in),
      total_price     INTEGER NOT NULL,
      status          TEXT NOT NULL
                      CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
      hold_expires_at INTEGER CHECK ((status = 'held') = (hold_expires_at IS NOT NULL)),
      refund_amount   INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS bookings_holds ON bookings (hold_expires_at) WHERE status = 'held';
    CREATE INDEX IF NOT EXISTS bookings_waiting ON bookings (seq) WHERE status = 'waiting';

    -- One row per night that is taken. The primary key makes it impossible for
    -- two bookings to own the same night.
    CREATE TABLE IF NOT EXISTS nights (
      day        INTEGER PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings (id)
    );
    CREATE INDEX IF NOT EXISTS nights_booking ON nights (booking_id);
  `);
  store.__smallHoursDb = conn;
  return conn;
}

/**
 * Runs `work` in one write transaction. `now` is read once the write lock is
 * held, and everything that was due by then (expired holds, waiting list) is
 * applied first, so `work` always sees the true state at `now`.
 */
function transact<T>(work: (conn: DatabaseSync, now: number) => T): T {
  const conn = db();
  conn.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now();
    settleHolds(conn, now);
    // Refusals are thrown before any write, so rolling back loses at most the
    // settled holds, which the next request settles again identically.
    const result = work(conn, now);
    conn.exec("COMMIT");
    return result;
  } catch (error) {
    conn.exec("ROLLBACK");
    throw error;
  }
}

// ------------------------------------------------------------------- rules

/** Expires due holds in the order they ran out, serving the waiting list after each. */
function settleHolds(conn: DatabaseSync, now: number) {
  const next = conn.prepare(
    "SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?",
  );
  for (;;) {
    const { at } = next.get(now) as { at: number | null };
    if (at === null) return;
    conn
      .prepare(
        `DELETE FROM nights WHERE booking_id IN
           (SELECT id FROM bookings WHERE status = 'held' AND hold_expires_at = ?)`,
      )
      .run(at);
    conn
      .prepare(
        `UPDATE bookings SET status = 'expired', hold_expires_at = NULL
         WHERE status = 'held' AND hold_expires_at = ?`,
      )
      .run(at);
    serveWaitingList(conn, at);
  }
}

/** Confirms every waiting booking that fits, oldest first, as of the moment `at`. */
function serveWaitingList(conn: DatabaseSync, at: number) {
  const waiting = conn
    .prepare("SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq")
    .all(dayOf(at)) as unknown as Row[];
  for (const row of waiting) {
    if (!isFree(conn, row.check_in, row.check_out)) continue;
    conn.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?").run(row.id);
    takeNights(conn, row.id, row.check_in, row.check_out);
  }
}

function isFree(conn: DatabaseSync, from: number, to: number, except = "") {
  return !conn
    .prepare("SELECT 1 FROM nights WHERE day >= ? AND day < ? AND booking_id <> ? LIMIT 1")
    .get(from, to, except);
}

function takeNights(conn: DatabaseSync, id: string, from: number, to: number) {
  const insert = conn.prepare("INSERT INTO nights (day, booking_id) VALUES (?, ?)");
  for (let day = from; day < to; day++) insert.run(day, id);
}

const freeNights = (conn: DatabaseSync, id: string) =>
  conn.prepare("DELETE FROM nights WHERE booking_id = ?").run(id);

function find(conn: DatabaseSync, id: string): Row {
  const row = conn.prepare("SELECT * FROM bookings WHERE id = ?").get(id) as unknown as
    | Row
    | undefined;
  if (!row) throw new BookingError(404, "We could not find a booking with this reference.");
  return row;
}

const toBooking = (row: Row): Booking => ({
  id: row.id,
  guestName: row.guest_name,
  checkIn: formatDay(row.check_in),
  checkOut: formatDay(row.check_out),
  totalPrice: row.total_price,
  status: row.status,
  holdExpiresAt: row.hold_expires_at === null ? null : new Date(row.hold_expires_at).toISOString(),
  refundAmount: row.refund_amount,
});

function holdMs() {
  const raw = process.env.HOLD_SECONDS?.trim();
  const seconds = raw ? Number(raw) : NaN;
  return Math.round((Number.isFinite(seconds) && seconds >= 0 ? seconds : 600) * 1000);
}

// -------------------------------------------------------------- validation

type Body = Record<string, unknown>;

function parseStay(body: Body, now: number) {
  const checkIn = parseDay(body.checkIn);
  const checkOut = parseDay(body.checkOut);
  if (checkIn === null)
    throw new BookingError(400, "checkIn must be a real calendar date in the form YYYY-MM-DD.");
  if (checkOut === null)
    throw new BookingError(400, "checkOut must be a real calendar date in the form YYYY-MM-DD.");
  if (checkIn < dayOf(now)) throw new BookingError(400, "Check-in cannot be in the past.");
  const nights = checkOut - checkIn;
  if (nights < 1) throw new BookingError(400, "Check-out must be at least one night after check-in.");
  if (nights > MAX_NIGHTS)
    throw new BookingError(400, `A stay can be at most ${MAX_NIGHTS} nights long.`);
  return { checkIn, checkOut, totalPrice: nights * ROOM.pricePerNight };
}

function parseName(value: unknown) {
  if (typeof value !== "string") throw new BookingError(400, "Please tell us the guest's name.");
  const name = value.trim();
  const length = [...name].length;
  if (length < 1) throw new BookingError(400, "Please tell us the guest's name.");
  if (length > MAX_NAME)
    throw new BookingError(400, `The guest's name can be at most ${MAX_NAME} characters long.`);
  // NUL and broken surrogate pairs cannot be stored and returned unchanged.
  if (name.includes("\0") || /\p{Surrogate}/u.test(name))
    throw new BookingError(400, "The guest's name contains characters we cannot store.");
  return name;
}

function parseFlag(body: Body, key: "hold" | "waitlist") {
  const value = body[key];
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new BookingError(400, `${key} must be true or false.`);
  return value;
}

// -------------------------------------------------------------- operations

export function listBookings(): Booking[] {
  return transact((conn) =>
    (conn.prepare("SELECT * FROM bookings ORDER BY seq").all() as unknown as Row[]).map(toBooking),
  );
}

export function getBooking(id: string): Booking {
  return transact((conn) => toBooking(find(conn, id)));
}

export function getAvailability(fromText: string | null, toText: string | null) {
  const from = parseDay(fromText);
  const to = parseDay(toText);
  if (from === null || to === null)
    throw new BookingError(400, "from and to must be real calendar dates in the form YYYY-MM-DD.");
  if (to < from) throw new BookingError(400, "to must not be before from.");
  if (to - from > MAX_RANGE)
    throw new BookingError(400, `Please ask for at most ${MAX_RANGE} nights at a time.`);
  return transact((conn) => {
    const rows = conn
      .prepare("SELECT day FROM nights WHERE day >= ? AND day < ?")
      .all(from, to) as unknown as { day: number }[];
    const taken = new Set(rows.map((r) => r.day));
    return Array.from({ length: to - from }, (_, i) => ({
      date: formatDay(from + i),
      available: !taken.has(from + i),
    }));
  });
}

export function createBooking(body: Body): Booking {
  return transact((conn, now) => {
    const guestName = parseName(body.guestName);
    const hold = parseFlag(body, "hold");
    const waitlist = parseFlag(body, "waitlist");
    if (hold && waitlist)
      throw new BookingError(400, "Choose either a hold or the waiting list, not both.");
    const { checkIn, checkOut, totalPrice } = parseStay(body, now);

    const free = isFree(conn, checkIn, checkOut);
    if (!free && !waitlist)
      throw new BookingError(409, "Some of these nights are already taken. Try other dates or join the waiting list.");

    const id = randomUUID();
    const status: Status = !free ? "waiting" : hold ? "held" : "confirmed";
    conn
      .prepare(
        `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, guestName, checkIn, checkOut, totalPrice, status, status === "held" ? now + holdMs() : null);
    if (free) takeNights(conn, id, checkIn, checkOut);
    return toBooking(find(conn, id));
  });
}

export function confirmBooking(id: string): Booking {
  return transact((conn) => {
    const row = find(conn, id);
    if (row.status === "confirmed") return toBooking(row);
    if (row.status !== "held") {
      const reason = {
        waiting: "This booking is still on the waiting list, so it cannot be confirmed yet.",
        cancelled: "This booking was cancelled, so it cannot be confirmed.",
        expired: "This hold has run out. Please book again.",
      }[row.status];
      throw new BookingError(409, reason);
    }
    conn
      .prepare("UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE id = ?")
      .run(id);
    return toBooking(find(conn, id));
  });
}

export function moveBooking(id: string, readBody: () => Body): Booking {
  return transact((conn, now) => {
    const row = find(conn, id);
    const { checkIn, checkOut, totalPrice } = parseStay(readBody(), now);
    if (row.status !== "confirmed")
      throw new BookingError(409, `Only confirmed bookings can be moved, and this one is ${row.status}.`);
    if (!isFree(conn, checkIn, checkOut, id))
      throw new BookingError(409, "Some of the new nights are already taken. Your booking has not been changed.");
    freeNights(conn, id);
    takeNights(conn, id, checkIn, checkOut);
    conn
      .prepare("UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE id = ?")
      .run(checkIn, checkOut, totalPrice, id);
    serveWaitingList(conn, now);
    return toBooking(find(conn, id));
  });
}

export function cancelBooking(id: string): Booking {
  return transact((conn, now) => {
    const row = find(conn, id);
    if (row.status === "cancelled") return toBooking(row);
    if (row.status === "expired")
      throw new BookingError(409, "This hold has already run out, so there is nothing to cancel.");
    let refund = 0;
    if (row.status === "confirmed") {
      const days = row.check_in - dayOf(now);
      refund = days >= 7 ? row.total_price : days >= 2 ? Math.floor(row.total_price / 2) : 0;
    }
    conn
      .prepare(
        "UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE id = ?",
      )
      .run(refund, id);
    if (row.status !== "waiting") {
      freeNights(conn, id);
      serveWaitingList(conn, now);
    }
    return toBooking(find(conn, id));
  });
}
