import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Booking, dateString, day, nights, refund, room } from "../../room";

export const dynamic = "force-dynamic";
let connection: DatabaseSync | undefined;

function database() {
  if (connection) return connection;
  const dir = process.env.DATA_DIR || "./data";
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "stays.sqlite"));
  db.exec(`
    PRAGMA busy_timeout=15000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS bookings (
      sequence INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, guestName TEXT NOT NULL,
      checkIn TEXT NOT NULL, checkOut TEXT NOT NULL, totalPrice INTEGER NOT NULL,
      status TEXT NOT NULL, holdExpiresAt TEXT, refundAmount INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS active ON bookings(checkOut,checkIn)
      WHERE status IN ('held','confirmed');
    CREATE INDEX IF NOT EXISTS expiry ON bookings(holdExpiresAt) WHERE status='held';
    CREATE INDEX IF NOT EXISTS queue ON bookings(sequence) WHERE status='waiting';
  `);
  connection = db;
  return db;
}

const fields = "id,guestName,checkIn,checkOut,totalPrice,status,holdExpiresAt,refundAmount";
const occupied = "status IN ('held','confirmed') AND checkIn < ? AND checkOut > ?";
function available(db: DatabaseSync, start: string, end: string, exclude = "") {
  return !db.prepare(`SELECT 1 FROM bookings WHERE ${occupied} AND id <> ? LIMIT 1`).get(end, start, exclude);
}

function promote(db: DatabaseSync, today: string) {
  const waiting = db
    .prepare(
      "SELECT id,checkIn,checkOut FROM bookings WHERE status='waiting' AND checkIn >= ? ORDER BY sequence",
    )
    .all(today);
  for (const { id, checkIn, checkOut } of waiting) {
    if (available(db, String(checkIn), String(checkOut))) {
      db.prepare("UPDATE bookings SET status='confirmed' WHERE id=?").run(id);
    }
  }
}

function expire(db: DatabaseSync, now: string) {
  // Replay distinct release events, including the UTC day on which each occurred.
  const events = db
    .prepare(
      "SELECT DISTINCT holdExpiresAt FROM bookings WHERE status='held' AND holdExpiresAt <= ? ORDER BY holdExpiresAt",
    )
    .all(now);
  for (const { holdExpiresAt } of events) {
    db.prepare(
      "UPDATE bookings SET status='expired', holdExpiresAt=NULL WHERE status='held' AND holdExpiresAt=?",
    ).run(holdExpiresAt);
    promote(db, String(holdExpiresAt).slice(0, 10));
  }
}

function validDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(value) &&
    !value.startsWith("0000") &&
    Number.isFinite(Date.parse(value)) &&
    dateString(Date.parse(value)) === value
  );
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const error = (message: string, status = 400) => json({ error: message }, status);
const conflict = () => error("One or more of these nights are already taken.", 409);
const missing = () => error("This reservation could not be found.", 404);

function handle(
  db: DatabaseSync,
  method: string,
  path: string[],
  url: URL,
  body: Record<string, unknown>,
  now: number,
) {
  const today = dateString(now);
  const [resource, id, action] = path;
  if (resource === "room" && !id && method === "GET") return json(room);
  if (resource === "availability" && !id && method === "GET") {
    const from = url.searchParams.get("from"),
      to = url.searchParams.get("to");
    if (!validDate(from) || !validDate(to) || from >= to)
      return error("Choose valid dates with the end after the start.");
    const stays = db
      .prepare(`SELECT checkIn,checkOut FROM bookings WHERE ${occupied} ORDER BY checkIn`)
      .all(to, from);
    const start = Date.parse(from);
    let index = 0;
    return json({
      nights: Array.from({ length: nights(from, to) }, (_, i) => {
        const date = dateString(start + day * i);
        while (index < stays.length && String(stays[index].checkOut) <= date) index++;
        return { date, available: index === stays.length || String(stays[index].checkIn) > date };
      }),
    });
  }
  if (resource !== "bookings" || path.length > 3 || (action && (action !== "confirm" || method !== "POST"))) {
    return error("Unknown booking operation.", 404);
  }
  const get = (key: string) =>
    db.prepare(`SELECT ${fields} FROM bookings WHERE id=?`).get(key) as Booking | undefined;
  const booking = id ? get(id) : undefined;
  if (id && !booking) return missing();
  if (method === "GET")
    return json(
      booking ?? { bookings: db.prepare(`SELECT ${fields} FROM bookings ORDER BY sequence`).all() },
    );
  if (method === "POST" && action === "confirm" && booking) {
    if (booking.status === "confirmed") return json(booking);
    if (booking.status !== "held") return error("Only an active hold can be confirmed.", 409);
    db.prepare("UPDATE bookings SET status='confirmed',holdExpiresAt=NULL WHERE id=?").run(id);
    return json(get(id));
  }
  if (method === "DELETE" && booking) {
    if (booking.status === "cancelled") return json(booking);
    if (booking.status === "expired") return error("This hold has already expired.", 409);
    db.prepare("UPDATE bookings SET status='cancelled',refundAmount=?,holdExpiresAt=NULL WHERE id=?").run(
      refund(booking, today),
      id,
    );
    if (booking.status !== "waiting") promote(db, today);
    return json(get(id));
  }
  if ((method === "POST" && !id) || (method === "PATCH" && booking)) {
    const { checkIn, checkOut, guestName, hold = false, waitlist = false } = body;
    if (!validDate(checkIn) || !validDate(checkOut)) return error("Enter real dates in YYYY-MM-DD format.");
    if (checkIn < today) return error("Check-in cannot be in the past.");
    const length = nights(checkIn, checkOut);
    if (length < 1 || length > 30) return error("Choose a stay of 1 to 30 nights.");
    const total = length * room.pricePerNight;
    if (booking) {
      if (booking.status !== "confirmed") return error("Only confirmed stays can be moved.", 409);
      if (!available(db, checkIn, checkOut, id)) return conflict();
      db.prepare("UPDATE bookings SET checkIn=?,checkOut=?,totalPrice=? WHERE id=?").run(
        checkIn,
        checkOut,
        total,
        id,
      );
      promote(db, today);
      return json(get(id));
    }
    if (
      typeof guestName !== "string" ||
      !guestName.trim() ||
      Array.from(guestName.trim()).length > 100 ||
      guestName.includes("\0")
    ) {
      return error("Enter a guest name between 1 and 100 characters.");
    }
    if (typeof hold !== "boolean" || typeof waitlist !== "boolean" || (hold && waitlist)) {
      return error("Hold and waitlist must be booleans and cannot both be true.");
    }
    const free = available(db, checkIn, checkOut);
    if (!free && !waitlist) return conflict();
    const key = crypto.randomUUID();
    const expires = hold
      ? new Date(now + Number(process.env.HOLD_SECONDS ?? 600) * 1000).toISOString()
      : null;
    db.prepare(
      "INSERT INTO bookings (id,guestName,checkIn,checkOut,totalPrice,status,holdExpiresAt) VALUES (?,?,?,?,?,?,?)",
    ).run(
      key,
      guestName.trim(),
      checkIn,
      checkOut,
      total,
      free ? (hold ? "held" : "confirmed") : "waiting",
      expires,
    );
    return json(get(key), 201);
  }
  return error("Unknown booking operation.", 404);
}

async function route(req: Request, context: RouteContext<"/api/[...path]">) {
  const { path } = await context.params;
  let body = {};
  if (req.method === "PATCH" || (req.method === "POST" && path.length === 1)) {
    try {
      body = await req.json();
      if (!body || typeof body !== "object" || Array.isArray(body)) return error("Send a JSON object.");
    } catch {
      return error("The request must contain valid JSON.");
    }
  }
  const db = database();
  // Acquire the write lock before reading the clock or testing availability.
  db.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now();
    expire(db, new Date(now).toISOString());
    const response = handle(db, req.method, path, new URL(req.url), body, now);
    db.exec("COMMIT");
    return response;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
export { route as GET, route as POST, route as DELETE, route as PATCH };
