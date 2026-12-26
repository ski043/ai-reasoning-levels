import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Booking, dateAt, day, room } from "../../room";

export const dynamic = "force-dynamic";

let connection: DatabaseSync | undefined;
function database() {
  if (connection) return connection;
  const dir = process.env.DATA_DIR || "./data";
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "room.sqlite"));
  db.exec(`
    PRAGMA busy_timeout=15000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY, guestName TEXT NOT NULL, checkIn TEXT NOT NULL, checkOut TEXT NOT NULL,
      totalPrice INTEGER NOT NULL, status TEXT NOT NULL, holdExpiresAt TEXT, refundAmount INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS deadlines ON bookings(holdExpiresAt) WHERE status='held';
    CREATE INDEX IF NOT EXISTS occupancy ON bookings(checkOut,checkIn) WHERE status IN ('held','confirmed');
  `);
  connection = db;
  return db;
}

const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
const error = (message: string, code = 400) => json({ error: message }, code);
function validDate(s: unknown): s is string {
  return (
    typeof s === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    !s.startsWith("0000") &&
    Number.isFinite(Date.parse(s)) &&
    dateAt(Date.parse(s)) === s
  );
}

function handle(
  db: DatabaseSync,
  method: string,
  path: string[],
  query: URLSearchParams,
  body: Record<string, unknown>,
) {
  const now = Date.now();
  const today = dateAt(now);
  const taken = db.prepare(
    "SELECT 1 FROM bookings WHERE status IN ('held','confirmed') AND checkOut>? AND checkIn<? AND id<>? LIMIT 1",
  );
  function promote() {
    const waiting = db
      .prepare("SELECT * FROM bookings WHERE status='waiting' AND checkIn>=? ORDER BY rowid")
      .all(today);
    for (const b of waiting) {
      if (!taken.get(b.checkIn, b.checkOut, "")) {
        db.prepare("UPDATE bookings SET status='confirmed' WHERE id=?").run(b.id);
      }
    }
  }
  // Replay distinct deadlines in order. A short stay may fit before a longer,
  // older request, even when both holds have elapsed since our last visit.
  const due = db
    .prepare(
      "SELECT DISTINCT holdExpiresAt FROM bookings WHERE status='held' AND holdExpiresAt<=? ORDER BY holdExpiresAt",
    )
    .all(new Date(now).toISOString());
  for (const { holdExpiresAt } of due) {
    db.prepare(
      "UPDATE bookings SET status='expired', holdExpiresAt=NULL WHERE status='held' AND holdExpiresAt=?",
    ).run(holdExpiresAt);
    promote();
  }

  const [resource, id, action] = path;
  const missing = () => error("This reservation could not be found.", 404);
  if (method === "GET" && resource === "room" && !id) return json(room);
  if (method === "GET" && resource === "availability" && !id) {
    const from = query.get("from"),
      to = query.get("to");
    if (!validDate(from) || !validDate(to) || to <= from)
      return error("Enter valid dates in YYYY-MM-DD format, with 'to' after 'from'.");
    const busy = db
      .prepare(
        "SELECT checkIn, checkOut FROM bookings WHERE status IN ('held','confirmed') AND checkOut>? AND checkIn<? ORDER BY checkIn",
      )
      .all(from, to);
    const nights = [];
    let i = 0;
    for (let t = Date.parse(from), end = Date.parse(to); t < end; t += day) {
      const date = dateAt(t);
      while (i < busy.length && String(busy[i].checkOut) <= date) i++;
      nights.push({ date, available: i === busy.length || String(busy[i].checkIn) > date });
    }
    return json({ nights });
  }
  if (resource !== "bookings" || path.length > 3) return missing();
  const get = (key: string) =>
    db.prepare("SELECT * FROM bookings WHERE id=?").get(key) as Booking | undefined;
  const old = id ? get(id) : undefined;
  if (id && !old) return missing();
  if (method === "GET" && !action)
    return old ? json(old) : json({ bookings: db.prepare("SELECT * FROM bookings ORDER BY rowid").all() });
  if (old && method === "POST" && action === "confirm") {
    if (old.status === "confirmed") return json(old);
    if (old.status !== "held") return error("Only an active hold can be confirmed.", 409);
    db.prepare("UPDATE bookings SET status='confirmed', holdExpiresAt=NULL WHERE id=?").run(id);
    return json(get(id));
  }
  if (action) return missing();
  if (old && method === "DELETE") {
    if (old.status === "expired") return error("This hold has already expired.", 409);
    if (old.status === "cancelled") return json(old);
    const days = (Date.parse(old.checkIn) - Date.parse(today)) / day;
    const refund =
      old.status !== "confirmed" || days < 2 ? 0 : days < 7 ? Math.floor(old.totalPrice / 2) : old.totalPrice;
    db.prepare("UPDATE bookings SET status='cancelled', holdExpiresAt=NULL, refundAmount=? WHERE id=?").run(
      refund,
      id,
    );
    if (old.status !== "waiting") promote();
    return json(get(id));
  }
  if ((!id && method === "POST") || (old && method === "PATCH")) {
    const { checkIn, checkOut, guestName, hold = false, waitlist = false } = body;
    if (!validDate(checkIn) || !validDate(checkOut)) return error("Enter real dates in YYYY-MM-DD format.");
    if (checkIn < today) return error("Check-in must be today or later (UTC).");
    const length = (Date.parse(checkOut) - Date.parse(checkIn)) / day;
    if (length < 1 || length > 30) return error("Choose a stay of 1 to 30 nights.");
    const price = length * room.pricePerNight;
    const busy = taken.get(checkIn, checkOut, id || "");
    const conflict = () =>
      error("One or more nights are taken. Choose different dates or join the waiting list.", 409);
    if (old) {
      if (old.status !== "confirmed") return error("Only confirmed stays can be moved.", 409);
      if (busy) return conflict();
      db.prepare("UPDATE bookings SET checkIn=?,checkOut=?,totalPrice=? WHERE id=?").run(
        checkIn,
        checkOut,
        price,
        id,
      );
      promote();
      return json(get(id));
    }
    if (
      typeof guestName !== "string" ||
      !guestName.trim() ||
      Array.from(guestName.trim()).length > 100 ||
      guestName.includes("\0")
    )
      return error("Enter a guest name of 1 to 100 characters.");
    if (typeof hold !== "boolean" || typeof waitlist !== "boolean" || (hold && waitlist))
      return error("Hold and waitlist must be booleans. Only one may be true.");
    if (busy && !waitlist) return conflict();
    const key = randomUUID();
    const until = hold ? new Date(now + 1000 * Number(process.env.HOLD_SECONDS || 600)).toISOString() : null;
    db.prepare("INSERT INTO bookings VALUES(?,?,?,?,?,?,?,0)").run(
      key,
      guestName.trim(),
      checkIn,
      checkOut,
      price,
      busy ? "waiting" : hold ? "held" : "confirmed",
      until,
    );
    return json(get(key), 201);
  }
  return missing();
}

async function route(request: Request, context: RouteContext<"/api/[...path]">) {
  const { path } = await context.params;
  let body = {};
  if (request.method === "PATCH" || (request.method === "POST" && path.length === 1)) {
    try {
      body = await request.json();
      if (!body || typeof body !== "object" || Array.isArray(body)) throw Error();
    } catch {
      return error("Send a JSON object with your reservation details.");
    }
  }
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const response = handle(db, request.method, path, new URL(request.url).searchParams, body);
    db.exec("COMMIT");
    return response;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export { route as GET, route as POST, route as PATCH, route as DELETE };
