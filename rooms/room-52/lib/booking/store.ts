// The booking engine. Deliberately one self-contained file with no relative
// imports, so the tests can load it directly with Node and drive the clock.
//
// Guarantees:
//  * Every operation runs in one BEGIN IMMEDIATE transaction, so two requests
//    can never interleave, not even from two processes on the same database.
//  * The `nights` table has the night as its primary key: the database itself
//    refuses to give one night to two bookings.
//  * Before anything else, every operation replays all hold expiries that are
//    due, one instant at a time and in order, each followed by a waiting-list
//    pass dated at that instant. The result is the same as if a timer had fired
//    at each exact holdExpiresAt, even if the app was off.
//  * synchronous=FULL: once a response is sent, the data is on disk.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomInt } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export type BookingStatus = "held" | "confirmed" | "waiting" | "cancelled" | "expired";

export interface Booking {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: BookingStatus;
  holdExpiresAt: string | null;
  refundAmount: number;
}

export interface Night {
  date: string;
  available: boolean;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export interface StoreOptions {
  dataDir: string;
  pricePerNight: number;
  /** How long a new hold lasts, in milliseconds. */
  holdMs: () => number;
  /** Injectable clock (milliseconds since the epoch). */
  now?: () => number;
}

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

const DAY_MS = 86_400_000;
const MAX_STAY_NIGHTS = 30;
/** Longest availability window one request may ask for (a hundred years). */
const MAX_RANGE_DAYS = 36_600;

// ───────────────────────────── calendar helpers ──────────────────────────────

/** Days since 1970-01-01 for a real `YYYY-MM-DD` date, or null. */
export function parseDay(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return Math.round(date.getTime() / DAY_MS);
}

export function formatDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** The UTC day number that a moment in time falls on. */
export function dayOf(ms: number): number {
  return Math.floor(ms / DAY_MS);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// ──────────────────────────────── validation ─────────────────────────────────

interface Stay {
  checkIn: string;
  checkOut: string;
  nights: number;
}

function readStay(body: Record<string, unknown>, today: number): Stay {
  if (body.checkIn === undefined || body.checkIn === null || body.checkIn === "") {
    throw new ApiError(400, "Please choose a check-in date (checkIn).");
  }
  if (body.checkOut === undefined || body.checkOut === null || body.checkOut === "") {
    throw new ApiError(400, "Please choose a check-out date (checkOut).");
  }
  const checkIn = parseDay(body.checkIn);
  if (checkIn === null) {
    throw new ApiError(400, "The check-in date must be a real date written as YYYY-MM-DD.");
  }
  const checkOut = parseDay(body.checkOut);
  if (checkOut === null) {
    throw new ApiError(400, "The check-out date must be a real date written as YYYY-MM-DD.");
  }
  if (checkIn < today) {
    throw new ApiError(400, `Check-in can't be in the past. Today is ${formatDay(today)} (UTC).`);
  }
  const nights = checkOut - checkIn;
  if (nights < 1) {
    throw new ApiError(400, "Check-out must be at least one day after check-in.");
  }
  if (nights > MAX_STAY_NIGHTS) {
    throw new ApiError(400, `A stay can be at most ${MAX_STAY_NIGHTS} nights.`);
  }
  return { checkIn: body.checkIn as string, checkOut: body.checkOut as string, nights };
}

function readFlag(body: Record<string, unknown>, key: "hold" | "waitlist"): boolean {
  const value = body[key];
  if (value === undefined) return false;
  if (typeof value !== "boolean") {
    throw new ApiError(400, `"${key}" must be true or false.`);
  }
  return value;
}

function readName(body: Record<string, unknown>): string {
  const value = body.guestName;
  const missing = "Please tell us the guest's name (guestName).";
  if (typeof value !== "string") throw new ApiError(400, missing);
  const name = value.trim();
  // Spaces, control and zero-width characters alone are not a name.
  if (!/[^\p{White_Space}\p{Cc}\p{Cf}]/u.test(name)) throw new ApiError(400, missing);
  if ([...name].length > 100) throw new ApiError(400, "The guest name can be at most 100 characters.");
  return name;
}

// ────────────────────────────────── store ────────────────────────────────────

export class BookingStore {
  private db: DatabaseSync;
  private price: number;
  private holdMs: () => number;
  private clock: () => number;

  constructor(options: StoreOptions) {
    mkdirSync(options.dataDir, { recursive: true });
    this.price = options.pricePerNight;
    this.holdMs = options.holdMs;
    this.clock = options.now ?? Date.now;
    this.db = new DatabaseSync(join(options.dataDir, "bookings.db"));
    this.db.exec("PRAGMA busy_timeout = 10000");
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA synchronous = FULL");
    this.db.exec("PRAGMA foreign_keys = ON");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS bookings (
        seq             INTEGER PRIMARY KEY AUTOINCREMENT,
        id              TEXT    NOT NULL UNIQUE,
        guest_name      TEXT    NOT NULL,
        check_in        TEXT    NOT NULL,
        check_out       TEXT    NOT NULL,
        total_price     INTEGER NOT NULL,
        status          TEXT    NOT NULL
                        CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
        hold_expires_at INTEGER,
        refund_amount   INTEGER NOT NULL DEFAULT 0,
        created_at      INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS nights (
        date       TEXT PRIMARY KEY,
        booking_id TEXT NOT NULL REFERENCES bookings(id)
      );
      CREATE INDEX IF NOT EXISTS nights_by_booking ON nights(booking_id);
      CREATE INDEX IF NOT EXISTS bookings_by_status ON bookings(status, hold_expires_at, seq);
    `);
  }

  close(): void {
    this.db.close();
  }

  // ── public operations ────────────────────────────────────────────────────

  availability(from: unknown, to: unknown): { nights: Night[] } {
    const first = parseDay(from);
    const end = parseDay(to);
    if (first === null || end === null) {
      throw new ApiError(400, "Please give both dates as real dates: ?from=YYYY-MM-DD&to=YYYY-MM-DD.");
    }
    if (end < first) throw new ApiError(400, "\"to\" can't be before \"from\".");
    if (end - first > MAX_RANGE_DAYS) {
      throw new ApiError(400, "That range is too long. Please ask for a hundred years or less.");
    }
    return this.run(() => {
      const rows = this.db
        .prepare("SELECT date FROM nights WHERE date >= ? AND date < ?")
        .all(from as string, to as string) as unknown as { date: string }[];
      const taken = new Set(rows.map((r) => r.date));
      const nights: Night[] = [];
      for (let day = first; day < end; day++) {
        const date = formatDay(day);
        nights.push({ date, available: !taken.has(date) });
      }
      return { nights };
    });
  }

  create(body: unknown): Booking {
    return this.run((now) => {
      if (!isPlainObject(body)) throw new ApiError(400, "The request body must be a JSON object.");
      const guestName = readName(body);
      const stay = readStay(body, dayOf(now));
      const hold = readFlag(body, "hold");
      const waitlist = readFlag(body, "waitlist");
      if (hold && waitlist) {
        throw new ApiError(400, "Choose either a hold or the waiting list, not both.");
      }

      let status: BookingStatus = hold ? "held" : "confirmed";
      if (!this.isFree(stay.checkIn, stay.checkOut)) {
        if (!waitlist) {
          throw new ApiError(409, "Sorry, at least one of those nights is already taken.");
        }
        status = "waiting";
      }

      const id = this.newId();
      const expires = status === "held" ? now + this.holdMs() : null;
      this.db
        .prepare(
          `INSERT INTO bookings
             (id, guest_name, check_in, check_out, total_price, status, hold_expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, guestName, stay.checkIn, stay.checkOut, stay.nights * this.price, status, expires, now);
      if (status !== "waiting") this.takeNights(id, stay.checkIn, stay.checkOut);
      return this.toBooking(this.requireRow(id));
    });
  }

  list(): { bookings: Booking[] } {
    return this.run(() => {
      const rows = this.db.prepare("SELECT * FROM bookings ORDER BY seq").all() as unknown as Row[];
      return { bookings: rows.map((r) => this.toBooking(r)) };
    });
  }

  get(id: string): Booking {
    return this.run(() => this.toBooking(this.requireRow(id)));
  }

  confirm(id: string): Booking {
    return this.run(() => {
      const row = this.requireRow(id);
      if (row.status === "confirmed") return this.toBooking(row);
      if (row.status !== "held") {
        const why: Record<string, string> = {
          waiting: "This stay is still on the waiting list, so there is nothing to confirm yet.",
          cancelled: "This booking was cancelled, so it can't be confirmed.",
          expired: "The hold ran out, so it can't be confirmed. Please make a new booking.",
        };
        throw new ApiError(409, why[row.status]);
      }
      this.db.prepare("UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE id = ?").run(id);
      return this.toBooking(this.requireRow(id));
    });
  }

  move(id: string, body: unknown): Booking {
    return this.run((now) => {
      const row = this.requireRow(id);
      if (!isPlainObject(body)) throw new ApiError(400, "The request body must be a JSON object.");
      const stay = readStay(body, dayOf(now));
      if (row.status !== "confirmed") {
        throw new ApiError(409, "Only a confirmed booking can be moved to new dates.");
      }
      // SPEC.md has no word on stays that have started. Without this, nights
      // already slept could be swapped for new ones, or moved far enough ahead
      // to be cancelled with a full refund.
      if (row.check_in < formatDay(dayOf(now))) {
        throw new ApiError(409, "This stay has already begun, so it can't be moved to other dates.");
      }
      if (!this.isFree(stay.checkIn, stay.checkOut, id)) {
        throw new ApiError(409, "Sorry, at least one of the new nights is taken. Your booking is unchanged.");
      }
      this.freeNights(id);
      this.takeNights(id, stay.checkIn, stay.checkOut);
      this.db
        .prepare("UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE id = ?")
        .run(stay.checkIn, stay.checkOut, stay.nights * this.price, id);
      this.serveWaitingList(dayOf(now), row.check_in, row.check_out);
      return this.toBooking(this.requireRow(id));
    });
  }

  cancel(id: string): Booking {
    return this.run((now) => {
      const row = this.requireRow(id);
      if (row.status === "cancelled") return this.toBooking(row);
      if (row.status === "expired") {
        throw new ApiError(409, "This hold has already expired, so there is nothing to cancel.");
      }
      let refund = 0;
      if (row.status === "confirmed") {
        const daysUntil = (parseDay(row.check_in) as number) - dayOf(now);
        if (daysUntil >= 7) refund = row.total_price;
        else if (daysUntil >= 2) refund = Math.floor(row.total_price / 2);
      }
      this.db
        .prepare("UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE id = ?")
        .run(refund, id);
      this.freeNights(id);
      this.serveWaitingList(dayOf(now), row.check_in, row.check_out);
      return this.toBooking(this.requireRow(id));
    });
  }

  // ── internals ────────────────────────────────────────────────────────────

  /**
   * Run one operation atomically. Due hold expiries are applied first and are
   * kept even when the operation itself is refused.
   */
  private run<T>(operation: (now: number) => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    let open = true;
    try {
      const now = this.clock();
      this.settle(now);
      this.db.exec("SAVEPOINT operation");
      try {
        const result = operation(now);
        this.db.exec("RELEASE operation");
        this.db.exec("COMMIT");
        open = false;
        return result;
      } catch (error) {
        if (error instanceof ApiError) {
          this.db.exec("ROLLBACK TO operation");
          this.db.exec("RELEASE operation");
          this.db.exec("COMMIT");
          open = false;
        }
        throw error;
      }
    } finally {
      if (open) {
        try {
          this.db.exec("ROLLBACK");
        } catch {
          // The transaction is already gone; nothing left to undo.
        }
      }
    }
  }

  /** Expire holds that are due, oldest instant first, serving the list after each. */
  private settle(now: number): void {
    const nextDue = this.db.prepare(
      "SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?",
    );
    for (;;) {
      const { at } = nextDue.get(now) as { at: number | null };
      if (at === null) return;
      const freed = this.db
        .prepare(
          `SELECT MIN(check_in) AS first, MAX(check_out) AS last FROM bookings
            WHERE status = 'held' AND hold_expires_at = ?`,
        )
        .get(at) as unknown as { first: string; last: string };
      this.db
        .prepare(
          `DELETE FROM nights WHERE booking_id IN
             (SELECT id FROM bookings WHERE status = 'held' AND hold_expires_at = ?)`,
        )
        .run(at);
      this.db
        .prepare(
          "UPDATE bookings SET status = 'expired', hold_expires_at = NULL WHERE status = 'held' AND hold_expires_at = ?",
        )
        .run(at);
      this.serveWaitingList(dayOf(at), freed.first, freed.last);
    }
  }

  /**
   * Confirm, oldest first, every waiting stay that now fits completely.
   * `from`–`to` covers the nights that just became free. A stay that wants none
   * of them did not fit before and cannot fit now, so it is not looked at.
   */
  private serveWaitingList(today: number, from: string, to: string): void {
    const waiting = this.db
      .prepare(
        `SELECT * FROM bookings
          WHERE status = 'waiting' AND check_in >= ? AND check_in < ? AND check_out > ?
          ORDER BY seq`,
      )
      .all(formatDay(today), to, from) as unknown as Row[];
    for (const row of waiting) {
      if (!this.isFree(row.check_in, row.check_out)) continue;
      this.db.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?").run(row.id);
      this.takeNights(row.id, row.check_in, row.check_out);
    }
  }

  private isFree(checkIn: string, checkOut: string, ignoreId = ""): boolean {
    const clash = this.db
      .prepare("SELECT 1 FROM nights WHERE date >= ? AND date < ? AND booking_id <> ? LIMIT 1")
      .get(checkIn, checkOut, ignoreId);
    return clash === undefined;
  }

  private takeNights(id: string, checkIn: string, checkOut: string): void {
    const insert = this.db.prepare("INSERT INTO nights (date, booking_id) VALUES (?, ?)");
    const end = parseDay(checkOut) as number;
    for (let day = parseDay(checkIn) as number; day < end; day++) insert.run(formatDay(day), id);
  }

  private freeNights(id: string): void {
    this.db.prepare("DELETE FROM nights WHERE booking_id = ?").run(id);
  }

  private requireRow(id: string): Row {
    const row = this.db.prepare("SELECT * FROM bookings WHERE id = ?").get(id) as unknown as Row | undefined;
    if (!row) throw new ApiError(404, "We couldn't find a booking with that code.");
    return row;
  }

  private newId(): string {
    // No 0/O or 1/I, so a guest can read a code aloud at the front desk.
    const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    const exists = this.db.prepare("SELECT 1 FROM bookings WHERE id = ?");
    for (;;) {
      let code = "SG-";
      for (let i = 0; i < 8; i++) code += alphabet[randomInt(alphabet.length)];
      if (!exists.get(code)) return code;
    }
  }

  private toBooking(row: Row): Booking {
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
}
