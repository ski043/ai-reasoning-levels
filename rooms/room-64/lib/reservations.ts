import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { DAY, isoDay, nightCount, refund, room, type Booking, type Night, type Status } from "./contracts";

type Stay = Pick<Booking, "checkIn" | "checkOut">;
type Row = Omit<Booking, "holdExpiresAt"> & { expires: number | null };
type Input = Record<string, unknown>;
type Result = { data: unknown; code?: number } | Response;

const error = (message: string, code = 400) => ({ data: { error: message }, code });
const missing = () => error("We couldn't find a stay with that booking ID.", 404);
const taken = () => error("One or more nights are taken. Choose new dates or join the waiting list.", 409);
const fields = "id, guestName, checkIn, checkOut, totalPrice, status, expires, refundAmount";

function format({ expires, ...row }: Row): Booking {
  return { ...row, holdExpiresAt: expires === null ? null : new Date(expires).toISOString() };
}

function validDate(date: unknown): date is string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000")) return false;
  const ms = Date.parse(date);
  return Number.isFinite(ms) && isoDay(ms) === date;
}

function dates(input: Input, now: number): Stay | string {
  const { checkIn, checkOut } = input;
  if (!validDate(checkIn) || !validDate(checkOut))
    return "Enter real check-in and check-out dates in YYYY-MM-DD format.";
  if (checkIn < isoDay(now)) return "Check-in must be today or later (UTC).";
  const length = nightCount(checkIn, checkOut);
  if (length < 1 || length > 30) return "Choose a stay of 1 to 30 nights.";
  return { checkIn, checkOut };
}

export async function readBody(request: Request): Promise<Input | null> {
  try {
    const data = await request.json();
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

async function openDatabase() {
  const folder = process.env.DATA_DIR || join(process.cwd(), "data");
  mkdirSync(folder, { recursive: true });
  const db = new DatabaseSync(join(folder, "reservations.sqlite"));
  try {
    db.exec("PRAGMA busy_timeout = 10000");
    // Two processes can both read the initial journal mode and race to change
    // it. SQLite may skip its busy handler during this lock upgrade. Retry
    // before opening a transaction, so a guest's mutation is never replayed.
    const deadline = Date.now() + 10_000;
    for (let pause = 5; ; pause = Math.min(100, pause * 2)) {
      try {
        db.exec("PRAGMA journal_mode = WAL");
        break;
      } catch (e) {
        const code = (e as { errcode?: number }).errcode ?? 0;
        if ((code & 255) !== 5 || Date.now() >= deadline) throw e;
        await delay(pause);
      }
    }
    db.exec(`
    PRAGMA synchronous = FULL;
    BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS bookings (
      seq INTEGER PRIMARY KEY,
      id TEXT NOT NULL UNIQUE,
      guestName TEXT NOT NULL,
      checkIn TEXT NOT NULL,
      checkOut TEXT NOT NULL CHECK (checkOut > checkIn),
      totalPrice INTEGER NOT NULL CHECK (totalPrice > 0),
      status TEXT NOT NULL CHECK (status IN ('held','confirmed','cancelled','waiting','expired')),
      expires INTEGER,
      refundAmount INTEGER NOT NULL DEFAULT 0,
      CHECK ((status = 'held') = (expires IS NOT NULL))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS occupied ON bookings (checkOut, checkIn) WHERE status IN ('held','confirmed');
    CREATE INDEX IF NOT EXISTS queue ON bookings (seq) WHERE status = 'waiting';
    CREATE INDEX IF NOT EXISTS deadlines ON bookings (expires) WHERE status = 'held';
    COMMIT;
    `);
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}

let connection: Promise<DatabaseSync> | undefined;

const conflictSQL = `SELECT 1 FROM bookings WHERE status IN ('held','confirmed')
  AND checkOut > ? AND checkIn < ? AND id <> ? LIMIT 1`;

function conflicts(db: DatabaseSync, stay: Stay, except = "") {
  return !!db.prepare(conflictSQL).get(stay.checkIn, stay.checkOut, except);
}

function promote(db: DatabaseSync, now: number) {
  // Materialize the queue before updating its index. Later guests see all earlier promotions.
  const queue = db
    .prepare(
      `SELECT id, checkIn, checkOut FROM bookings
    WHERE status = 'waiting' AND checkIn >= ? ORDER BY seq`
    )
    .all(isoDay(now)) as (Stay & { id: string })[];
  if (!queue.length) return;
  const book = db.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?");
  const occupied = db.prepare(conflictSQL);
  for (const stay of queue) {
    if (!occupied.get(stay.checkIn, stay.checkOut, "")) book.run(stay.id);
  }
}

function expire(db: DatabaseSync, now: number) {
  // Replay release instants separately, even after downtime. Tied holds free their nights together.
  const deadlines = db
    .prepare(
      `SELECT DISTINCT expires FROM bookings
    WHERE status = 'held' AND expires <= ? ORDER BY expires`
    )
    .all(now);
  if (!deadlines.length) return;
  const release = db.prepare(
    "UPDATE bookings SET status = 'expired', expires = NULL WHERE status = 'held' AND expires = ?"
  );
  for (const { expires } of deadlines) {
    release.run(expires);
    promote(db, now);
  }
}

// The database lock covers expiry, queue processing, the availability check and the mutation.
// There are no awaits inside the transaction, and errors with a status still commit expirations.
async function transaction(work: (db: DatabaseSync, now: number) => Result): Promise<Response> {
  try {
    const db = await (connection ??= openDatabase().catch((error) => {
      connection = undefined;
      throw error;
    }));
    db.exec("BEGIN IMMEDIATE");
    let result: Result;
    try {
      const now = Date.now();
      expire(db, now);
      result = work(db, now);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
    if (result instanceof Response) return result;
    return Response.json(result.data, { status: result.code || 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Reservation storage error", err);
    return Response.json({ error: "The reservation desk is unavailable. Please try again." }, { status: 503 });
  }
}

// The SQL query below captures the complete occupancy snapshot inside the lock.
// Generate dates from that snapshot on demand, after commit. Even a multi-year
// calendar only allocates one short run of nights at a time.
function calendar(from: string, to: string, occupied: Stay[]) {
  let day = Date.parse(from),
    index = 0;
  const end = Date.parse(to);
  const encoder = new TextEncoder();
  let prefix = '{"nights":[';
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk: Night[] = [];
      for (; day < end && chunk.length < 1024; day += DAY) {
        const date = isoDay(day);
        while (index < occupied.length && occupied[index].checkOut <= date) index++;
        chunk.push({ date, available: index === occupied.length || date < occupied[index].checkIn });
      }
      const finished = day === end;
      controller.enqueue(encoder.encode(prefix + JSON.stringify(chunk).slice(1, -1) + (finished ? "]}" : "")));
      if (finished) controller.close();
      prefix = ",";
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

export function availability(params: URLSearchParams) {
  const from = params.get("from"),
    to = params.get("to");
  if (
    !validDate(from) ||
    !validDate(to) ||
    params.getAll("from").length !== 1 ||
    params.getAll("to").length !== 1 ||
    from >= to
  ) {
    return Response.json({ error: "Enter real YYYY-MM-DD dates with ‘from’ earlier than ‘to’." }, { status: 400 });
  }
  return transaction((db) => {
    const occupied = db
      .prepare(
        `SELECT checkIn, checkOut FROM bookings WHERE status IN ('held','confirmed')
      AND checkOut > ? AND checkIn < ? ORDER BY checkIn`
      )
      .all(from, to) as Stay[];
    return calendar(from, to, occupied);
  });
}

export function createBooking(input: Input | null) {
  return transaction((db, now) => {
    if (!input) return error("Send a JSON object with a guest name and both dates.");
    const { hold = false, waitlist = false } = input;
    const name = typeof input.guestName === "string" ? input.guestName.trim() : "";
    if (!name || name.length > 200 || [...name].length > 100 || name.includes("\0") || !name.isWellFormed()) {
      return error("Enter a guest name between 1 and 100 characters.");
    }
    if (typeof hold !== "boolean" || typeof waitlist !== "boolean" || (hold && waitlist))
      return error("Use true or false for hold and waitlist. Only one can be true.");
    const stay = dates(input, now);
    if (typeof stay === "string") return error(stay);
    const busy = conflicts(db, stay);
    if (busy && !waitlist) return taken();

    const status: Status = busy ? "waiting" : hold ? "held" : "confirmed";
    const seconds = Number(process.env.HOLD_SECONDS || 600);
    const expires = hold
      ? now + Math.ceil(1000 * (Number.isFinite(seconds) && seconds >= 0 ? seconds : 600))
      : null;
    const total = nightCount(stay.checkIn, stay.checkOut) * room.pricePerNight;
    const id = randomUUID();
    db.prepare(
      `INSERT INTO bookings (id, guestName, checkIn, checkOut, totalPrice, status, expires)
      VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, name, stay.checkIn, stay.checkOut, total, status, expires);
    if (expires !== null && expires <= now) expire(db, now);
    return { data: format(find(db, id)!), code: 201 };
  });
}

function find(db: DatabaseSync, id: string) {
  return db.prepare(`SELECT ${fields} FROM bookings WHERE id = ?`).get(id) as Row | undefined;
}

export function listBookings() {
  return transaction((db) => {
    const rows = db.prepare(`SELECT ${fields} FROM bookings ORDER BY seq`).all() as Row[];
    return { data: { bookings: rows.map(format) } };
  });
}

export function booking(id: string, action: "read" | "cancel" | "confirm" | "move", input?: Input | null) {
  return transaction((db, now) => {
    const current = find(db, id);
    if (!current) return missing();
    const { status } = current;
    if (action === "read") return { data: format(current) };
    if (action === "confirm") {
      if (status === "confirmed") return { data: format(current) };
      if (status !== "held") return error("Only an active hold can be confirmed.", 409);
      db.prepare("UPDATE bookings SET status = 'confirmed', expires = NULL WHERE id = ?").run(id);
    } else if (action === "cancel") {
      if (status === "cancelled") return { data: format(current) };
      if (status === "expired") return error("This hold has already expired.", 409);
      const amount = status === "confirmed" ? refund(current.checkIn, current.totalPrice, now) : 0;
      db.prepare("UPDATE bookings SET status = 'cancelled', expires = NULL, refundAmount = ? WHERE id = ?").run(
        amount,
        id
      );
      if (status !== "waiting") promote(db, now);
    } else {
      if (!input) return error("Send both new dates as a JSON object.");
      const stay = dates(input, now);
      if (typeof stay === "string") return error(stay);
      if (status !== "confirmed") return error("Only confirmed bookings can be moved.", 409);
      if (conflicts(db, stay, id)) return taken();
      const total = nightCount(stay.checkIn, stay.checkOut) * room.pricePerNight;
      db.prepare("UPDATE bookings SET checkIn = ?, checkOut = ?, totalPrice = ? WHERE id = ?").run(
        stay.checkIn,
        stay.checkOut,
        total,
        id
      );
      promote(db, now);
    }
    return { data: format(find(db, id)!) };
  });
}
