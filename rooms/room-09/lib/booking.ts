import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const ROOM = {
  name: "Room 9 — The Lantern Deep",
  description:
    "A brass-and-velvet suite 3,800 metres below the sea. One enormous round window, a bed under a scallop shell, and a Night Porter who is very large. Turn the lamps off to see who is outside.",
  pricePerNight: 42000,
};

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

export interface Result {
  status: number;
  body: unknown;
}

const DAY = 86_400_000;
const MAX_AVAILABILITY_NIGHTS = 3660;

function holdSeconds(): number {
  const n = Number(process.env.HOLD_SECONDS);
  return process.env.HOLD_SECONDS && Number.isFinite(n) && n >= 0 ? n : 600;
}

// ---------- database ----------

const globals = globalThis as unknown as { __room9db?: DatabaseSync };

function db(): DatabaseSync {
  if (globals.__room9db) return globals.__room9db;
  const dir = path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.DATA_DIR || "data");
  fs.mkdirSync(dir, { recursive: true });
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const d = new DatabaseSync(path.join(dir, "bookings.sqlite"));
  d.exec(`
    PRAGMA busy_timeout = 10000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS bookings (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      guestName TEXT NOT NULL,
      checkIn TEXT NOT NULL,
      checkOut TEXT NOT NULL,
      totalPrice INTEGER NOT NULL,
      status TEXT NOT NULL,
      holdExpiresAt TEXT,
      refundAmount INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS bookings_status ON bookings(status, checkIn);
  `);
  globals.__room9db = d;
  return d;
}

/**
 * Every operation runs inside one write transaction, after expired holds have
 * been settled. The work is synchronous, so requests cannot interleave; the
 * IMMEDIATE lock also protects against a second process on the same DATA_DIR.
 * Operations report errors by returning them (never after writing), so that the
 * settlement is kept even when the request itself is refused.
 */
function transact(work: (now: number) => Result): Result {
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now();
    settle(now);
    const result = work(now);
    d.exec("COMMIT");
    return result;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

// ---------- helpers ----------

const dayString = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayNumber = (s: string) => Date.parse(`${s}T00:00:00Z`) / DAY;

function isDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && dayString(t) === v;
}

const error = (status: number, message: string): Result => ({ status, body: { error: message } });
const notFound = () => error(404, "We could not find that booking.");

function toBooking(row: Record<string, unknown>): Booking {
  return {
    id: row.id as string,
    guestName: row.guestName as string,
    checkIn: row.checkIn as string,
    checkOut: row.checkOut as string,
    totalPrice: Number(row.totalPrice),
    status: row.status as Status,
    holdExpiresAt: (row.holdExpiresAt as string | null) ?? null,
    refundAmount: Number(row.refundAmount),
  };
}

function find(id: string): Booking | null {
  const row = db().prepare("SELECT * FROM bookings WHERE id = ?").get(id);
  return row ? toBooking(row) : null;
}

/** True when a held or confirmed booking (other than `except`) takes any night. */
function taken(checkIn: string, checkOut: string, except = ""): boolean {
  return !!db()
    .prepare(
      "SELECT 1 FROM bookings WHERE status IN ('held','confirmed') AND checkIn < ? AND checkOut > ? AND id <> ? LIMIT 1",
    )
    .get(checkOut, checkIn, except);
}

/** Serve the waiting list, oldest first, as of the moment `at`. */
function promote(at: number) {
  const d = db();
  const waiting = d
    .prepare("SELECT * FROM bookings WHERE status = 'waiting' AND checkIn >= ? ORDER BY seq")
    .all(dayString(at))
    .map(toBooking);
  const confirm = d.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?");
  for (const w of waiting) if (!taken(w.checkIn, w.checkOut)) confirm.run(w.id);
}

/** Expire holds one moment at a time, serving the waiting list after each. */
function settle(now: number) {
  const d = db();
  const next = d.prepare(
    "SELECT MIN(holdExpiresAt) AS t FROM bookings WHERE status = 'held' AND holdExpiresAt <= ?",
  );
  const expire = d.prepare(
    "UPDATE bookings SET status = 'expired', holdExpiresAt = NULL WHERE status = 'held' AND holdExpiresAt = ?",
  );
  const limit = new Date(now).toISOString();
  for (;;) {
    const t = next.get(limit)?.t as string | null | undefined;
    if (!t) return;
    expire.run(t);
    promote(Date.parse(t));
  }
}

// ---------- validation ----------

function stay(body: Record<string, unknown>, now: number): { checkIn: string; checkOut: string; nights: number } | string {
  const { checkIn, checkOut } = body;
  if (!isDate(checkIn)) return "Check-in must be a real date written as YYYY-MM-DD.";
  if (!isDate(checkOut)) return "Check-out must be a real date written as YYYY-MM-DD.";
  if (checkIn < dayString(now)) return "Check-in cannot be in the past.";
  const nights = dayNumber(checkOut) - dayNumber(checkIn);
  if (nights < 1) return "Check-out must be at least one night after check-in.";
  if (nights > 30) return "A stay can be at most 30 nights.";
  return { checkIn, checkOut, nights };
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const BAD_BODY = "The request body must be a JSON object.";

// ---------- operations ----------

export function availability(from: unknown, to: unknown): Result {
  if (!isDate(from) || !isDate(to)) return error(400, "Give 'from' and 'to' as real dates written YYYY-MM-DD.");
  const start = dayNumber(from);
  const count = dayNumber(to) - start;
  if (count < 0) return error(400, "'to' cannot be before 'from'.");
  if (count > MAX_AVAILABILITY_NIGHTS) return error(400, "That range is too long. Ask for at most ten years.");
  return transact(() => {
    const rows = db()
      .prepare("SELECT checkIn, checkOut FROM bookings WHERE status IN ('held','confirmed') AND checkIn < ? AND checkOut > ?")
      .all(to, from) as { checkIn: string; checkOut: string }[];
    const busy = new Set<number>();
    for (const r of rows) {
      const end = Math.min(dayNumber(r.checkOut), start + count);
      for (let n = Math.max(dayNumber(r.checkIn), start); n < end; n++) busy.add(n);
    }
    const nights = Array.from({ length: count }, (_, i) => ({
      date: dayString((start + i) * DAY),
      available: !busy.has(start + i),
    }));
    return { status: 200, body: { nights } };
  });
}

export function list(): Result {
  return transact(() => ({
    status: 200,
    body: { bookings: db().prepare("SELECT * FROM bookings ORDER BY seq").all().map(toBooking) },
  }));
}

export function get(id: string): Result {
  return transact(() => {
    const b = find(id);
    return b ? { status: 200, body: b } : notFound();
  });
}

export function create(body: unknown): Result {
  return transact((now) => {
    if (!isObject(body)) return error(400, BAD_BODY);
    const name = typeof body.guestName === "string" ? body.guestName.trim() : "";
    const length = [...name].length;
    if (length < 1 || length > 100) return error(400, "Please give a guest name of 1 to 100 characters.");
    for (const k of ["hold", "waitlist"]) {
      if (body[k] !== undefined && typeof body[k] !== "boolean") return error(400, `'${k}' must be true or false.`);
    }
    const hold = body.hold === true;
    const waitlist = body.waitlist === true;
    if (hold && waitlist) return error(400, "You cannot hold a room and join the waiting list at the same time.");
    const s = stay(body, now);
    if (typeof s === "string") return error(400, s);
    const busy = taken(s.checkIn, s.checkOut);
    if (busy && !waitlist) return error(409, "Sorry, at least one of those nights is already taken.");
    const booking: Booking = {
      id: crypto.randomUUID(),
      guestName: name,
      checkIn: s.checkIn,
      checkOut: s.checkOut,
      totalPrice: s.nights * ROOM.pricePerNight,
      status: busy ? "waiting" : hold ? "held" : "confirmed",
      holdExpiresAt: hold && !busy ? new Date(now + holdSeconds() * 1000).toISOString() : null,
      refundAmount: 0,
    };
    db()
      .prepare(
        "INSERT INTO bookings (id, guestName, checkIn, checkOut, totalPrice, status, holdExpiresAt, refundAmount) VALUES (?,?,?,?,?,?,?,?)",
      )
      .run(
        booking.id,
        booking.guestName,
        booking.checkIn,
        booking.checkOut,
        booking.totalPrice,
        booking.status,
        booking.holdExpiresAt,
        booking.refundAmount,
      );
    // A hold of zero seconds runs out immediately.
    settle(now);
    return { status: 201, body: find(booking.id) };
  });
}

export function confirm(id: string): Result {
  return transact(() => {
    const b = find(id);
    if (!b) return notFound();
    if (b.status === "confirmed") return { status: 200, body: b };
    if (b.status !== "held") {
      return error(409, b.status === "expired" ? "That hold has run out." : `A ${b.status} booking cannot be confirmed.`);
    }
    db().prepare("UPDATE bookings SET status = 'confirmed', holdExpiresAt = NULL WHERE id = ?").run(id);
    return { status: 200, body: find(id) };
  });
}

export function move(id: string, body: unknown): Result {
  return transact((now) => {
    const b = find(id);
    if (!b) return notFound();
    if (!isObject(body)) return error(400, BAD_BODY);
    const s = stay(body, now);
    if (typeof s === "string") return error(400, s);
    if (b.status !== "confirmed") return error(409, "Only a confirmed booking can be moved to new dates.");
    if (taken(s.checkIn, s.checkOut, id)) return error(409, "Sorry, at least one of the new nights is already taken.");
    db()
      .prepare("UPDATE bookings SET checkIn = ?, checkOut = ?, totalPrice = ? WHERE id = ?")
      .run(s.checkIn, s.checkOut, s.nights * ROOM.pricePerNight, id);
    promote(now);
    return { status: 200, body: find(id) };
  });
}

export function cancel(id: string): Result {
  return transact((now) => {
    const b = find(id);
    if (!b) return notFound();
    if (b.status === "cancelled") return { status: 200, body: b };
    if (b.status === "expired") return error(409, "That hold has already run out, so there is nothing to cancel.");
    let refund = 0;
    if (b.status === "confirmed") {
      const days = dayNumber(b.checkIn) - dayNumber(dayString(now));
      if (days >= 7) refund = b.totalPrice;
      else if (days >= 2) refund = Math.floor(b.totalPrice / 2);
    }
    db()
      .prepare("UPDATE bookings SET status = 'cancelled', holdExpiresAt = NULL, refundAmount = ? WHERE id = ?")
      .run(refund, id);
    promote(now);
    return { status: 200, body: find(id) };
  });
}
