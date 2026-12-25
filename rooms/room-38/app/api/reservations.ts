import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { addDays, isoDay, nights, refund, room, type Booking } from "../hotel";

let connection: DatabaseSync | undefined;
function database() {
  if (connection) return connection;
  const dir = process.env.DATA_DIR || "./data";
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "northstar.sqlite"));
  db.exec(`
    PRAGMA busy_timeout = 15000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY NOT NULL,
      guestName TEXT NOT NULL,
      checkIn TEXT NOT NULL,
      checkOut TEXT NOT NULL,
      totalPrice INTEGER NOT NULL,
      status TEXT NOT NULL,
      holdExpiresAt TEXT,
      refundAmount INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS byExpiry ON bookings(holdExpiresAt) WHERE status='held';
    CREATE INDEX IF NOT EXISTS active ON bookings(checkOut, checkIn)
      WHERE status IN ('held', 'confirmed');
    CREATE INDEX IF NOT EXISTS queue ON bookings(status);
  `);
  connection = db;
  return db;
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000"))
    return false;
  const time = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(time) && isoDay(time) === value;
}

const ok = (value: unknown, status = 200) => ({ value, status });
const error = (status: number, message: string) => ok({ error: message }, status);
const missing = () => error(404, "We couldn't find that reservation.");
const conflict = () =>
  error(
    409,
    "The suite is taken for some of those nights. Please choose other dates or join the waiting list.",
  );

type Json = Record<string, unknown>;

export function run(method: string, path: string[], search: URLSearchParams, body: Json) {
  const db = database();
  // Read the clock only after acquiring the write lock. No competing request can
  // claim freed inventory between a release and all the resulting promotions.
  db.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now();
    const today = isoDay(now);
    const overlap = db.prepare(`SELECT 1 FROM bookings WHERE status IN ('held', 'confirmed')
      AND checkOut > ? AND checkIn < ? AND id <> ? LIMIT 1`);
    const taken = (start: string, end: string, ignore = "") => !!overlap.get(start, end, ignore);
    const lookup = db.prepare("SELECT * FROM bookings WHERE id = ?");
    const get = (id: string) => lookup.get(id) as Booking | undefined;

    function promote(on: string) {
      const queue = db
        .prepare("SELECT * FROM bookings WHERE status='waiting' AND checkIn >= ? ORDER BY rowid")
        .all(on) as Booking[];
      const confirm = db.prepare("UPDATE bookings SET status='confirmed' WHERE id=?");
      for (const item of queue) if (!taken(item.checkIn, item.checkOut)) confirm.run(item.id);
    }
    // Replay distinct deadlines in order, even after downtime. A later hold
    // still blocks the longer stays in the queue at an earlier deadline.
    const deadlines = db
      .prepare(
        `SELECT DISTINCT holdExpiresAt AS at FROM bookings
      WHERE status='held' AND holdExpiresAt <= ? ORDER BY holdExpiresAt`,
      )
      .all(new Date(now).toISOString());
    for (const { at } of deadlines) {
      db.prepare(
        "UPDATE bookings SET status='expired', holdExpiresAt=NULL WHERE status='held' AND holdExpiresAt=?",
      ).run(at);
      promote(String(at).slice(0, 10));
    }

    function serve() {
      const [resource, id, action] = path;
      if (method === "GET" && path.length === 1) {
        if (resource === "room") return ok(room);
        if (resource === "availability") {
          const from = search.get("from"),
            to = search.get("to");
          if (!validDate(from) || !validDate(to) || from >= to)
            return error(400, "Enter real dates in YYYY-MM-DD format, with 'to' after 'from'.");
          const reserved = db
            .prepare(
              `SELECT checkIn, checkOut FROM bookings
            WHERE status IN ('held', 'confirmed') AND checkOut > ? AND checkIn < ? ORDER BY checkIn`,
            )
            .all(from, to) as Pick<Booking, "checkIn" | "checkOut">[];
          let next = 0;
          return ok({
            nights: Array.from({ length: nights(from, to) }, (_, i) => {
              const date = addDays(from, i);
              while (next < reserved.length && reserved[next].checkOut <= date) next++;
              return { date, available: !reserved[next] || date < reserved[next].checkIn };
            }),
          });
        }
        if (resource === "bookings")
          return ok({ bookings: db.prepare("SELECT * FROM bookings ORDER BY rowid").all() });
      }
      if (
        resource !== "bookings" ||
        path.length > 3 ||
        (action && (method !== "POST" || action !== "confirm"))
      )
        return missing();
      const booking = id && get(id);
      if (id && !booking) return missing();

      if (method === "GET" && booking) return ok(booking);
      if (method === "POST" && action === "confirm" && booking) {
        if (booking.status === "confirmed") return ok(booking);
        if (booking.status !== "held") return error(409, "Only an active hold can be confirmed.");
        db.prepare("UPDATE bookings SET status='confirmed', holdExpiresAt=NULL WHERE id=?").run(id);
        return ok(get(id));
      }
      if (method === "DELETE" && booking) {
        if (booking.status === "cancelled") return ok(booking);
        if (booking.status === "expired") return error(409, "This hold has already expired.");
        db.prepare(
          "UPDATE bookings SET status='cancelled', holdExpiresAt=NULL, refundAmount=? WHERE id=?",
        ).run(refund(booking, today), id);
        if (booking.status !== "waiting") promote(today);
        return ok(get(id));
      }

      if ((method === "POST" && !id) || (method === "PATCH" && booking)) {
        const { checkIn, checkOut } = body;
        if (!validDate(checkIn) || !validDate(checkOut))
          return error(400, "Enter real check-in and check-out dates in YYYY-MM-DD format.");
        if (checkIn < today) return error(400, "Check-in must be today or later (UTC).");
        const count = nights(checkIn, checkOut);
        if (count < 1 || count > 30) return error(400, "A stay must be between 1 and 30 nights.");
        const total = room.pricePerNight * count;
        if (booking) {
          if (booking.status !== "confirmed") return error(409, "Only confirmed stays can be moved.");
          if (taken(checkIn, checkOut, id)) return conflict();
          db.prepare("UPDATE bookings SET checkIn=?, checkOut=?, totalPrice=? WHERE id=?").run(
            checkIn,
            checkOut,
            total,
            id,
          );
          promote(today);
          return ok(get(id));
        }
        const { guestName, hold = false, waitlist = false } = body;
        if (typeof guestName !== "string" || !guestName.trim() || Array.from(guestName.trim()).length > 100)
          return error(400, "Enter a guest name between 1 and 100 characters.");
        if (typeof hold !== "boolean" || typeof waitlist !== "boolean")
          return error(400, "Hold and waitlist must be true or false.");
        if (hold && waitlist) return error(400, "Choose either a hold or the waiting list.");
        const busy = taken(checkIn, checkOut);
        if (busy && !waitlist) return conflict();
        const status = busy ? "waiting" : hold ? "held" : "confirmed";
        const expires = hold
          ? new Date(now + Number(process.env.HOLD_SECONDS || 600) * 1000).toISOString()
          : null;
        const key = randomUUID();
        db.prepare(
          `INSERT INTO bookings (id, guestName, checkIn, checkOut, totalPrice, status, holdExpiresAt)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(key, guestName.trim(), checkIn, checkOut, total, status, expires);
        return ok(get(key), 201);
      }
      return missing();
    }
    const result = serve();
    db.exec("COMMIT");
    return result;
  } catch (reason) {
    db.exec("ROLLBACK");
    throw reason;
  }
}
