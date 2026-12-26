import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const room = {
  name: "Aurora Suite",
  description:
    "A private alpine retreat with a fireside lounge and a panoramic balcony beneath the northern lights.",
  pricePerNight: 48000,
};

type Input = Record<string, unknown>;
type Dates = { checkIn: string; checkOut: string };
type Booking = Dates & {
  id: string;
  guestName: string;
  totalPrice: number;
  status: "held" | "confirmed" | "waiting" | "cancelled" | "expired";
  holdExpiresAt: string | null;
  refundAmount: number;
};

export class BookingError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const DAY = 86_400_000;
const utcDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY;

function calendarDate(value: unknown, field: string): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith("0000") ||
    !Number.isFinite(Date.parse(value)) ||
    utcDate(Date.parse(value)) !== value
  ) {
    throw new BookingError(400, `Please enter a real date for ${field} in YYYY-MM-DD format.`);
  }
  return value;
}

function stay(input: Input, now: number) {
  const checkIn = calendarDate(input.checkIn, "check-in");
  const checkOut = calendarDate(input.checkOut, "check-out");
  const nights = daysBetween(checkIn, checkOut);
  if (checkIn < utcDate(now)) {
    throw new BookingError(400, "Check-in must be today or later.");
  }
  if (nights < 1 || nights > 30) {
    throw new BookingError(400, "Please choose a stay of 1 to 30 nights.");
  }
  return { checkIn, checkOut, totalPrice: nights * room.pricePerNight };
}

let connection: DatabaseSync | undefined;

function database() {
  if (connection) return connection;
  const directory = process.env.DATA_DIR || "./data";
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(join(directory, "aurora.sqlite"));
  // The primary key on occupied nights independently enforces single occupancy.
  db.exec(`
    PRAGMA busy_timeout = 15000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS bookings (
      sequence INTEGER PRIMARY KEY,
      id TEXT UNIQUE NOT NULL,
      guestName TEXT NOT NULL,
      checkIn TEXT NOT NULL,
      checkOut TEXT NOT NULL,
      totalPrice INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('held', 'confirmed', 'waiting', 'cancelled', 'expired')),
      holdExpiresAt TEXT,
      refundAmount INTEGER NOT NULL DEFAULT 0,
      CHECK ((status = 'held') = (holdExpiresAt IS NOT NULL))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS expiries ON bookings(holdExpiresAt) WHERE status = 'held';
    CREATE INDEX IF NOT EXISTS queue ON bookings(sequence) WHERE status = 'waiting';
    CREATE TABLE IF NOT EXISTS nights (
      date TEXT PRIMARY KEY,
      bookingId TEXT NOT NULL REFERENCES bookings(id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS stay_nights ON nights(bookingId);
  `);
  connection = db;
  return db;
}

const fields = "id, guestName, checkIn, checkOut, totalPrice, status, holdExpiresAt, refundAmount";

function byId(db: DatabaseSync, id: string): Booking {
  const booking = db.prepare(`SELECT ${fields} FROM bookings WHERE id = ?`).get(id);
  if (!booking) throw new BookingError(404, "We couldn't find that booking.");
  return booking as Booking;
}

function free(db: DatabaseSync, dates: Dates, ignoreId = "") {
  return !db
    .prepare("SELECT 1 FROM nights WHERE date >= ? AND date < ? AND bookingId <> ? LIMIT 1")
    .get(dates.checkIn, dates.checkOut, ignoreId);
}

function occupy(db: DatabaseSync, id: string, dates: Dates) {
  const assign = db.prepare("INSERT INTO nights (date, bookingId) VALUES (?, ?)");
  const end = Date.parse(dates.checkOut);
  for (let time = Date.parse(dates.checkIn); time < end; time += DAY) {
    assign.run(utcDate(time), id);
  }
}

function promote(db: DatabaseSync, today: string) {
  const queue = db
    .prepare(
      `
    SELECT id, checkIn, checkOut FROM bookings
    WHERE status = 'waiting' AND checkIn >= ? ORDER BY sequence
  `,
    )
    .all(today) as (Dates & { id: string })[];
  for (const guest of queue) {
    if (!free(db, guest)) continue;
    db.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?").run(guest.id);
    occupy(db, guest.id, guest);
  }
}

function expireHolds(db: DatabaseSync, now: number) {
  // After downtime, replay each distinct release time before moving to the next.
  // Two holds due at the same instant release their nights together.
  const events = db
    .prepare(
      `
    SELECT DISTINCT holdExpiresAt FROM bookings
    WHERE status = 'held' AND holdExpiresAt <= ? ORDER BY holdExpiresAt
  `,
    )
    .all(new Date(now).toISOString());
  for (const event of events) {
    const at = event.holdExpiresAt as string;
    db.prepare(
      `
      DELETE FROM nights WHERE bookingId IN
        (SELECT id FROM bookings WHERE status = 'held' AND holdExpiresAt = ?)
    `,
    ).run(at);
    db.prepare(
      `
      UPDATE bookings SET status = 'expired', holdExpiresAt = NULL
      WHERE status = 'held' AND holdExpiresAt = ?
    `,
    ).run(at);
    promote(db, at.slice(0, 10));
  }
}

// All reads can observe a deadline. Serialize them with writes, including in
// other processes, and take the time only after acquiring the write lock.
function transaction<T>(operation: (db: DatabaseSync, now: number) => T): T {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now();
    expireHolds(db, now);
    db.exec("SAVEPOINT request");
    const result = operation(db, now);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    // A rejected guest request should never undo a hold that already expired.
    if (error instanceof BookingError) db.exec("ROLLBACK TO request; COMMIT");
    else db.exec("ROLLBACK");
    throw error;
  }
}

export function availability(query: URLSearchParams) {
  const from = calendarDate(query.get("from"), "the start of your search");
  const to = calendarDate(query.get("to"), "the end of your search");
  if (from >= to) throw new BookingError(400, "The end date must be after the start date.");
  const taken = transaction(
    (db) =>
      new Set(
        db
          .prepare("SELECT date FROM nights WHERE date >= ? AND date < ?")
          .all(from, to)
          .map((row) => row.date),
      ),
  );
  const nights = [];
  const end = Date.parse(to);
  for (let time = Date.parse(from); time < end; time += DAY) {
    const date = utcDate(time);
    nights.push({ date, available: !taken.has(date) });
  }
  return { nights };
}

export function listBookings() {
  return transaction((db) => ({
    bookings: db.prepare(`SELECT ${fields} FROM bookings ORDER BY sequence`).all() as Booking[],
  }));
}

export function getBooking(id: string) {
  return transaction((db) => byId(db, id));
}

export function createBooking(input: Input) {
  const guestName = typeof input.guestName === "string" ? input.guestName.trim() : "";
  if (!guestName || Array.from(guestName).length > 100) {
    throw new BookingError(400, "Please enter a guest name of 1 to 100 characters.");
  }
  const { hold = false, waitlist = false } = input;
  if (typeof hold !== "boolean" || typeof waitlist !== "boolean") {
    throw new BookingError(400, "The hold and waitlist options must be true or false.");
  }
  if (hold && waitlist) {
    throw new BookingError(400, "Please choose either a hold or the waiting list.");
  }

  return transaction((db, now) => {
    const dates = stay(input, now);
    const available = free(db, dates);
    if (!available && !waitlist) {
      throw new BookingError(409, "Those nights are taken. Choose new dates or join the waiting list.");
    }
    const id = randomUUID();
    const status = !available ? "waiting" : hold ? "held" : "confirmed";
    const expires = hold ? new Date(now + Number(process.env.HOLD_SECONDS ?? 600) * 1000).toISOString() : null;
    db.prepare(
      `
      INSERT INTO bookings (id, guestName, checkIn, checkOut, totalPrice, status, holdExpiresAt)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(id, guestName, dates.checkIn, dates.checkOut, dates.totalPrice, status, expires);
    if (available) occupy(db, id, dates);
    return byId(db, id);
  });
}

export function confirmBooking(id: string) {
  return transaction((db) => {
    const booking = byId(db, id);
    if (booking.status === "confirmed") return booking;
    if (booking.status !== "held") {
      throw new BookingError(409, "Only an active hold can be confirmed.");
    }
    db.prepare("UPDATE bookings SET status = 'confirmed', holdExpiresAt = NULL WHERE id = ?").run(id);
    return byId(db, id);
  });
}

export function moveBooking(id: string, input: Input) {
  return transaction((db, now) => {
    const booking = byId(db, id);
    const dates = stay(input, now);
    if (booking.status !== "confirmed") {
      throw new BookingError(409, "Only a confirmed booking can be moved.");
    }
    if (!free(db, dates, id)) {
      throw new BookingError(409, "Those nights are taken. Your booking hasn't changed.");
    }
    db.prepare("DELETE FROM nights WHERE bookingId = ?").run(id);
    db.prepare("UPDATE bookings SET checkIn = ?, checkOut = ?, totalPrice = ? WHERE id = ?").run(
      dates.checkIn,
      dates.checkOut,
      dates.totalPrice,
      id,
    );
    occupy(db, id, dates);
    promote(db, utcDate(now));
    return byId(db, id);
  });
}

export function cancelBooking(id: string) {
  return transaction((db, now) => {
    const booking = byId(db, id);
    if (booking.status === "cancelled") return booking;
    if (booking.status === "expired") {
      throw new BookingError(409, "This hold has already expired.");
    }
    const days = daysBetween(utcDate(now), booking.checkIn);
    const paid = booking.status === "confirmed" ? booking.totalPrice : 0;
    const refund = days >= 7 ? paid : days >= 2 ? Math.floor(paid / 2) : 0;
    db.prepare(
      `
      UPDATE bookings SET status = 'cancelled', holdExpiresAt = NULL, refundAmount = ? WHERE id = ?
    `,
    ).run(refund, id);
    if (booking.status !== "waiting") {
      db.prepare("DELETE FROM nights WHERE bookingId = ?").run(id);
      promote(db, utcDate(now));
    }
    return byId(db, id);
  });
}
