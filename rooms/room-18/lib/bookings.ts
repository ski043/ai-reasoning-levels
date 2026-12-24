import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type Booking, type Night, dateString, days, DAY, refund, room } from "./room";

class GuestError extends Error {
  constructor(
    public code: number,
    message: string,
  ) {
    super(message);
  }
}

let connection: DatabaseSync | undefined;

function connect() {
  if (connection) return connection;
  const dir = process.env.DATA_DIR || "./data";
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "suite.sqlite"));
  db.exec(`
    PRAGMA busy_timeout = 15000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT NOT NULL UNIQUE, guestName TEXT NOT NULL,
      checkIn TEXT NOT NULL, checkOut TEXT NOT NULL, totalPrice INTEGER NOT NULL,
      status TEXT NOT NULL, holdExpiresAt TEXT, refundAmount INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE INDEX IF NOT EXISTS occupancy ON bookings (checkOut, checkIn)
      WHERE status IN ('held', 'confirmed');
    CREATE INDEX IF NOT EXISTS deadlines ON bookings (holdExpiresAt) WHERE status = 'held';
    CREATE INDEX IF NOT EXISTS queue ON bookings (status);
  `);
  connection = db;
  return db;
}

function validDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    dateString(Date.parse(value)) === value
  );
}

function range(start: unknown, end: unknown, today?: string) {
  if (!validDate(start) || !validDate(end))
    throw new GuestError(400, "Use real calendar dates in YYYY-MM-DD format.");
  if (today && start < today) throw new GuestError(400, "Check-in must be today or later.");
  const nights = days(start, end);
  if (nights <= 0) throw new GuestError(400, "The end date must be after the start date.");
  if (today && nights > 30) throw new GuestError(400, "Choose a stay of at most 30 nights.");
  return { checkIn: start, checkOut: end, totalPrice: nights * room.pricePerNight };
}

function inventory(db: DatabaseSync) {
  const taken = db.prepare(`SELECT 1 FROM bookings WHERE status IN ('held', 'confirmed')
    AND checkIn < ? AND checkOut > ? AND id != ? LIMIT 1`);
  function occupied(start: string, end: string, except = "") {
    return !!taken.get(end, start, except);
  }

  function promote(today: string) {
    const queue = db
      .prepare("SELECT * FROM bookings WHERE status = 'waiting' AND checkIn >= ? ORDER BY rowid")
      .all(today) as Booking[];
    for (const guest of queue) {
      if (!occupied(guest.checkIn, guest.checkOut))
        db.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?").run(guest.id);
    }
  }

  // Replay missed deadlines in order, releasing simultaneous holds as one event.
  function expire(now: number) {
    const events = db
      .prepare(
        `SELECT DISTINCT holdExpiresAt FROM bookings
      WHERE status = 'held' AND holdExpiresAt <= ? ORDER BY holdExpiresAt`,
      )
      .all(new Date(now).toISOString());
    for (const event of events) {
      const deadline = String(event.holdExpiresAt);
      db.prepare(
        "UPDATE bookings SET status='expired', holdExpiresAt=NULL WHERE status='held' AND holdExpiresAt=?",
      ).run(deadline);
      promote(deadline.slice(0, 10));
    }
  }
  return { occupied, promote, expire };
}

type Input = Record<string, unknown>;
function operate(
  db: DatabaseSync,
  method: string,
  path: string[],
  params: URLSearchParams,
  body: Input,
  now: number,
) {
  const { occupied, promote, expire } = inventory(db);
  expire(now);
  const today = dateString(now);
  const [resource, id, action] = path;
  const missing = new GuestError(404, "We couldn't find that booking.");
  const conflict = new GuestError(409, "Some of these nights are already taken.");
  const get = (key: string) => {
    const booking = db.prepare("SELECT * FROM bookings WHERE id=?").get(key) as Booking | undefined;
    if (!booking) throw missing;
    return booking;
  };

  if (resource === "room" && !id && method === "GET") return room;
  if (resource === "availability" && !id && method === "GET") {
    const { checkIn, checkOut } = range(params.get("from"), params.get("to"));
    const rows = db
      .prepare(
        `SELECT checkIn, checkOut FROM bookings WHERE status IN ('held','confirmed')
      AND checkIn < ? AND checkOut > ? ORDER BY checkIn`,
      )
      .all(checkOut, checkIn) as Booking[];
    const nights: Night[] = [];
    let cursor = 0;
    const end = Date.parse(checkOut);
    for (let time = Date.parse(checkIn); time < end; time += DAY) {
      const date = dateString(time);
      while (rows[cursor] && rows[cursor].checkOut <= date) cursor++;
      nights.push({ date, available: !rows[cursor] || rows[cursor].checkIn > date });
    }
    return { nights };
  }
  if (resource !== "bookings" || path.length > 3) throw missing;
  if (!id) {
    if (method === "GET") return { bookings: db.prepare("SELECT * FROM bookings ORDER BY rowid").all() };
    if (method !== "POST") throw missing;
    const { hold = false, waitlist = false } = body;
    const name = typeof body.guestName === "string" ? body.guestName.trim() : "";
    if (!name || Array.from(name).length > 100 || name.includes("\0"))
      throw new GuestError(400, "Enter a guest name of 1 to 100 characters.");
    if (typeof hold !== "boolean" || typeof waitlist !== "boolean" || (hold && waitlist))
      throw new GuestError(400, "Hold and waitlist must be booleans. Choose at most one.");
    const { checkIn, checkOut, totalPrice } = range(body.checkIn, body.checkOut, today);
    const busy = occupied(checkIn, checkOut);
    if (busy && !waitlist) throw conflict;
    const key = randomUUID();
    const seconds = Number(process.env.HOLD_SECONDS || 600);
    const deadline = hold ? new Date(now + seconds * 1000).toISOString() : null;
    db.prepare(
      `INSERT INTO bookings (id,guestName,checkIn,checkOut,totalPrice,status,holdExpiresAt)
      VALUES (?,?,?,?,?,?,?)`,
    ).run(key, name, checkIn, checkOut, totalPrice, busy ? "waiting" : hold ? "held" : "confirmed", deadline);
    return get(key);
  }

  const booking = get(id);
  if (action) {
    if (action !== "confirm" || method !== "POST") throw missing;
    if (booking.status === "confirmed") return booking;
    if (booking.status !== "held") throw new GuestError(409, "Only an active hold can be confirmed.");
    db.prepare("UPDATE bookings SET status='confirmed', holdExpiresAt=NULL WHERE id=?").run(id);
  } else if (method === "GET") {
    return booking;
  } else if (method === "PATCH") {
    const { checkIn, checkOut, totalPrice } = range(body.checkIn, body.checkOut, today);
    if (booking.status !== "confirmed") throw new GuestError(409, "Only confirmed stays can be changed.");
    if (occupied(checkIn, checkOut, id)) throw conflict;
    db.prepare("UPDATE bookings SET checkIn=?,checkOut=?,totalPrice=? WHERE id=?").run(
      checkIn,
      checkOut,
      totalPrice,
      id,
    );
    promote(today);
  } else if (method === "DELETE") {
    if (booking.status === "cancelled") return booking;
    if (booking.status === "expired") throw new GuestError(409, "This hold has expired.");
    db.prepare("UPDATE bookings SET status='cancelled', holdExpiresAt=NULL, refundAmount=? WHERE id=?").run(
      refund(booking, today),
      id,
    );
    if (booking.status !== "waiting") promote(today);
  } else throw missing;
  return get(id);
}

export async function handle(req: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const create = req.method === "POST" && path.length === 1;
  const params = new URL(req.url).searchParams;
  let body: Input = {};
  if (create || req.method === "PATCH") {
    const input = await req.json().catch(() => null);
    if (input === null || typeof input !== "object" || Array.isArray(input))
      return Response.json({ error: "Please send a JSON object with the booking details." }, { status: 400 });
    body = input;
  }

  const db = connect();
  // Lock before reading the clock or checking availability. No async work holds the lock.
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = operate(db, req.method, path, params, body, Date.now());
    db.exec("COMMIT");
    return Response.json(result, { status: create ? 201 : 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof GuestError) {
      // A rejected request still commits any deadline events preceding it.
      db.exec("COMMIT");
      return Response.json({ error: error.message }, { status: error.code });
    }
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}
