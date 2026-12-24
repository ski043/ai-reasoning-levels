import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DAY, isoDate, nights, refund, room, type Booking } from "./room";

type Body = Record<string, unknown>;

class GuestError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

function date(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith("0000") ||
    !Number.isFinite(Date.parse(value)) ||
    isoDate(Date.parse(value)) !== value
  ) {
    throw new GuestError("Use a real calendar date in YYYY-MM-DD format.");
  }
  return value;
}

function stay(data: Body, today: string) {
  const start = date(data.checkIn);
  const end = date(data.checkOut);
  const count = nights(start, end);
  if (start < today) throw new GuestError("Check-in must be today or later (UTC).");
  if (count < 1 || count > 30) throw new GuestError("Choose a stay of 1 to 30 nights.");
  return { start, end, price: count * room.pricePerNight };
}

function openDatabase() {
  const dir = process.env.DATA_DIR || "./data";
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "bookings.sqlite"));
  db.exec(`
    PRAGMA busy_timeout = 15000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY NOT NULL, guestName TEXT NOT NULL,
      checkIn TEXT NOT NULL, checkOut TEXT NOT NULL, totalPrice INTEGER NOT NULL,
      status TEXT NOT NULL, holdExpiresAt TEXT, refundAmount INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE INDEX IF NOT EXISTS active ON bookings(checkOut, checkIn)
      WHERE status IN ('held','confirmed');
    CREATE INDEX IF NOT EXISTS expiring ON bookings(holdExpiresAt) WHERE status='held';
    CREATE INDEX IF NOT EXISTS queue ON bookings(status);
  `);
  const select = db.prepare("SELECT * FROM bookings WHERE id=?");
  const conflict = db.prepare(`SELECT 1 FROM bookings WHERE status IN ('held','confirmed')
    AND checkOut > ? AND checkIn < ? AND id != ? LIMIT 1`);
  const firstExpiry = db.prepare(`SELECT holdExpiresAt FROM bookings
    WHERE status='held' AND holdExpiresAt <= ? ORDER BY holdExpiresAt LIMIT 1`);
  const expire = db.prepare(`UPDATE bookings SET status='expired', holdExpiresAt=NULL
    WHERE status='held' AND holdExpiresAt=?`);
  const waiting = db.prepare(`SELECT id,checkIn,checkOut FROM bookings
    WHERE status='waiting' AND checkIn >= ? ORDER BY rowid`);
  const confirm = db.prepare("UPDATE bookings SET status='confirmed',holdExpiresAt=NULL WHERE id=?");

  function promote(today: string) {
    for (const row of waiting.all(today)) {
      if (!conflict.get(row.checkIn, row.checkOut, row.id)) confirm.run(row.id);
    }
  }

  // Replay one instant at a time. Merging distinct instants can let an older,
  // longer request jump ahead of a stay that already fit at the first expiry.
  function expireThrough(now: string) {
    for (let due = firstExpiry.get(now); due; due = firstExpiry.get(now)) {
      const time = String(due.holdExpiresAt);
      expire.run(time);
      promote(time.slice(0, 10));
    }
  }

  function get(id: string) {
    const row = select.get(id);
    if (!row) throw new GuestError("We couldn't find that reservation.", 404);
    return row as Booking;
  }

  return { db, conflict, confirm, get, promote, expireThrough };
}

type Store = ReturnType<typeof openDatabase>;
let database: Store | undefined;
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

function availability({ db }: Store, query: URLSearchParams) {
  const from = date(query.get("from"));
  const to = date(query.get("to"));
  if (from >= to || query.getAll("from").length !== 1 || query.getAll("to").length !== 1) {
    throw new GuestError("Choose a start date and a later end date.");
  }
  const busy = db
    .prepare(
      `SELECT checkIn,checkOut FROM bookings WHERE status IN ('held','confirmed')
    AND checkOut > ? AND checkIn < ? ORDER BY checkIn`,
    )
    .all(from, to);
  // Keep even a multi-year calendar bounded in memory. The stream reads only
  // the occupied intervals from this transaction's snapshot.
  let cursor = Date.parse(from);
  const until = Date.parse(to);
  let index = 0;
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      pull(controller) {
        let part = cursor === Date.parse(from) ? '{"nights":[' : "";
        for (let i = 0; i < 512 && cursor < until; i++, cursor += DAY) {
          const day = isoDate(cursor);
          while (index < busy.length && String(busy[index].checkOut) <= day) index++;
          const available = index >= busy.length || String(busy[index].checkIn) > day;
          part += (day === from ? "" : ",") + JSON.stringify({ date: day, available });
        }
        if (cursor === until) part += "]}";
        controller.enqueue(encoder.encode(part));
        if (cursor === until) controller.close();
      },
    }),
    { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
  );
}

function create(store: Store, body: Body, now: number, today: string) {
  const guest = typeof body.guestName === "string" ? body.guestName.trim() : "";
  if (!guest || [...guest].length > 100 || guest.includes("\0")) {
    throw new GuestError("Enter a guest name between 1 and 100 characters.");
  }
  const { hold = false, waitlist = false } = body;
  if (typeof hold !== "boolean" || typeof waitlist !== "boolean" || (hold && waitlist)) {
    throw new GuestError("Hold and waitlist must be true or false. Choose only one.");
  }
  const { start, end, price } = stay(body, today);
  const taken = store.conflict.get(start, end, "");
  if (taken && !waitlist)
    throw new GuestError("Those nights are taken. Try other dates or join the waiting list.", 409);
  const id = randomUUID();
  const status = taken ? "waiting" : hold ? "held" : "confirmed";
  const seconds = Number(process.env.HOLD_SECONDS);
  const expiry = hold ? new Date(now + (seconds > 0 ? seconds : 600) * 1000).toISOString() : null;
  store.db
    .prepare(
      `INSERT INTO bookings
    (id,guestName,checkIn,checkOut,totalPrice,status,holdExpiresAt) VALUES (?,?,?,?,?,?,?)`,
    )
    .run(id, guest, start, end, price, status, expiry);
  return json(store.get(id), 201);
}

function dispatch(store: Store, method: string, path: string[], query: URLSearchParams, body: Body, now: number) {
  const { db, get, promote } = store;
  const today = isoDate(now);
  const [resource, id, action] = path;
  const missing = () => new GuestError("That booking service could not be found.", 404);
  if (resource === "room" && !id && method === "GET") return json(room);
  if (resource === "availability" && !id && method === "GET") return availability(store, query);
  if (resource !== "bookings" || path.length > 3) throw missing();
  if (!id) {
    if (method === "GET") return json({ bookings: db.prepare("SELECT * FROM bookings ORDER BY rowid").all() });
    if (method === "POST") return create(store, body, now, today);
    throw missing();
  }
  const booking = get(id);
  if (action) {
    if (method !== "POST" || action !== "confirm") throw missing();
    if (booking.status === "confirmed") return json(booking);
    if (booking.status !== "held") throw new GuestError("Only an active hold can be confirmed.", 409);
    store.confirm.run(id);
  } else if (method === "PATCH") {
    const { start, end, price } = stay(body, today);
    if (booking.status !== "confirmed") throw new GuestError("Only a confirmed stay can be moved.", 409);
    if (store.conflict.get(start, end, id))
      throw new GuestError("Those nights are taken. Your stay hasn't changed.", 409);
    db.prepare("UPDATE bookings SET checkIn=?,checkOut=?,totalPrice=? WHERE id=?").run(start, end, price, id);
    promote(today);
  } else if (method === "DELETE") {
    if (booking.status === "cancelled") return json(booking);
    if (booking.status === "expired") throw new GuestError("This hold has already expired.", 409);
    db.prepare("UPDATE bookings SET status='cancelled',holdExpiresAt=NULL,refundAmount=? WHERE id=?").run(
      refund(booking, today),
      id,
    );
    if (booking.status !== "waiting") promote(today);
  } else if (method !== "GET") throw missing();
  return json(get(id));
}

export async function handle(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const { method } = request;
  try {
    let body: Body = {};
    if (method === "PATCH" || (method === "POST" && path.length === 1)) {
      const data = await request.json().catch(() => null);
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new GuestError("Send the reservation details as a JSON object.");
      }
      body = data;
    }
    const store = (database ??= openDatabase());
    // Acquire the writer lock before reading the clock or checking availability.
    // No await between BEGIN and COMMIT, including on the conflict path.
    store.db.exec("BEGIN IMMEDIATE");
    try {
      const now = Date.now();
      store.expireThrough(new Date(now).toISOString());
      const response = dispatch(store, method, path, new URL(request.url).searchParams, body, now);
      store.db.exec("COMMIT");
      return response;
    } catch (error) {
      // Guest errors happen before any guest mutation. Keep expiry work even
      // when, for example, a guest just missed the confirmation deadline.
      store.db.exec(error instanceof GuestError ? "COMMIT" : "ROLLBACK");
      throw error;
    }
  } catch (error) {
    if (error instanceof GuestError) return json({ error: error.message }, error.status);
    console.error("Reservation service error", error);
    return json({ error: "The reservation service is temporarily unavailable. Please try again." }, 500);
  }
}
