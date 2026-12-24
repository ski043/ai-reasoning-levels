import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const room = {
  name: "The Manta Suite",
  description:
    "A warm teak and brass retreat overlooking a luminous reef, where manta rays glide past the glass.",
  pricePerNight: 42000,
};

type Booking = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: "held" | "confirmed" | "waiting" | "expired" | "cancelled";
  holdExpiresAt: string | null;
  refundAmount: number;
};

type Input = Record<string, unknown>;

export class BookingError extends Error {
  status: number;

  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

const day = 86_400_000;
const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
const daysBetween = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / day;

function date(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith("0000") ||
    !Number.isFinite(Date.parse(value)) ||
    isoDay(Date.parse(value)) !== value
  ) {
    throw new BookingError(400, `Enter a valid ${label} date in YYYY-MM-DD format.`);
  }
  return value;
}

function stay(input: Input, now: number) {
  const checkIn = date(input.checkIn, "check-in");
  const checkOut = date(input.checkOut, "check-out");
  const nights = daysBetween(checkIn, checkOut);
  if (checkIn < isoDay(now)) {
    throw new BookingError(400, "Check-in must be today or later (UTC).");
  }
  if (nights < 1 || nights > 30) {
    throw new BookingError(400, "Choose a stay of 1 to 30 nights.");
  }
  return { checkIn, checkOut, totalPrice: nights * room.pricePerNight };
}

let connection: DatabaseSync | undefined;

function database() {
  if (connection) return connection;
  const dir = process.env.DATA_DIR || "./data";
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "bookings.sqlite"));
  db.exec(`
    PRAGMA busy_timeout = 10000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS bookings (
      sequence INTEGER PRIMARY KEY,
      id TEXT UNIQUE NOT NULL,
      guestName TEXT NOT NULL,
      checkIn TEXT NOT NULL,
      checkOut TEXT NOT NULL CHECK(checkOut > checkIn),
      totalPrice INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('held','confirmed','waiting','expired','cancelled')),
      holdExpiresAt TEXT,
      refundAmount INTEGER NOT NULL DEFAULT 0,
      CHECK((status = 'held') = (holdExpiresAt IS NOT NULL))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS occupied ON bookings(checkOut, checkIn)
      WHERE status IN ('held','confirmed');
    CREATE INDEX IF NOT EXISTS waiting ON bookings(sequence) WHERE status = 'waiting';
    CREATE INDEX IF NOT EXISTS expiry ON bookings(holdExpiresAt) WHERE status = 'held';
  `);
  connection = db;
  return db;
}

const fields = "id, guestName, checkIn, checkOut, totalPrice, status, holdExpiresAt, refundAmount";
const occupied = "status IN ('held','confirmed') AND checkOut > ? AND checkIn < ?";

function find(db: DatabaseSync, id: string): Booking {
  const result = db.prepare(`SELECT ${fields} FROM bookings WHERE id = ?`).get(id);
  if (!result) throw new BookingError(404, "We couldn't find a booking with that ID.");
  return result as Booking;
}

function promote(db: DatabaseSync, today: string) {
  // Check each candidate against the outcomes of earlier promotions in this transaction.
  const candidates = db
    .prepare(
      `
    SELECT id, checkIn, checkOut FROM bookings
    WHERE status = 'waiting' AND checkIn >= ? ORDER BY sequence
  `,
    )
    .all(today);
  const confirm = db.prepare(`
    UPDATE bookings SET status = 'confirmed'
    WHERE id = ? AND NOT EXISTS (SELECT 1 FROM bookings WHERE ${occupied})
  `);
  for (const candidate of candidates) {
    confirm.run(candidate.id, candidate.checkIn, candidate.checkOut);
  }
}

function expire(db: DatabaseSync, now: number) {
  // After downtime, release simultaneous holds together, replaying each instant in order.
  const expiries = db
    .prepare(
      `
    SELECT DISTINCT holdExpiresAt FROM bookings
    WHERE status = 'held' AND holdExpiresAt <= ? ORDER BY holdExpiresAt
  `,
    )
    .all(new Date(now).toISOString());
  for (const { holdExpiresAt } of expiries) {
    db.prepare(
      `
      UPDATE bookings SET status = 'expired', holdExpiresAt = NULL
      WHERE status = 'held' AND holdExpiresAt = ?
    `,
    ).run(holdExpiresAt);
    promote(db, (holdExpiresAt as string).slice(0, 10));
  }
}

// Acquire the writer lock before reading the clock or checking availability. No
// request, even in another process, can slip in between a release and promotion.
function transaction<T>(operation: (db: DatabaseSync, now: number) => T): T {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now();
    expire(db, now);
    const result = operation(db, now);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function listBookings() {
  return transaction((db) => ({
    bookings: db.prepare(`SELECT ${fields} FROM bookings ORDER BY sequence`).all(),
  }));
}

export function getBooking(id: string) {
  return transaction((db) => find(db, id));
}

export function createBooking(input: Input) {
  const guestName = typeof input.guestName === "string" ? input.guestName.trim() : "";
  if (!guestName || Array.from(guestName).length > 100) {
    throw new BookingError(400, "Enter a guest name of 1 to 100 characters.");
  }
  const { hold = false, waitlist = false } = input;
  if (typeof hold !== "boolean" || typeof waitlist !== "boolean") {
    throw new BookingError(400, "Hold and waitlist must be true or false.");
  }
  if (hold && waitlist) {
    throw new BookingError(400, "Choose either a hold or the waiting list.");
  }
  return transaction((db, now) => {
    const { checkIn, checkOut, totalPrice } = stay(input, now);
    const taken = db.prepare(`SELECT 1 FROM bookings WHERE ${occupied}`).get(checkIn, checkOut);
    if (taken && !waitlist) {
      throw new BookingError(409, "Those dates are taken. Choose other dates or join the waiting list.");
    }
    const id = randomUUID();
    const status = taken ? "waiting" : hold ? "held" : "confirmed";
    const seconds = Number(process.env.HOLD_SECONDS || 600);
    const holdExpiresAt = hold ? new Date(now + seconds * 1000).toISOString() : null;
    db.prepare(
      `
      INSERT INTO bookings (id, guestName, checkIn, checkOut, totalPrice, status, holdExpiresAt)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(id, guestName, checkIn, checkOut, totalPrice, status, holdExpiresAt);
    if (hold && seconds <= 0) expire(db, now);
    return find(db, id);
  });
}

export function confirmBooking(id: string) {
  return transaction((db) => {
    const booking = find(db, id);
    if (booking.status === "confirmed") return booking;
    if (booking.status !== "held") {
      throw new BookingError(409, "Only an active hold can be confirmed.");
    }
    db.prepare("UPDATE bookings SET status = 'confirmed', holdExpiresAt = NULL WHERE id = ?").run(id);
    return find(db, id);
  });
}

export function moveBooking(id: string, input: Input) {
  return transaction((db, now) => {
    const booking = find(db, id);
    const { checkIn, checkOut, totalPrice } = stay(input, now);
    if (booking.status !== "confirmed") {
      throw new BookingError(409, "Only a confirmed booking can be moved.");
    }
    if (db.prepare(`SELECT 1 FROM bookings WHERE ${occupied} AND id != ?`).get(checkIn, checkOut, id)) {
      throw new BookingError(409, "Those dates are taken. Your original stay is unchanged.");
    }
    db.prepare("UPDATE bookings SET checkIn = ?, checkOut = ?, totalPrice = ? WHERE id = ?").run(
      checkIn,
      checkOut,
      totalPrice,
      id,
    );
    promote(db, isoDay(now));
    return find(db, id);
  });
}

export function cancelBooking(id: string) {
  return transaction((db, now) => {
    const booking = find(db, id);
    if (booking.status === "cancelled") return booking;
    if (booking.status === "expired") throw new BookingError(409, "This hold has already expired.");
    const today = isoDay(now);
    const days = daysBetween(today, booking.checkIn);
    let refund = 0;
    if (booking.status === "confirmed" && days >= 2) {
      refund = days >= 7 ? booking.totalPrice : Math.floor(booking.totalPrice / 2);
    }
    db.prepare(
      `
      UPDATE bookings SET status = 'cancelled', holdExpiresAt = NULL, refundAmount = ? WHERE id = ?
    `,
    ).run(refund, id);
    if (booking.status !== "waiting") promote(db, today);
    return find(db, id);
  });
}

export function availability(params: URLSearchParams) {
  const from = date(params.get("from"), "start");
  const to = date(params.get("to"), "end");
  if (from >= to) throw new BookingError(400, "The end date must be after the start date.");
  const taken = transaction((db) =>
    db.prepare(`SELECT checkIn, checkOut FROM bookings WHERE ${occupied} ORDER BY checkIn`).all(from, to),
  ) as { checkIn: string; checkOut: string }[];

  // Stream the snapshot outside the lock. The API sets no limit on a calendar range.
  let cursor = Date.parse(from);
  const end = Date.parse(to);
  let index = 0;
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('{"nights":['));
    },
    pull(controller) {
      const chunk = [];
      for (let count = 0; cursor < end && count < 1024; count++, cursor += day) {
        const date = isoDay(cursor);
        if (taken[index]?.checkOut <= date) index++;
        const available = !taken[index] || date < taken[index].checkIn;
        chunk.push(JSON.stringify({ date, available }));
      }
      controller.enqueue(encoder.encode(chunk.join(",") + (cursor < end ? "," : "]}")));
      if (cursor >= end) controller.close();
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
