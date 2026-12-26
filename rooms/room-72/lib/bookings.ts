import "server-only";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { MAX_NAME, MAX_NIGHTS, ROOM } from "./hotel";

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

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const DAY = 86_400_000;

// ---------------------------------------------------------------- dates

/** Milliseconds at UTC midnight, or null if the string is not a real calendar date. */
function parseDate(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00.000Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value) return null;
  return ms;
}

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((parseDate(to)! - parseDate(from)!) / DAY);

function requireDate(value: unknown, field: string): string {
  if (value === undefined || value === null || value === "") throw new ApiError(400, `Please give a ${field} date.`);
  if (parseDate(value) === null) {
    throw new ApiError(400, `${field} must be a real date written as YYYY-MM-DD.`);
  }
  return value as string;
}

function requireStay(body: Record<string, unknown>, today: string) {
  const checkIn = requireDate(body.checkIn, "checkIn");
  const checkOut = requireDate(body.checkOut, "checkOut");
  if (checkIn < today) throw new ApiError(400, `Check-in cannot be in the past. The earliest is ${today}.`);
  const nights = daysBetween(checkIn, checkOut);
  if (nights < 1) throw new ApiError(400, "Check-out must be after check-in.");
  if (nights > MAX_NIGHTS) throw new ApiError(400, `A stay can be at most ${MAX_NIGHTS} nights.`);
  return { checkIn, checkOut, nights };
}

function holdMillis(): number {
  const raw = Number(process.env.HOLD_SECONDS);
  return (process.env.HOLD_SECONDS && Number.isFinite(raw) && raw >= 0 ? raw : 600) * 1000;
}

// ---------------------------------------------------------------- database

const globals = globalThis as unknown as { hotelDb?: DatabaseSync };

/** Opened on first use, never during `next build`. */
function db(): DatabaseSync {
  if (globals.hotelDb) return globals.hotelDb;
  const dir = path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.DATA_DIR || "data");
  mkdirSync(dir, { recursive: true });
  const conn = new DatabaseSync(path.join(dir, "hotel.db"));
  conn.exec(`
    PRAGMA busy_timeout = 10000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS bookings (
      seq             INTEGER PRIMARY KEY AUTOINCREMENT,
      id              TEXT    NOT NULL UNIQUE,
      guest_name      TEXT    NOT NULL,
      check_in        TEXT    NOT NULL,
      check_out       TEXT    NOT NULL,
      total_price     INTEGER NOT NULL,
      status          TEXT    NOT NULL CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
      hold_expires_at INTEGER,
      refund_amount   INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS bookings_status ON bookings (status, check_out, check_in);
  `);
  globals.hotelDb = conn;
  return conn;
}

const toBooking = (r: Row): Booking => ({
  id: r.id,
  guestName: r.guest_name,
  checkIn: r.check_in,
  checkOut: r.check_out,
  totalPrice: r.total_price,
  status: r.status,
  holdExpiresAt: r.status === "held" && r.hold_expires_at !== null ? new Date(r.hold_expires_at).toISOString() : null,
  refundAmount: r.refund_amount,
});

const find = (conn: DatabaseSync, id: string) =>
  conn.prepare("SELECT * FROM bookings WHERE id = ?").get(id) as unknown as Row | undefined;

function mustFind(conn: DatabaseSync, id: string): Row {
  const row = find(conn, id);
  if (!row) throw new ApiError(404, "We could not find a booking with that number.");
  return row;
}

/** True if a held or confirmed booking (other than `ignore`) takes up any night of the stay. */
function isTaken(conn: DatabaseSync, checkIn: string, checkOut: string, ignore = ""): boolean {
  return !!conn
    .prepare(
      "SELECT 1 FROM bookings WHERE status IN ('held','confirmed') AND check_in < ? AND check_out > ? AND id <> ? LIMIT 1",
    )
    .get(checkOut, checkIn, ignore);
}

/** Serve the waiting list, oldest first, as it stood on the day `today`. */
function serveWaitingList(conn: DatabaseSync, today: string) {
  const waiting = conn
    .prepare("SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq")
    .all(today) as unknown as Row[];
  for (const w of waiting) {
    if (!isTaken(conn, w.check_in, w.check_out)) {
      conn.prepare("UPDATE bookings SET status = 'confirmed' WHERE seq = ?").run(w.seq);
    }
  }
}

/**
 * Expire every hold that has run out, one expiry instant at a time, serving the
 * waiting list after each, so the result is the same as if we had been awake.
 */
function settle(conn: DatabaseSync, now: number) {
  const next = conn.prepare(
    "SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?",
  );
  for (;;) {
    const { at } = next.get(now) as unknown as { at: number | null };
    if (at === null) return;
    conn.prepare("UPDATE bookings SET status = 'expired' WHERE status = 'held' AND hold_expires_at = ?").run(at);
    serveWaitingList(conn, utcDay(at));
  }
}

/**
 * Every request runs inside one write transaction, so guests are handled one at
 * a time. Expired holds are settled first and stay settled even if `work` fails.
 */
function transaction<T>(work: (conn: DatabaseSync, now: number, today: string) => T): T {
  const conn = db();
  conn.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now();
    settle(conn, now);
    conn.exec("SAVEPOINT request");
    let result: T;
    try {
      result = work(conn, now, utcDay(now));
    } catch (error) {
      conn.exec("ROLLBACK TO request");
      conn.exec("COMMIT");
      throw error;
    }
    conn.exec("COMMIT");
    return result;
  } catch (error) {
    if (conn.isTransaction) conn.exec("ROLLBACK");
    throw error;
  }
}

// ---------------------------------------------------------------- operations

export function availability(from: unknown, to: unknown) {
  const start = requireDate(from, "from");
  const end = requireDate(to, "to");
  const count = daysBetween(start, end);
  if (count < 0) throw new ApiError(400, "“to” must not be before “from”.");
  if (count > 3660) throw new ApiError(400, "Please ask for at most ten years at a time.");
  return transaction((conn) => {
    const taken = conn
      .prepare(
        "SELECT check_in, check_out FROM bookings WHERE status IN ('held','confirmed') AND check_in < ? AND check_out > ?",
      )
      .all(end, start) as unknown as Pick<Row, "check_in" | "check_out">[];
    const first = parseDate(start)!;
    const nights = Array.from({ length: count }, (_, i) => {
      const date = utcDay(first + i * DAY);
      return { date, available: !taken.some((b) => b.check_in <= date && date < b.check_out) };
    });
    return { nights };
  });
}

export function listBookings() {
  return transaction((conn) => ({
    bookings: (conn.prepare("SELECT * FROM bookings ORDER BY seq").all() as unknown as Row[]).map(toBooking),
  }));
}

export function getBooking(id: string) {
  return transaction((conn) => toBooking(mustFind(conn, id)));
}

export function createBooking(body: Record<string, unknown>) {
  if (typeof body.guestName !== "string") throw new ApiError(400, "Please tell us the guest’s name.");
  const guestName = body.guestName.trim();
  const length = [...guestName].length;
  if (length < 1) throw new ApiError(400, "Please tell us the guest’s name.");
  if (length > MAX_NAME) throw new ApiError(400, `The name can be at most ${MAX_NAME} characters.`);
  for (const flag of ["hold", "waitlist"] as const) {
    if (body[flag] !== undefined && typeof body[flag] !== "boolean") {
      throw new ApiError(400, `“${flag}” must be true or false.`);
    }
  }
  const hold = body.hold === true;
  const waitlist = body.waitlist === true;
  if (hold && waitlist) throw new ApiError(400, "Choose either a hold or the waiting list, not both.");

  return transaction((conn, now, today) => {
    const { checkIn, checkOut, nights } = requireStay(body, today);
    const taken = isTaken(conn, checkIn, checkOut);
    if (taken && !waitlist) {
      throw new ApiError(409, "Some of those nights are already taken. Try other dates, or join the waiting list.");
    }
    const status: Status = taken ? "waiting" : hold ? "held" : "confirmed";
    const id = `TW-${randomBytes(9).toString("base64url")}`;
    conn
      .prepare(
        "INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at) VALUES (?,?,?,?,?,?,?)",
      )
      .run(id, guestName, checkIn, checkOut, nights * ROOM.pricePerNight, status, hold ? now + holdMillis() : null);
    // With HOLD_SECONDS=0 the hold is already over.
    settle(conn, now);
    return toBooking(find(conn, id)!);
  });
}

export function confirmBooking(id: string) {
  return transaction((conn) => {
    const row = mustFind(conn, id);
    if (row.status === "held") {
      conn.prepare("UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE seq = ?").run(row.seq);
    } else if (row.status === "expired") {
      throw new ApiError(409, "That hold has run out. Please make a new booking.");
    } else if (row.status === "cancelled") {
      throw new ApiError(409, "That booking was cancelled.");
    } else if (row.status === "waiting") {
      throw new ApiError(409, "You are still on the waiting list. We confirm it as soon as the nights are free.");
    }
    return toBooking(find(conn, id)!);
  });
}

export function moveBooking(id: string, body: () => Record<string, unknown>) {
  return transaction((conn, _now, today) => {
    const row = mustFind(conn, id);
    const { checkIn, checkOut, nights } = requireStay(body(), today);
    if (row.status !== "confirmed") throw new ApiError(409, "Only a confirmed booking can be moved.");
    if (isTaken(conn, checkIn, checkOut, id)) {
      throw new ApiError(409, "Some of the new nights are taken. Your booking is unchanged.");
    }
    conn
      .prepare("UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE seq = ?")
      .run(checkIn, checkOut, nights * ROOM.pricePerNight, row.seq);
    serveWaitingList(conn, today);
    return toBooking(find(conn, id)!);
  });
}

export function cancelBooking(id: string) {
  return transaction((conn, _now, today) => {
    const row = mustFind(conn, id);
    if (row.status === "cancelled") return toBooking(row);
    if (row.status === "expired") throw new ApiError(409, "That hold has already run out; there is nothing to cancel.");
    let refund = 0;
    if (row.status === "confirmed") {
      const days = daysBetween(today, row.check_in);
      refund = days >= 7 ? row.total_price : days >= 2 ? Math.floor(row.total_price / 2) : 0;
    }
    conn
      .prepare("UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE seq = ?")
      .run(refund, row.seq);
    serveWaitingList(conn, today);
    return toBooking(find(conn, id)!);
  });
}
