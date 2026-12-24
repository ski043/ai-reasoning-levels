import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { type Booking, room, dateAt, day, nightsBetween } from "../../hotel";

export const dynamic = "force-dynamic";

let database: DatabaseSync | undefined;
function connect() {
  if (database) return database;
  const dir = process.env.DATA_DIR || "./data";
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "aurora.sqlite"));
  db.exec(`
    PRAGMA busy_timeout=15000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS stays (
      seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, guestName TEXT NOT NULL,
      checkIn TEXT NOT NULL, checkOut TEXT NOT NULL, totalPrice INTEGER NOT NULL,
      status TEXT NOT NULL, holdExpiresAt TEXT, refundAmount INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS expiry ON stays(holdExpiresAt) WHERE status='held';
    CREATE INDEX IF NOT EXISTS occupied ON stays(checkOut,checkIn) WHERE status IN ('held','confirmed');
    CREATE INDEX IF NOT EXISTS queue ON stays(seq) WHERE status='waiting';
  `);
  database = db;
  return db;
}

const fields = "id,guestName,checkIn,checkOut,totalPrice,status,holdExpiresAt,refundAmount";
const unavailable = "status IN ('held','confirmed') AND checkOut > ? AND checkIn < ?";
const error = (status: number, message: string) => Response.json({ error: message }, { status });

function validDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(value) &&
    !value.startsWith("0000") &&
    Number.isFinite(Date.parse(value)) &&
    dateAt(Date.parse(value)) === value
  );
}

function transaction(
  db: DatabaseSync,
  method: string,
  path: string[],
  query: URLSearchParams,
  body: Record<string, unknown>,
) {
  const now = Date.now();
  const today = dateAt(now);
  const conflict = db.prepare(`SELECT 1 FROM stays WHERE ${unavailable} AND id != ? LIMIT 1`);
  function serveQueue(onDate: string) {
    const waiting = db
      .prepare("SELECT id,checkIn,checkOut FROM stays WHERE status='waiting' AND checkIn >= ? ORDER BY seq")
      .all(onDate);
    const promote = db.prepare("UPDATE stays SET status='confirmed' WHERE id=?");
    for (const stay of waiting) {
      if (!conflict.get(stay.checkIn, stay.checkOut, "")) promote.run(stay.id);
    }
  }

  // Replay each release instant separately, including across process restarts.
  const times = db
    .prepare(
      "SELECT DISTINCT holdExpiresAt FROM stays WHERE status='held' AND holdExpiresAt <= ? ORDER BY holdExpiresAt",
    )
    .all(new Date(now).toISOString());
  for (const { holdExpiresAt } of times) {
    db.prepare(
      "UPDATE stays SET status='expired',holdExpiresAt=NULL WHERE status='held' AND holdExpiresAt=?",
    ).run(holdExpiresAt);
    serveQueue((holdExpiresAt as string).slice(0, 10));
  }

  const [resource, id, action] = path;
  if (method === "GET" && path.length === 1) {
    if (resource === "room") return Response.json(room);
    if (resource === "availability") {
      const from = query.get("from"),
        to = query.get("to");
      if (
        !validDate(from) ||
        !validDate(to) ||
        from >= to ||
        query.getAll("from").length !== 1 ||
        query.getAll("to").length !== 1
      )
        return error(400, "Choose real dates in YYYY-MM-DD format, with the end after the start.");
      const taken = db
        .prepare(`SELECT checkIn,checkOut FROM stays WHERE ${unavailable} ORDER BY checkIn`)
        .all(from, to);
      let index = 0;
      const nights = [];
      for (let t = Date.parse(from), end = Date.parse(to); t < end; t += day) {
        const date = dateAt(t);
        while (index < taken.length && taken[index].checkOut! <= date) index++;
        nights.push({ date, available: index === taken.length || taken[index].checkIn! > date });
      }
      return Response.json({ nights });
    }
    if (resource === "bookings")
      return Response.json({ bookings: db.prepare(`SELECT ${fields} FROM stays ORDER BY seq`).all() });
  }
  const missing = () => error(404, "We couldn't find that booking.");
  if (resource !== "bookings" || path.length > 3 || (action && (action !== "confirm" || method !== "POST")))
    return missing();
  const get = db.prepare(`SELECT ${fields} FROM stays WHERE id=?`);
  const existing = id ? (get.get(id) as Booking | undefined) : undefined;
  if (id && !existing) return missing();
  if (existing) {
    if (method === "GET") return Response.json(existing);
    if (method === "POST" && action === "confirm") {
      if (existing.status === "confirmed") return Response.json(existing);
      if (existing.status !== "held") return error(409, "Only an active hold can be confirmed.");
      db.prepare("UPDATE stays SET status='confirmed',holdExpiresAt=NULL WHERE id=?").run(id);
      return Response.json(get.get(id));
    }
    if (method === "DELETE") {
      if (existing.status === "cancelled") return Response.json(existing);
      if (existing.status === "expired") return error(409, "This hold has already expired.");
      const days = nightsBetween(today, existing.checkIn);
      const refund =
        existing.status !== "confirmed" || days < 2
          ? 0
          : days >= 7
            ? existing.totalPrice
            : Math.floor(existing.totalPrice / 2);
      db.prepare("UPDATE stays SET status='cancelled',holdExpiresAt=NULL,refundAmount=? WHERE id=?").run(
        refund,
        id,
      );
      if (existing.status !== "waiting") serveQueue(today);
      return Response.json(get.get(id));
    }
  }
  if ((method === "POST" && !id) || (method === "PATCH" && existing)) {
    const { checkIn, checkOut } = body;
    if (!validDate(checkIn) || !validDate(checkOut))
      return error(400, "Enter real check-in and check-out dates in YYYY-MM-DD format.");
    const length = nightsBetween(checkIn, checkOut);
    if (checkIn < today) return error(400, "Check-in must be today or later (UTC).");
    if (length < 1 || length > 30) return error(400, "Choose a stay of 1 to 30 nights.");
    const price = room.pricePerNight * length;
    const busy = conflict.get(checkIn, checkOut, id || "");
    const full = () =>
      error(409, "At least one of these nights is taken. Choose other dates or join the waiting list.");
    if (existing) {
      if (existing.status !== "confirmed") return error(409, "Only a confirmed stay can be moved.");
      if (busy) return full();
      db.prepare("UPDATE stays SET checkIn=?,checkOut=?,totalPrice=? WHERE id=?").run(
        checkIn,
        checkOut,
        price,
        id,
      );
      serveQueue(today);
      return Response.json(get.get(id));
    }
    const { guestName, hold = false, waitlist = false } = body;
    if (
      typeof guestName !== "string" ||
      !guestName.trim() ||
      [...guestName.trim()].length > 100 ||
      guestName.includes("\0")
    )
      return error(400, "Enter a guest name of 1 to 100 characters.");
    if (typeof hold !== "boolean" || typeof waitlist !== "boolean" || (hold && waitlist))
      return error(400, "Hold and waitlist must be booleans. Only one can be true.");
    if (busy && !waitlist) return full();
    const seconds = Number(process.env.HOLD_SECONDS || 600);
    const expires = hold ? new Date(now + seconds * 1000).toISOString() : null;
    const key = randomUUID();
    db.prepare(`INSERT INTO stays (${fields}) VALUES (?,?,?,?,?,?,?,0)`).run(
      key,
      guestName.trim(),
      checkIn,
      checkOut,
      price,
      busy ? "waiting" : hold ? "held" : "confirmed",
      expires,
    );
    return Response.json(get.get(key), { status: 201 });
  }
  return missing();
}

async function handle(req: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  let body = {};
  if (req.method === "PATCH" || (req.method === "POST" && path.length === 1)) {
    try {
      body = await req.json();
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    } catch {
      return error(400, "Send a JSON object with the details of your stay.");
    }
  }
  const db = connect();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = transaction(db, req.method, path, new URL(req.url).searchParams, body);
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
