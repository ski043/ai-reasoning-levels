import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const room = {
  name: "Moonrise",
  description:
    "A midnight suite high above the city, with a private stargazing balcony.",
  pricePerNight: 25800,
};
const day = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
function fail(error: string, status = 400): never {
  throw Response.json({ error }, { status });
}
function date(s: unknown) {
  if (
    typeof s !== "string" ||
    !/^\d{4}-\d\d-\d\d$/.test(s) ||
    !Number.isFinite(Date.parse(s)) ||
    iso(Date.parse(s)) !== s ||
    s.startsWith("0000")
  )
    fail("Enter a valid calendar date in YYYY-MM-DD format.");
  return Date.parse(s);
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
    const db = new DatabaseSync(join(dir, "moon.sqlite"));
    db.exec(
      "PRAGMA busy_timeout=10000; CREATE TABLE IF NOT EXISTS stays(seq INTEGER PRIMARY KEY, id TEXT UNIQUE, content TEXT NOT NULL)",
    );
    connection = db;
  }
  return connection;
}
async function handle(req: Request, ctx: RouteContext<"/api/[...path]">) {
  const { path } = await ctx.params;
  const [resource, id, action] = path;
  const method = req.method;
  const body =
    method === "PATCH" || (method === "POST" && !id)
      ? await req.json().catch(() => null)
      : null;
  const db = database();
  let commit = true;
  db.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now(),
      today = iso(now);
    const rows = db
      .prepare("SELECT content FROM stays ORDER BY seq")
      .all()
      .map((r) => JSON.parse(String(r.content)) as Stay);
    const save = (s: Stay) =>
      db
        .prepare(
          "INSERT INTO stays(id,content) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET content=excluded.content",
        )
        .run(s.id, JSON.stringify(s));
    const busy = (a: string, b: string, except?: Stay) =>
      rows.some(
        (s) =>
          s !== except &&
          ["held", "confirmed"].includes(s.status) &&
          s.checkIn < b &&
          s.checkOut > a,
      );
    function promote(on: string) {
      for (const s of rows)
        if (
          s.status === "waiting" &&
          s.checkIn >= on &&
          !busy(s.checkIn, s.checkOut)
        ) {
          s.status = "confirmed";
          save(s);
        }
    }
    const expired = rows
      .filter((s) => s.holdExpiresAt && Date.parse(s.holdExpiresAt) <= now)
      .sort((a, b) => a.holdExpiresAt!.localeCompare(b.holdExpiresAt!));
    for (const [i, s] of expired.entries()) {
      const at = s.holdExpiresAt!;
      s.status = "expired";
      s.holdExpiresAt = null;
      save(s);
      if (expired[i + 1]?.holdExpiresAt !== at) promote(at.slice(0, 10));
    }
    function dates() {
      const { checkIn, checkOut } = body || {};
      const nights = (date(checkOut) - date(checkIn)) / day;
      if (checkIn < today || nights < 1 || nights > 30)
        fail("Choose 1 to 30 nights starting today or later.");
      return { checkIn, checkOut, totalPrice: nights * room.pricePerNight };
    }
    const ok = Response.json.bind(Response);
    if (resource === "room" && path.length === 1 && method === "GET")
      return ok(room);
    if (resource === "availability" && path.length === 1 && method === "GET") {
      const q = new URL(req.url).searchParams,
        a = date(q.get("from")),
        b = date(q.get("to"));
      if (b <= a) fail("End date must be after start date.");
      const nights = [];
      for (let t = a; t < b; t += day)
        nights.push({ date: iso(t), available: !busy(iso(t), iso(t + day)) });
      return ok({ nights });
    }
    if (resource !== "bookings" || path.length > 3)
      fail("Unknown endpoint.", 404);
    if (!id && method === "GET") return ok({ bookings: rows });
    if (!id && method === "POST") {
      const stay = dates();
      const { guestName, hold = false, waitlist = false } = body;
      if (
        typeof guestName !== "string" ||
        !guestName.trim() ||
        Array.from(guestName.trim()).length > 100
      )
        fail("Enter a name of 1 to 100 characters.");
      if (
        typeof hold !== "boolean" ||
        typeof waitlist !== "boolean" ||
        (hold && waitlist)
      )
        fail("Choose either hold or waiting list using true or false.");
      const taken = busy(stay.checkIn, stay.checkOut);
      if (taken && !waitlist) fail("These nights are already reserved.", 409);
      const s = {
        id: crypto.randomUUID(),
        guestName: guestName.trim(),
        ...stay,
        status: taken ? "waiting" : hold ? "held" : "confirmed",
        holdExpiresAt: hold
          ? new Date(
              now + 1000 * Number(process.env.HOLD_SECONDS || 600),
            ).toISOString()
          : null,
        refundAmount: 0,
      };
      save(s);
      return ok(s, { status: 201 });
    }
    const s = rows.find((r) => r.id === id);
    if (!s) fail("Booking not found.", 404);
    if (action === "confirm" && method === "POST") {
      if (!["confirmed", "held"].includes(s.status))
        fail("This reservation cannot be confirmed.", 409);
      s.status = "confirmed";
      s.holdExpiresAt = null;
      save(s);
    } else if (action) fail("Unknown action.", 404);
    else if (method === "PATCH") {
      const stay = dates();
      if (s.status !== "confirmed" || busy(stay.checkIn, stay.checkOut, s))
        fail("Only confirmed stays can move to available dates.", 409);
      Object.assign(s, stay);
      save(s);
      promote(today);
    } else if (method === "DELETE") {
      if (s.status === "expired") fail("This hold has expired.", 409);
      if (s.status === "confirmed") {
        const days = (date(s.checkIn) - date(today)) / day;
        s.refundAmount =
          days >= 7
            ? s.totalPrice
            : days >= 2
              ? Math.floor(s.totalPrice / 2)
              : 0;
      }
      s.status = "cancelled";
      s.holdExpiresAt = null;
      save(s);
      promote(today);
    } else if (method !== "GET") fail("Unknown action.", 404);
    return ok(s);
  } catch (e) {
    if (e instanceof Response) return e;
    commit = false;
    db.exec("ROLLBACK");
    throw e;
  } finally {
    if (commit) db.exec("COMMIT");
  }
}
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
