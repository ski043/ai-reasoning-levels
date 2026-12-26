import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export const ROOM = {
  name: "Room 71 · The Midnight Room",
  description:
    "A warm art-deco suite that keeps the last minute of the year. Fireplace, snow balcony over the city, a grandfather clock that knows when to strike, and one red button the staff pretend not to know about.",
  pricePerNight: 24000,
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

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const DAY = 86_400_000;
const COLS = "id, guestName, checkIn, checkOut, totalPrice, status, holdExpiresAt, refundAmount";

const globalStore = globalThis as unknown as { __roomDb?: DatabaseSync };

function db(): DatabaseSync {
  if (globalStore.__roomDb) return globalStore.__roomDb;
  const dir = resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || "./data");
  mkdirSync(dir, { recursive: true });
  const d = new DatabaseSync(join(dir, "bookings.sqlite"));
  d.exec("PRAGMA busy_timeout = 10000");
  d.exec("PRAGMA journal_mode = WAL");
  d.exec("PRAGMA synchronous = FULL");
  d.exec(`CREATE TABLE IF NOT EXISTS bookings (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    guestName TEXT NOT NULL,
    checkIn TEXT NOT NULL,
    checkOut TEXT NOT NULL,
    totalPrice INTEGER NOT NULL,
    status TEXT NOT NULL,
    holdExpiresAt TEXT,
    refundAmount INTEGER NOT NULL DEFAULT 0
  )`);
  d.exec("CREATE INDEX IF NOT EXISTS bookings_status ON bookings(status, checkIn)");
  globalStore.__roomDb = d;
  return d;
}

/* ---------- dates ---------- */

const todayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayNumber = (d: string) => Date.parse(d + "T00:00:00Z") / DAY;
const nightsBetween = (a: string, b: string) => dayNumber(b) - dayNumber(a);

export function isDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(v + "T00:00:00Z");
  return !Number.isNaN(t) && todayOf(t) === v;
}

function checkStay(checkIn: unknown, checkOut: unknown, now: number) {
  if (!isDate(checkIn)) throw new ApiError(400, "Check-in must be a real date written as YYYY-MM-DD.");
  if (!isDate(checkOut)) throw new ApiError(400, "Check-out must be a real date written as YYYY-MM-DD.");
  if (checkIn < todayOf(now)) throw new ApiError(400, "Check-in cannot be in the past.");
  const nights = nightsBetween(checkIn, checkOut);
  if (nights < 1) throw new ApiError(400, "Check-out must be at least one night after check-in.");
  if (nights > 30) throw new ApiError(400, "A stay can be at most 30 nights.");
  return { checkIn, checkOut, totalPrice: nights * ROOM.pricePerNight };
}

/* ---------- core rules (always called inside a transaction) ---------- */

function isFree(d: DatabaseSync, checkIn: string, checkOut: string, exceptId = ""): boolean {
  return !d
    .prepare(
      "SELECT 1 FROM bookings WHERE status IN ('held','confirmed') AND checkIn < ? AND checkOut > ? AND id <> ? LIMIT 1",
    )
    .get(checkOut, checkIn, exceptId);
}

function find(d: DatabaseSync, id: string): Booking | undefined {
  const row = d.prepare(`SELECT ${COLS} FROM bookings WHERE id = ?`).get(id);
  return row ? ({ ...row } as unknown as Booking) : undefined;
}

function mustFind(d: DatabaseSync, id: string): Booking {
  const b = find(d, id);
  if (!b) throw new ApiError(404, "We could not find that booking.");
  return b;
}

/** Serve the waiting list, oldest first, as of the given moment. */
function serveWaitlist(d: DatabaseSync, at: number) {
  const waiting = d
    .prepare("SELECT id, checkIn, checkOut FROM bookings WHERE status = 'waiting' AND checkIn >= ? ORDER BY seq")
    .all(todayOf(at)) as unknown as { id: string; checkIn: string; checkOut: string }[];
  for (const w of waiting) {
    if (isFree(d, w.checkIn, w.checkOut)) d.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?").run(w.id);
  }
}

/** Replay every hold that ran out, one expiry moment at a time, exactly when it happened. */
function settle(d: DatabaseSync, now: number) {
  const nowIso = new Date(now).toISOString();
  for (;;) {
    const next = d
      .prepare(
        "SELECT holdExpiresAt AS t FROM bookings WHERE status = 'held' AND holdExpiresAt <= ? ORDER BY holdExpiresAt LIMIT 1",
      )
      .get(nowIso) as { t: string } | undefined;
    if (!next) return;
    d.prepare("UPDATE bookings SET status = 'expired', holdExpiresAt = NULL WHERE status = 'held' AND holdExpiresAt = ?").run(
      next.t,
    );
    serveWaitlist(d, Date.parse(next.t));
  }
}

/**
 * Runs fn in one write transaction after bringing holds up to date. The work is
 * synchronous, so no other request can slip in between the check and the write.
 */
function transact<T>(fn: (d: DatabaseSync, now: number) => T): T {
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now();
    settle(d, now);
    // A rejected request must not undo the expiries settled above.
    d.exec("SAVEPOINT op");
    let result: T;
    try {
      result = fn(d, now);
    } catch (e) {
      d.exec("ROLLBACK TO op");
      d.exec("COMMIT");
      throw e;
    }
    d.exec("COMMIT");
    return result;
  } catch (e) {
    if (d.isTransaction) d.exec("ROLLBACK");
    throw e;
  }
}

function holdSeconds(): number {
  const n = Number(process.env.HOLD_SECONDS);
  return process.env.HOLD_SECONDS && Number.isFinite(n) && n >= 0 ? n : 600;
}

function asObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body))
    throw new ApiError(400, "The request body must be a JSON object.");
  return body as Record<string, unknown>;
}

/* ---------- operations ---------- */

export function availability(from: string | null, to: string | null) {
  if (!isDate(from) || !isDate(to)) throw new ApiError(400, "Both 'from' and 'to' must be real dates written as YYYY-MM-DD.");
  const count = nightsBetween(from, to);
  if (count < 0) throw new ApiError(400, "'to' cannot be before 'from'.");
  if (count > 3660) throw new ApiError(400, "Please ask for at most ten years at a time.");
  return transact((d) => {
    const taken = d
      .prepare("SELECT checkIn, checkOut FROM bookings WHERE status IN ('held','confirmed') AND checkIn < ? AND checkOut > ?")
      .all(to, from) as unknown as { checkIn: string; checkOut: string }[];
    const start = dayNumber(from);
    const nights = Array.from({ length: count }, (_, i) => {
      const date = todayOf((start + i) * DAY);
      return { date, available: !taken.some((b) => b.checkIn <= date && date < b.checkOut) };
    });
    return { nights };
  });
}

export function createBooking(body: unknown): Booking {
  const input = asObject(body);
  const { guestName, hold = false, waitlist = false } = input;
  if (typeof guestName !== "string") throw new ApiError(400, "Please tell us the guest's name.");
  const name = guestName.trim();
  const length = [...name].length;
  if (length < 1 || length > 100) throw new ApiError(400, "The guest name must be 1 to 100 characters long.");
  if (typeof hold !== "boolean" || typeof waitlist !== "boolean")
    throw new ApiError(400, "'hold' and 'waitlist' must be true or false.");
  if (hold && waitlist) throw new ApiError(400, "A booking cannot be both a hold and a waiting list place.");

  return transact((d, now) => {
    const stay = checkStay(input.checkIn, input.checkOut, now);
    const free = isFree(d, stay.checkIn, stay.checkOut);
    if (!free && !waitlist)
      throw new ApiError(409, "Sorry, at least one of those nights is already taken. You can join the waiting list instead.");
    const booking: Booking = {
      id: randomUUID(),
      guestName: name,
      ...stay,
      status: !free ? "waiting" : hold ? "held" : "confirmed",
      holdExpiresAt: free && hold ? new Date(now + holdSeconds() * 1000).toISOString() : null,
      refundAmount: 0,
    };
    d.prepare(`INSERT INTO bookings (${COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
      booking.id,
      booking.guestName,
      booking.checkIn,
      booking.checkOut,
      booking.totalPrice,
      booking.status,
      booking.holdExpiresAt,
      0,
    );
    // HOLD_SECONDS=0 expires at once, and the answer has to show it.
    settle(d, now);
    return find(d, booking.id)!;
  });
}

export function listBookings() {
  return transact((d) => ({
    bookings: d.prepare(`SELECT ${COLS} FROM bookings ORDER BY seq`).all().map((r) => ({ ...r })) as unknown as Booking[],
  }));
}

export function getBooking(id: string): Booking {
  return transact((d) => mustFind(d, id));
}

export function confirmBooking(id: string): Booking {
  return transact((d) => {
    const b = mustFind(d, id);
    if (b.status === "confirmed") return b;
    if (b.status !== "held") throw new ApiError(409, `This booking is ${b.status}, so it cannot be confirmed.`);
    d.prepare("UPDATE bookings SET status = 'confirmed', holdExpiresAt = NULL WHERE id = ?").run(id);
    return mustFind(d, id);
  });
}

export function moveBooking(id: string, body: unknown): Booking {
  return transact((d, now) => {
    const b = mustFind(d, id);
    const input = asObject(body);
    const stay = checkStay(input.checkIn, input.checkOut, now);
    if (b.status !== "confirmed") throw new ApiError(409, `Only confirmed bookings can be moved. This one is ${b.status}.`);
    if (!isFree(d, stay.checkIn, stay.checkOut, id))
      throw new ApiError(409, "Sorry, at least one of the new nights is already taken. Your booking is unchanged.");
    d.prepare("UPDATE bookings SET checkIn = ?, checkOut = ?, totalPrice = ? WHERE id = ?").run(
      stay.checkIn,
      stay.checkOut,
      stay.totalPrice,
      id,
    );
    serveWaitlist(d, now);
    return mustFind(d, id);
  });
}

export function cancelBooking(id: string): Booking {
  return transact((d, now) => {
    const b = mustFind(d, id);
    if (b.status === "cancelled") return b;
    if (b.status === "expired") throw new ApiError(409, "This hold has already expired, so there is nothing to cancel.");
    let refund = 0;
    if (b.status === "confirmed") {
      const days = nightsBetween(todayOf(now), b.checkIn);
      refund = days >= 7 ? b.totalPrice : days >= 2 ? Math.floor(b.totalPrice / 2) : 0;
    }
    d.prepare("UPDATE bookings SET status = 'cancelled', holdExpiresAt = NULL, refundAmount = ? WHERE id = ?").run(refund, id);
    if (b.status !== "waiting") serveWaitlist(d, now);
    return mustFind(d, id);
  });
}
