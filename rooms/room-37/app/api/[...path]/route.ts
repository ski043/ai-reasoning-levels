import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Booking, day, duration, isoDay, refund, room } from "../../stays";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

let connection: DatabaseSync | undefined;
function database() {
  if (connection) return connection;
  const dir = process.env.DATA_DIR || "./data";
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "north-star.sqlite"));
  db.exec(`
    PRAGMA busy_timeout=10000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY, guestName TEXT NOT NULL, checkIn TEXT NOT NULL,
      checkOut TEXT NOT NULL, totalPrice INTEGER NOT NULL, status TEXT NOT NULL,
      holdExpiresAt TEXT, refundAmount INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS stays ON bookings(checkOut, checkIn)
      WHERE status IN ('confirmed','held');
    CREATE INDEX IF NOT EXISTS expiries ON bookings(holdExpiresAt) WHERE status='held';
    CREATE INDEX IF NOT EXISTS queue ON bookings(status) WHERE status='waiting';
  `);
  connection = db;
  return db;
}

function fits(db: DatabaseSync, start: string, end: string, except = "") {
  return !db
    .prepare(
      `SELECT 1 FROM bookings WHERE status IN ('confirmed','held')
    AND checkOut > ? AND checkIn < ? AND id != ? LIMIT 1`,
    )
    .get(start, end, except);
}

function promote(db: DatabaseSync, today: string) {
  const waiting = db
    .prepare("SELECT * FROM bookings WHERE status='waiting' AND checkIn >= ? ORDER BY rowid")
    .all(today);
  for (const candidate of waiting) {
    const b = candidate as Booking;
    if (fits(db, b.checkIn, b.checkOut)) {
      db.prepare("UPDATE bookings SET status='confirmed' WHERE id=?").run(b.id);
    }
  }
}

// All holds with the same deadline release together. Later deadlines must still
// occupy their nights when we decide who could move up at an earlier instant.
function expire(db: DatabaseSync, now: number) {
  const deadlines = db
    .prepare(
      `SELECT DISTINCT holdExpiresAt FROM bookings
    WHERE status='held' AND holdExpiresAt <= ? ORDER BY holdExpiresAt`,
    )
    .all(new Date(now).toISOString());
  for (const { holdExpiresAt } of deadlines) {
    const time = holdExpiresAt as string;
    db.prepare(
      "UPDATE bookings SET status='expired', holdExpiresAt=NULL WHERE status='held' AND holdExpiresAt=?",
    ).run(time);
    promote(db, time.slice(0, 10));
  }
}

function validDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(value) &&
    !value.startsWith("0000") &&
    Number.isFinite(Date.parse(value)) &&
    isoDay(Date.parse(value)) === value
  );
}
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
const error = (message: string, code = 400) => json({ error: message }, code);
const occupied = () =>
  error("Some of those nights are already taken. Try other dates or join the waiting list.", 409);

function handle(
  db: DatabaseSync,
  now: number,
  method: string,
  parts: string[],
  query: URLSearchParams,
  payload: unknown,
) {
  const today = isoDay(now);
  const [route, id, action] = parts;
  if (route === "room" && !id && method === "GET") return json(room);
  if (route === "availability" && !id && method === "GET") {
    const from = query.get("from"),
      to = query.get("to");
    if (!validDate(from) || !validDate(to) || from >= to)
      return error("Choose valid dates in YYYY-MM-DD format. The end must be after the start.");
    const taken = db
      .prepare(
        `SELECT checkIn,checkOut FROM bookings WHERE status IN ('confirmed','held')
      AND checkOut > ? AND checkIn < ? ORDER BY checkIn`,
      )
      .all(from, to) as Pick<Booking, "checkIn" | "checkOut">[];
    const nights = [];
    let i = 0;
    for (let t = Date.parse(from), end = Date.parse(to); t < end; t += day) {
      const date = isoDay(t);
      while (taken[i] && taken[i].checkOut <= date) ++i;
      nights.push({ date, available: !taken[i] || taken[i].checkIn > date });
    }
    return json({ nights });
  }
  if (
    route !== "bookings" ||
    parts.length > 3 ||
    (action && !(method === "POST" && action === "confirm"))
  ) {
    return error("We couldn't find that page.", 404);
  }
  if (!id && method === "GET")
    return json({ bookings: db.prepare("SELECT * FROM bookings ORDER BY rowid").all() });
  const lookup = (key: string) =>
    db.prepare("SELECT * FROM bookings WHERE id=?").get(key) as Booking | undefined;
  const booking = id ? lookup(id) : undefined;
  if (id && !booking) return error("We couldn't find a stay with that reference.", 404);

  if ((!id && method === "POST") || (booking && method === "PATCH")) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload))
      return error("Please send a JSON object with your stay details.");
    const {
      checkIn,
      checkOut,
      guestName,
      hold = false,
      waitlist = false,
    } = payload as Record<string, unknown>;
    if (!validDate(checkIn) || !validDate(checkOut))
      return error("Use real calendar dates in YYYY-MM-DD format.");
    if (checkIn < today) return error("Check-in must be today or later.");
    const count = duration(checkIn, checkOut);
    if (count < 1 || count > 30) return error("A stay must last between 1 and 30 nights.");
    const total = count * room.pricePerNight;
    if (booking) {
      if (booking.status !== "confirmed") return error("Only confirmed stays can be moved.", 409);
      if (!fits(db, checkIn, checkOut, id)) return occupied();
      db.prepare("UPDATE bookings SET checkIn=?,checkOut=?,totalPrice=? WHERE id=?").run(
        checkIn,
        checkOut,
        total,
        id,
      );
      promote(db, today);
      return json(lookup(id));
    }
    if (
      typeof guestName !== "string" ||
      !guestName.trim() ||
      [...guestName.trim()].length > 100 ||
      guestName.includes("\0")
    ) {
      return error("Enter a guest name of 1 to 100 characters.");
    }
    if (typeof hold !== "boolean" || typeof waitlist !== "boolean" || (hold && waitlist))
      return error("Hold and waitlist must be booleans. You can only select one.");
    const free = fits(db, checkIn, checkOut);
    if (!free && !waitlist) return occupied();
    const status = !free ? "waiting" : hold ? "held" : "confirmed";
    const seconds = Number(process.env.HOLD_SECONDS || 600);
    const deadline = hold ? new Date(now + seconds * 1000).toISOString() : null;
    const key = randomUUID();
    db.prepare(
      `INSERT INTO bookings(id,guestName,checkIn,checkOut,totalPrice,status,holdExpiresAt)
      VALUES(?,?,?,?,?,?,?)`,
    ).run(key, guestName.trim(), checkIn, checkOut, total, status, deadline);
    return json(lookup(key), 201);
  }
  if (booking) {
    if (method === "GET") return json(booking);
    if (method === "POST" && action === "confirm") {
      if (booking.status === "confirmed") return json(booking);
      if (booking.status !== "held") return error("Only a current hold can be confirmed.", 409);
      db.prepare("UPDATE bookings SET status='confirmed',holdExpiresAt=NULL WHERE id=?").run(id);
      return json(lookup(id));
    }
    if (method === "DELETE") {
      if (booking.status === "cancelled") return json(booking);
      if (booking.status === "expired") return error("This hold has already expired.", 409);
      db.prepare(
        "UPDATE bookings SET status='cancelled',holdExpiresAt=NULL,refundAmount=? WHERE id=?",
      ).run(refund(booking, today), id);
      if (booking.status !== "waiting") promote(db, today);
      return json(lookup(id));
    }
  }
  return error("This action isn't available.", 404);
}

async function request(req: Request, ctx: RouteContext<"/api/[...path]">) {
  const { path } = await ctx.params;
  const query = new URL(req.url).searchParams;
  const payload =
    req.method === "PATCH" || (req.method === "POST" && path.length === 1)
      ? await req.json().catch(() => null)
      : null;
  // Acquire the writer lock before checking the clock or looking for conflicts.
  // Never await between BEGIN and COMMIT, even for requests that only read.
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now();
    expire(db, now);
    const response = handle(db, now, req.method, path, query, payload);
    db.exec("COMMIT");
    return response;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export { request as GET, request as POST, request as PATCH, request as DELETE };
