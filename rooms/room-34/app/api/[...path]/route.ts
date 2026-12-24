import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
export const dynamic = "force-dynamic";
const room = {
  name: "The Midnight Express",
  description: "A private Christmas sleeper through the snowy Alps.",
  pricePerNight: 28000,
};
const day = 86400000;
const date = (n: number) => new Date(n).toISOString().slice(0, 10);
function parse(s: unknown) {
  if (
    typeof s !== "string" ||
    !/^\d{4}-\d\d-\d\d$/.test(s) ||
    s.startsWith("0000")
  )
    return NaN;
  const t = Date.parse(s);
  return Number.isFinite(t) && date(t) === s ? t : NaN;
}
type Booking = {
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
async function handle(
  req: Request,
  ctx: { params: Promise<{ path: string[] }> },
) {
  const { path } = await ctx.params;
  const [route, id, action] = path;
  const method = req.method;
  const body =
    method === "PATCH" || (method === "POST" && !id)
      ? await req.json().catch(() => null)
      : null;
  const dir = process.env.DATA_DIR || "./data";
  if (!connection) {
    mkdirSync(dir, { recursive: true });
    const db = new DatabaseSync(join(dir, "hotel.sqlite"));
    db.exec(
      "PRAGMA busy_timeout=15000; CREATE TABLE IF NOT EXISTS bookings(id TEXT PRIMARY KEY, data TEXT NOT NULL)",
    );
    connection = db;
  }
  const db = connection;
  db.exec("BEGIN IMMEDIATE");
  try {
    const now = Date.now(),
      today = date(now);
    const all: Booking[] = db
      .prepare("SELECT data FROM bookings ORDER BY rowid")
      .all()
      .map((r) => JSON.parse(String(r.data)));
    const save = db.prepare(
      "INSERT INTO bookings VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
    );
    function persist(b: Booking) {
      save.run(b.id, JSON.stringify(b));
    }
    const free = (a: string, z: string, except?: Booking) =>
      !all.some(
        (b) =>
          b !== except &&
          ["held", "confirmed"].includes(b.status) &&
          b.checkIn < z &&
          b.checkOut > a,
      );
    function promote(on: string) {
      for (const b of all)
        if (
          b.status === "waiting" &&
          b.checkIn >= on &&
          free(b.checkIn, b.checkOut)
        ) {
          b.status = "confirmed";
          persist(b);
        }
    }
    const times = new Set(
      all.flatMap((b) =>
        b.holdExpiresAt && Date.parse(b.holdExpiresAt) <= now
          ? [b.holdExpiresAt]
          : [],
      ),
    );
    for (const t of [...times].sort()) {
      for (const b of all)
        if (b.holdExpiresAt === t) {
          b.status = "expired";
          b.holdExpiresAt = null;
          persist(b);
        }
      promote(t.slice(0, 10));
    }
    function respond(data: unknown, status = 200) {
      db.exec("COMMIT");
      return Response.json(data, {
        status,
        headers: { "Cache-Control": "no-store" },
      });
    }
    const error = (error: string, status = 400) => respond({ error }, status);
    const missing = () => error("Reservation or page not found.", 404);
    if (route === "room" && path.length === 1 && method === "GET")
      return respond(room);
    if (route === "availability" && path.length === 1 && method === "GET") {
      const q = new URL(req.url).searchParams,
        a = parse(q.get("from")),
        z = parse(q.get("to"));
      if (!(a < z))
        return error("Enter valid dates with the end after the start.");
      const nights = [];
      for (let t = a; t < z; t += day)
        nights.push({ date: date(t), available: free(date(t), date(t + day)) });
      return respond({ nights });
    }
    if (
      route !== "bookings" ||
      path.length > 3 ||
      (action && (action !== "confirm" || method !== "POST"))
    )
      return missing();
    const b = all.find((x) => x.id === id);
    if (id && !b) return missing();
    if (method === "GET") return respond(b || { bookings: all });
    if (b && method === "DELETE") {
      if (b.status === "expired") return error("This hold has expired.", 409);
      if (b.status !== "cancelled") {
        const days = (parse(b.checkIn) - parse(today)) / day;
        if (b.status === "confirmed")
          b.refundAmount =
            days >= 7
              ? b.totalPrice
              : days >= 2
                ? Math.floor(b.totalPrice / 2)
                : 0;
        b.status = "cancelled";
        b.holdExpiresAt = null;
        persist(b);
        promote(today);
      }
      return respond(b);
    }
    if (b && action) {
      if (!["confirmed", "held"].includes(b.status))
        return error("Only active holds can be confirmed.", 409);
      b.status = "confirmed";
      b.holdExpiresAt = null;
      persist(b);
      return respond(b);
    }
    if (b ? method !== "PATCH" : method !== "POST") return missing();
    const {
      checkIn,
      checkOut,
      guestName,
      hold = false,
      waitlist = false,
    } = body || {};
    const nights = (parse(checkOut) - parse(checkIn)) / day;
    if (!(nights >= 1 && nights <= 30 && checkIn >= today))
      return error(
        "Choose 1–30 nights starting today or later, using valid YYYY-MM-DD dates.",
      );
    const totalPrice = nights * room.pricePerNight;
    const available = free(checkIn, checkOut, b);
    const conflict = () => error("These nights are already reserved.", 409);
    if (b) {
      if (b.status !== "confirmed")
        return error("Only confirmed stays can be moved.", 409);
      if (!available) return conflict();
      Object.assign(b, { checkIn, checkOut, totalPrice });
      persist(b);
      promote(today);
      return respond(b);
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
      return error(
        "Hold and waitlist must be booleans and cannot both be true.",
      );
    if (!available && !waitlist) return conflict();
    const created = {
      id: randomUUID(),
      guestName: guestName.trim(),
      checkIn,
      checkOut,
      totalPrice,
      status: hold ? "held" : available ? "confirmed" : "waiting",
      holdExpiresAt: hold
        ? new Date(
            now + Number(process.env.HOLD_SECONDS ?? 600) * 1000,
          ).toISOString()
        : null,
      refundAmount: 0,
    };
    persist(created);
    return respond(created, 201);
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export { handle as GET, handle as PATCH, handle as POST, handle as DELETE };
