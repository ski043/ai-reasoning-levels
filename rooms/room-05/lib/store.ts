import { randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { addDays, daysBetween, isRealDate, nightsBetween, utcDate } from "./dates";
import { ROOM } from "./room";

/*
 * The booking system.
 *
 * Every request that can change something runs inside one `BEGIN IMMEDIATE`
 * SQLite transaction, so requests are strictly serialised, even across
 * processes. The first thing each transaction does is `settle()`: it replays
 * every hold that has run out, in the order they ran out, and hands freed
 * nights to the waiting list. Nothing can slip in between.
 *
 * The `nights` table holds one row per occupied night with the date as its
 * primary key: the database itself refuses to sell a night twice.
 */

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

export class BookingError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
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
const MAX_NAME = 100;
const MAX_AVAILABILITY_NIGHTS = 3660;

function holdMilliseconds(): number {
  const raw = process.env.HOLD_SECONDS?.trim();
  const seconds = raw ? Number(raw) : NaN;
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 600_000;
}

function open(): DatabaseSync {
  const dir = path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "./data");
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, "bookings.sqlite"));
  db.exec(`
    PRAGMA busy_timeout = 10000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA fullfsync = ON;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS bookings (
      seq             INTEGER PRIMARY KEY AUTOINCREMENT,
      id              TEXT NOT NULL UNIQUE,
      guest_name      TEXT NOT NULL,
      check_in        TEXT NOT NULL,
      check_out       TEXT NOT NULL CHECK (check_out > check_in),
      status          TEXT NOT NULL CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
      hold_expires_at INTEGER,
      refund_amount   INTEGER NOT NULL DEFAULT 0,
      created_at      INTEGER NOT NULL,
      CHECK ((status = 'held') = (hold_expires_at IS NOT NULL))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS nights (
      date        TEXT PRIMARY KEY,
      booking_seq INTEGER NOT NULL REFERENCES bookings(seq)
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS nights_by_booking ON nights(booking_seq);
    CREATE INDEX IF NOT EXISTS bookings_by_status ON bookings(status, hold_expires_at);
  `);
  return db;
}

// Next.js may load this module more than once in a process; share one handle.
const shared = globalThis as unknown as { __roomDb?: DatabaseSync };

export function database(): DatabaseSync {
  return (shared.__roomDb ??= open());
}

/** Runs `work` alone, with everything that was due before `now` already done. */
function transaction<T>(work: (db: DatabaseSync, now: number) => T): T {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    // Read the clock only once we own the database, so time never runs
    // backwards between one transaction and the next.
    const now = Date.now();
    settle(db, now);
    const result = work(db, now);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    // A refused request must still not undo expiries that were due; they are
    // derived from stored times, so the next request settles them identically.
    throw error;
  }
}

/** Brings the books up to date with every hold that ran out by `now`. */
function settle(db: DatabaseSync, now: number): void {
  const nextExpiry = db.prepare(
    "SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?",
  );
  for (;;) {
    const { at } = nextExpiry.get(now) as { at: number | null };
    if (at === null) return;
    // Holds that end in the same millisecond free their nights together.
    db.prepare(
      "DELETE FROM nights WHERE booking_seq IN (SELECT seq FROM bookings WHERE status = 'held' AND hold_expires_at = ?)",
    ).run(at);
    db.prepare(
      "UPDATE bookings SET status = 'expired', hold_expires_at = NULL WHERE status = 'held' AND hold_expires_at = ?",
    ).run(at);
    serveWaitingList(db, utcDate(at));
  }
}

/** Oldest first; anyone who does not fit yet keeps their place. */
function serveWaitingList(db: DatabaseSync, today: string): void {
  const waiting = db
    .prepare("SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq")
    .all(today) as unknown as Row[];
  for (const row of waiting) {
    if (!isFree(db, row.check_in, row.check_out)) continue;
    db.prepare("UPDATE bookings SET status = 'confirmed' WHERE seq = ?").run(row.seq);
    occupy(db, row.seq, row.check_in, row.check_out);
  }
}

function isFree(db: DatabaseSync, checkIn: string, checkOut: string, exceptSeq = -1): boolean {
  return !db
    .prepare("SELECT 1 FROM nights WHERE date >= ? AND date < ? AND booking_seq <> ? LIMIT 1")
    .get(checkIn, checkOut, exceptSeq);
}

function occupy(db: DatabaseSync, seq: number, checkIn: string, checkOut: string): void {
  const insert = db.prepare("INSERT INTO nights (date, booking_seq) VALUES (?, ?)");
  for (const night of nightsBetween(checkIn, checkOut)) insert.run(night, seq);
}

function vacate(db: DatabaseSync, seq: number): void {
  db.prepare("DELETE FROM nights WHERE booking_seq = ?").run(seq);
}

function find(db: DatabaseSync, id: string): Row {
  const row = db.prepare("SELECT * FROM bookings WHERE id = ?").get(id) as unknown as Row | undefined;
  if (!row) throw new BookingError(404, "We could not find a booking with that reference.");
  return row;
}

function toBooking(row: Row): Booking {
  return {
    id: row.id,
    guestName: row.guest_name,
    checkIn: row.check_in,
    checkOut: row.check_out,
    totalPrice: priceOf(row.check_in, row.check_out),
    status: row.status,
    holdExpiresAt: row.hold_expires_at === null ? null : new Date(row.hold_expires_at).toISOString(),
    refundAmount: row.refund_amount,
  };
}

function priceOf(checkIn: string, checkOut: string): number {
  return daysBetween(checkIn, checkOut) * ROOM.pricePerNight;
}

function newId(): string {
  const letters = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let code = "";
  for (let i = 0; i < 12; i++) code += letters[randomInt(letters.length)];
  return `TIDE-${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`;
}

/* ---------- validation ---------- */

function asObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new BookingError(400, "Please send the booking details as a JSON object.");
  }
  return body as Record<string, unknown>;
}

function readStay(body: Record<string, unknown>): { checkIn: string; checkOut: string } {
  const { checkIn, checkOut } = body;
  if (!isRealDate(checkIn)) throw new BookingError(400, "Check-in must be a real date, written as YYYY-MM-DD.");
  if (!isRealDate(checkOut)) throw new BookingError(400, "Check-out must be a real date, written as YYYY-MM-DD.");
  const nights = daysBetween(checkIn, checkOut);
  if (nights < 1) throw new BookingError(400, "Check-out must be at least one night after check-in.");
  if (nights > MAX_NIGHTS) throw new BookingError(400, `A stay can be at most ${MAX_NIGHTS} nights long.`);
  return { checkIn, checkOut };
}

function requireNotPast(checkIn: string, now: number): void {
  if (checkIn < utcDate(now)) throw new BookingError(400, "Check-in cannot be in the past.");
}

function readName(value: unknown): string {
  if (typeof value !== "string") throw new BookingError(400, "Please tell us the guest's name.");
  const name = value.trim();
  if (name.length === 0) throw new BookingError(400, "Please tell us the guest's name.");
  if ([...name].length > MAX_NAME) {
    throw new BookingError(400, `The guest's name can be at most ${MAX_NAME} characters long.`);
  }
  return name.toWellFormed();
}

function readFlag(body: Record<string, unknown>, key: "hold" | "waitlist"): boolean {
  const value = body[key];
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new BookingError(400, `"${key}" must be true or false.`);
  return value;
}

/* ---------- operations ---------- */

export function getAvailability(from: unknown, to: unknown): { date: string; available: boolean }[] {
  if (!isRealDate(from)) throw new BookingError(400, '"from" must be a real date, written as YYYY-MM-DD.');
  if (!isRealDate(to)) throw new BookingError(400, '"to" must be a real date, written as YYYY-MM-DD.');
  const length = daysBetween(from, to);
  if (length < 0) throw new BookingError(400, '"to" cannot be before "from".');
  if (length > MAX_AVAILABILITY_NIGHTS) {
    throw new BookingError(400, `Please ask for at most ${MAX_AVAILABILITY_NIGHTS} nights at a time.`);
  }
  return upToDate((db) => {
    const rows = db.prepare("SELECT date FROM nights WHERE date >= ? AND date < ?").all(from, to);
    const taken = new Set(rows.map((row) => row.date as string));
    return Array.from({ length }, (_, i) => {
      const date = addDays(from, i);
      return { date, available: !taken.has(date) };
    });
  });
}

export function listBookings(): Booking[] {
  return upToDate((db) => (db.prepare("SELECT * FROM bookings ORDER BY seq").all() as unknown as Row[]).map(toBooking));
}

export function getBooking(id: string): Booking {
  return upToDate((db) => toBooking(find(db, id)));
}

/** Reads skip the write lock unless a hold has just run out. */
function upToDate<T>(read: (db: DatabaseSync) => T): T {
  const db = database();
  const due = db
    .prepare("SELECT 1 FROM bookings WHERE status = 'held' AND hold_expires_at <= ? LIMIT 1")
    .get(Date.now());
  return due ? transaction(read) : read(db);
}

export function createBooking(input: unknown): Booking {
  const body = asObject(input);
  const guestName = readName(body.guestName);
  const { checkIn, checkOut } = readStay(body);
  const hold = readFlag(body, "hold");
  const waitlist = readFlag(body, "waitlist");
  if (hold && waitlist) {
    throw new BookingError(400, "Choose either a hold or the waiting list, not both.");
  }
  return transaction((db, now) => {
    requireNotPast(checkIn, now);
    const free = isFree(db, checkIn, checkOut);
    if (!free && !waitlist) {
      throw new BookingError(409, "Someone else already has at least one of those nights. You can join the waiting list.");
    }
    const status: Status = !free ? "waiting" : hold ? "held" : "confirmed";
    const id = newId();
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO bookings (id, guest_name, check_in, check_out, status, hold_expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, guestName, checkIn, checkOut, status, status === "held" ? now + holdMilliseconds() : null, now);
    if (status !== "waiting") occupy(db, Number(lastInsertRowid), checkIn, checkOut);
    return toBooking(find(db, id));
  });
}

export function confirmBooking(id: string): Booking {
  return transaction((db) => {
    const row = find(db, id);
    if (row.status === "confirmed") return toBooking(row);
    if (row.status !== "held") {
      const why = {
        waiting: "This booking is still on the waiting list. It is confirmed for you as soon as the nights are free.",
        cancelled: "This booking was cancelled and cannot be confirmed.",
        expired: "This hold has run out, so it can no longer be confirmed.",
      }[row.status];
      throw new BookingError(409, why);
    }
    db.prepare("UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE seq = ?").run(row.seq);
    return toBooking(find(db, id));
  });
}

export function moveBooking(id: string, input: unknown): Booking {
  const { checkIn, checkOut } = readStay(asObject(input));
  return transaction((db, now) => {
    requireNotPast(checkIn, now);
    const row = find(db, id);
    if (row.status !== "confirmed") {
      throw new BookingError(409, `Only confirmed bookings can be moved. This one is ${row.status}.`);
    }
    if (!isFree(db, checkIn, checkOut, row.seq)) {
      throw new BookingError(409, "Someone else already has at least one of those nights. Your booking has not changed.");
    }
    vacate(db, row.seq);
    occupy(db, row.seq, checkIn, checkOut);
    db.prepare("UPDATE bookings SET check_in = ?, check_out = ? WHERE seq = ?").run(checkIn, checkOut, row.seq);
    serveWaitingList(db, utcDate(now));
    return toBooking(find(db, id));
  });
}

export function cancelBooking(id: string): Booking {
  return transaction((db, now) => {
    const row = find(db, id);
    if (row.status === "cancelled") return toBooking(row);
    if (row.status === "expired") {
      throw new BookingError(409, "This hold has already run out, so there is nothing to cancel.");
    }
    const today = utcDate(now);
    const refund = row.status === "confirmed" ? refundFor(row, today) : 0;
    db.prepare(
      "UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE seq = ?",
    ).run(refund, row.seq);
    if (row.status !== "waiting") {
      vacate(db, row.seq);
      serveWaitingList(db, today);
    }
    return toBooking(find(db, id));
  });
}

function refundFor(row: Row, today: string): number {
  const total = priceOf(row.check_in, row.check_out);
  const days = daysBetween(today, row.check_in);
  if (days >= 7) return total;
  if (days >= 2) return Math.floor(total / 2);
  return 0;
}
