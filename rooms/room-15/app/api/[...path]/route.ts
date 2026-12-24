import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const room = {
  name: "The Drift",
  description:
    "A circular walnut suite overlooking a garden of drifting moon jellies.",
  pricePerNight: 42000,
};
const day = 86400000;
const date = (t: number) => new Date(t).toISOString().slice(0, 10);
function valid(s: unknown): s is string {
  return (
    typeof s === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(s) &&
    !s.startsWith("0000") &&
    Number.isFinite(Date.parse(s)) &&
    date(Date.parse(s)) === s
  );
}
type Stay = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: string;
  holdExpiresAt: string | null;
  refundAmount: number;
};
let connection: DatabaseSync;
function database() {
  if (!connection) {
    const dir = process.env.DATA_DIR || "./data";
    mkdirSync(dir, { recursive: true });
    const db = new DatabaseSync(join(dir, "drift.sqlite"));
    db.exec(
      "PRAGMA busy_timeout=10000; CREATE TABLE IF NOT EXISTS stays(seq INTEGER PRIMARY KEY,id TEXT UNIQUE,body TEXT NOT NULL)",
    );
    connection = db;
  }
  return connection;
}
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const error = (error: string, status = 400) => json({ error }, status);
async function handle(req: Request) {
  const { pathname, searchParams } = new URL(req.url);
  const [, , route, id, action, extra] = pathname.split("/");
  const method = req.method;
  if (method === "GET" && route === "room" && !id) return json(room);
  let body: Record<string, unknown> = {};
  if (method === "PATCH" || (method === "POST" && !id)) {
    try {
      body = await req.json();
    } catch {
      return error("Please send valid JSON.");
    }
    if (!body || typeof body !== "object" || Array.isArray(body))
      return error("Please send a booking object.");
  }
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now(),
      today = date(now);
    const stays: Stay[] = db
      .prepare("SELECT body FROM stays ORDER BY seq")
      .all()
      .map((r) => JSON.parse(String(r.body)));
    const save = (s: Stay) =>
      db
        .prepare("UPDATE stays SET body=? WHERE id=?")
        .run(JSON.stringify(s), s.id);
    const free = (a: string, b: string, except?: Stay) =>
      !stays.some(
        (s) =>
          s !== except &&
          (s.status === "held" || s.status === "confirmed") &&
          s.checkIn < b &&
          s.checkOut > a,
      );
    function promote(on: string) {
      for (const s of stays)
        if (
          s.status === "waiting" &&
          s.checkIn >= on &&
          free(s.checkIn, s.checkOut)
        ) {
          s.status = "confirmed";
          save(s);
        }
    }
    const expiries = [
      ...new Set(
        stays.flatMap((s) =>
          s.holdExpiresAt && Date.parse(s.holdExpiresAt) <= now
            ? [s.holdExpiresAt]
            : [],
        ),
      ),
    ].sort();
    for (const time of expiries) {
      for (const s of stays)
        if (s.holdExpiresAt === time) {
          s.status = "expired";
          s.holdExpiresAt = null;
          save(s);
        }
      promote(time.slice(0, 10));
    }
    function processRequest() {
      if (route === "availability" && !id && method === "GET") {
        const a = searchParams.get("from"),
          b = searchParams.get("to");
        if (!valid(a) || !valid(b) || a >= b)
          return error("Choose valid dates with the end after the start.");
        const nights = [];
        for (let t = Date.parse(a); t < Date.parse(b); t += day)
          nights.push({
            date: date(t),
            available: free(date(t), date(t + day)),
          });
        return json({ nights });
      }
      const missing = () => error("Booking not found.", 404);
      if (
        route !== "bookings" ||
        extra ||
        (action && (action !== "confirm" || method !== "POST"))
      )
        return missing();
      if (!id && method === "GET") return json({ bookings: stays });
      const s = stays.find((v) => v.id === id);
      if (id && !s) return missing();
      const conflict = () =>
        error("This booking cannot be changed in its current state.", 409);
      if (s) {
        if (method === "GET") return json(s);
        if (method === "POST" && action === "confirm") {
          if (s.status === "confirmed") return json(s);
          if (s.status !== "held") return conflict();
          s.status = "confirmed";
          s.holdExpiresAt = null;
          save(s);
          return json(s);
        }
        if (method === "DELETE") {
          if (s.status === "cancelled") return json(s);
          if (s.status === "expired") return conflict();
          const days = (Date.parse(s.checkIn) - Date.parse(today)) / day;
          if (s.status === "confirmed")
            s.refundAmount =
              days >= 7
                ? s.totalPrice
                : days >= 2
                  ? Math.floor(s.totalPrice / 2)
                  : 0;
          s.status = "cancelled";
          s.holdExpiresAt = null;
          save(s);
          promote(today);
          return json(s);
        }
      }
      if (!((method === "POST" && !id) || (method === "PATCH" && s)))
        return missing();
      const {
        checkIn: a,
        checkOut: b,
        guestName,
        hold = false,
        waitlist = false,
      } = body;
      if (
        !valid(a) ||
        !valid(b) ||
        a < today ||
        a >= b ||
        Date.parse(b) - Date.parse(a) > 30 * day
      )
        return error("Choose 1–30 nights starting today or later (UTC).");
      const totalPrice =
        ((Date.parse(b) - Date.parse(a)) / day) * room.pricePerNight;
      const available = free(a, b, s);
      const taken = () => error("Those nights are unavailable.", 409);
      if (s) {
        if (s.status !== "confirmed") return conflict();
        if (!available) return taken();
        Object.assign(s, { checkIn: a, checkOut: b, totalPrice });
        save(s);
        promote(today);
        return json(s);
      }
      if (
        typeof guestName !== "string" ||
        !guestName.trim() ||
        [...guestName.trim()].length > 100
      )
        return error("Enter a guest name of 1–100 characters.");
      if (
        typeof hold !== "boolean" ||
        typeof waitlist !== "boolean" ||
        (hold && waitlist)
      )
        return error("Hold and waitlist must be booleans. Choose at most one.");
      if (!available && !waitlist) return taken();
      const stay: Stay = {
        id: crypto.randomUUID(),
        guestName: guestName.trim(),
        checkIn: a,
        checkOut: b,
        totalPrice,
        status: !available ? "waiting" : hold ? "held" : "confirmed",
        holdExpiresAt: hold
          ? new Date(
              now + 1000 * Number(process.env.HOLD_SECONDS || 600),
            ).toISOString()
          : null,
        refundAmount: 0,
      };
      db.prepare("INSERT INTO stays(id,body) VALUES(?,?)").run(
        stay.id,
        JSON.stringify(stay),
      );
      return json(stay, 201);
    }
    const response = processRequest();
    db.exec("COMMIT");
    return response;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
