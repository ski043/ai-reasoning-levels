import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Booking, room } from "../../room";

let db: DatabaseSync;
function database() {
  if (!db) {
    const dir = process.env.DATA_DIR || "./data";
    mkdirSync(dir, { recursive: true });
    const conn = new DatabaseSync(join(dir, "suite.sqlite"));
    conn.exec(`PRAGMA busy_timeout=15000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS stays(id TEXT PRIMARY KEY,guestName TEXT,checkIn TEXT,checkOut TEXT,totalPrice INTEGER,status TEXT,holdExpiresAt TEXT,refundAmount INTEGER);
 CREATE INDEX IF NOT EXISTS state ON stays(status,holdExpiresAt)`);
    db = conn;
  }
  return db;
}
const day = 86400000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / day;
function valid(s: unknown): s is string {
  return (
    typeof s === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(s) &&
    s > "0000-12-31" &&
    Number.isFinite(Date.parse(s)) &&
    iso(Date.parse(s)) === s
  );
}
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const error = (message: string, status = 400) =>
  json({ error: message }, status);
function occupied(a: string, b: string, id = "") {
  return db
    .prepare(
      "SELECT 1 FROM stays WHERE status IN ('held','confirmed') AND checkIn < ? AND checkOut > ? AND id != ? LIMIT 1",
    )
    .get(b, a, id);
}
function promote(today: string) {
  const waiting = db
    .prepare(
      "SELECT * FROM stays WHERE status='waiting' AND checkIn>=? ORDER BY rowid",
    )
    .all(today);
  for (const w of waiting)
    if (!occupied(String(w.checkIn), String(w.checkOut)))
      db.prepare("UPDATE stays SET status='confirmed' WHERE id=?").run(w.id);
}
function expire(now: string) {
  const times = db
    .prepare(
      "SELECT DISTINCT holdExpiresAt FROM stays WHERE status='held' AND holdExpiresAt<=? ORDER BY holdExpiresAt",
    )
    .all(now);
  for (const { holdExpiresAt } of times) {
    db.prepare(
      "UPDATE stays SET status='expired',holdExpiresAt=NULL WHERE status='held' AND holdExpiresAt=?",
    ).run(holdExpiresAt);
    promote(String(holdExpiresAt).slice(0, 10));
  }
}
function dispatch(req: Request, path: string[], body: Record<string, unknown>) {
  const now = Date.now(),
    today = iso(now),
    method = req.method;
  expire(new Date(now).toISOString());
  const [resource, id, action] = path;
  const missing = () => error("Booking or page not found.", 404);
  if (resource === "room" && !id && method === "GET") return json(room);
  if (resource === "availability" && !id && method === "GET") {
    const q = new URL(req.url).searchParams,
      a = q.get("from"),
      b = q.get("to");
    if (!valid(a) || !valid(b) || a >= b)
      return error("Enter a valid date range with the end after the start.");
    const busy = new Set<string>();
    for (const row of db
      .prepare(
        "SELECT checkIn,checkOut FROM stays WHERE status IN ('held','confirmed') AND checkIn<? AND checkOut>?",
      )
      .all(b, a)) {
      for (
        let t = Date.parse(String(row.checkIn));
        t < Date.parse(String(row.checkOut));
        t += day
      )
        busy.add(iso(t));
    }
    const nights = [];
    for (let t = Date.parse(a); t < Date.parse(b); t += day) {
      const date = iso(t);
      nights.push({ date, available: !busy.has(date) });
    }
    return json({ nights });
  }
  if (
    resource !== "bookings" ||
    path.length > 3 ||
    (action && (action !== "confirm" || method !== "POST"))
  )
    return missing();
  const get = (key: string) =>
    db.prepare("SELECT * FROM stays WHERE id=?").get(key) as
      Booking | undefined;
  const old = id ? get(id) : undefined;
  if (id && !old) return missing();
  if (method === "GET")
    return json(
      old ?? {
        bookings: db.prepare("SELECT * FROM stays ORDER BY rowid").all(),
      },
    );
  if ((method === "POST" && !id) || (method === "PATCH" && old)) {
    const {
      checkIn: a,
      checkOut: b,
      hold = false,
      waitlist = false,
      guestName,
    } = body;
    if (
      !valid(a) ||
      !valid(b) ||
      a < today ||
      days(a, b) < 1 ||
      days(a, b) > 30
    )
      return error(
        "Choose 1–30 nights starting today or later, using YYYY-MM-DD dates.",
      );
    const price = days(a, b) * room.pricePerNight;
    const conflict = () => error("Some of these nights are taken.", 409);
    if (old) {
      if (old.status !== "confirmed")
        return error("Only confirmed stays can be moved.", 409);
      if (occupied(a, b, id)) return conflict();
      db.prepare(
        "UPDATE stays SET checkIn=?,checkOut=?,totalPrice=? WHERE id=?",
      ).run(a, b, price, id);
      promote(today);
      return json(get(id));
    }
    if (
      typeof guestName !== "string" ||
      !guestName.trim() ||
      Array.from(guestName.trim()).length > 100 ||
      guestName.includes("\0")
    )
      return error("Enter a guest name of 1–100 characters.");
    if (
      typeof hold !== "boolean" ||
      typeof waitlist !== "boolean" ||
      (hold && waitlist)
    )
      return error("Hold and waitlist must be booleans. Choose at most one.");
    const busy = occupied(a, b);
    if (busy && !waitlist) return conflict();
    const key = crypto.randomUUID();
    db.prepare("INSERT INTO stays VALUES(?,?,?,?,?,?,?,0)").run(
      key,
      guestName.trim(),
      a,
      b,
      price,
      busy ? "waiting" : hold ? "held" : "confirmed",
      hold
        ? new Date(
            now + Number(process.env.HOLD_SECONDS || 600) * 1000,
          ).toISOString()
        : null,
    );
    return json(get(key), 201);
  }
  if (!old) return missing();
  if (action === "confirm") {
    if (old.status === "confirmed") return json(old);
    if (old.status !== "held")
      return error("This booking has no active hold.", 409);
    db.prepare(
      "UPDATE stays SET status='confirmed',holdExpiresAt=NULL WHERE id=?",
    ).run(id);
  } else if (method === "DELETE") {
    if (old.status === "cancelled") return json(old);
    if (old.status === "expired")
      return error("This hold has already expired.", 409);
    const d = days(today, old.checkIn);
    const refund =
      old.status !== "confirmed" || d < 2
        ? 0
        : d >= 7
          ? old.totalPrice
          : Math.floor(old.totalPrice / 2);
    db.prepare(
      "UPDATE stays SET status='cancelled',refundAmount=?,holdExpiresAt=NULL WHERE id=?",
    ).run(refund, id);
    promote(today);
  } else return missing();
  return json(get(id));
}
async function handle(req: Request, ctx: RouteContext<"/api/[...path]">) {
  const { path } = await ctx.params;
  let body = {};
  if (req.method === "PATCH" || (req.method === "POST" && path.length === 1)) {
    try {
      body = await req.json();
    } catch {
      return error("Send a valid JSON object.");
    }
    if (!body || typeof body !== "object" || Array.isArray(body))
      return error("Send a JSON object.");
  }
  const conn = database();
  conn.exec("BEGIN IMMEDIATE");
  try {
    const result = dispatch(req, path, body);
    conn.exec("COMMIT");
    return result;
  } catch (err) {
    conn.exec("ROLLBACK");
    throw err;
  }
}
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
