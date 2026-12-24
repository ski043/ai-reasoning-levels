import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const room = {
  name: "The Evergreen",
  description:
    "A private Christmas sleeper aboard the Midnight Limited, high in the snowy Alps.",
  pricePerNight: 28500,
};
const day = 86400000;
let connection: DatabaseSync | undefined;
function database() {
  if (!connection) {
    const dir = process.env.DATA_DIR || "./data";
    mkdirSync(dir, { recursive: true });
    const db = new DatabaseSync(join(dir, "stays.sqlite"));
    db.exec(`PRAGMA busy_timeout=15000;
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS stays(
        seq INTEGER PRIMARY KEY, id TEXT UNIQUE, guestName TEXT,
        checkIn TEXT, checkOut TEXT, totalPrice INTEGER, status TEXT,
        holdExpiresAt TEXT, refundAmount INTEGER DEFAULT 0);
      CREATE INDEX IF NOT EXISTS occupancy ON stays(status,checkOut,checkIn);
      CREATE INDEX IF NOT EXISTS deadlines ON stays(holdExpiresAt) WHERE status='held';`);
    connection = db;
  }
  return connection;
}
const fields =
  "id,guestName,checkIn,checkOut,totalPrice,status,holdExpiresAt,refundAmount";
type Stay = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  status: string;
  totalPrice: number;
  refundAmount: number;
  holdExpiresAt: string | null;
};
const iso = (time: number) => new Date(time).toISOString();
const date = (time: number) => iso(time).slice(0, 10);
function valid(s: unknown): s is string {
  return (
    typeof s === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(s) &&
    !s.startsWith("0000") &&
    Number.isFinite(Date.parse(s)) &&
    date(Date.parse(s)) === s
  );
}
const error = (message: string, status = 400) =>
  Response.json({ error: message }, { status });
const ok = (data: unknown, status = 200) => Response.json(data, { status });

function dispatch(
  db: DatabaseSync,
  req: Request,
  path: string[],
  body: Record<string, unknown> | null,
) {
  const now = Date.now(),
    today = date(now);
  const occupied = db.prepare(
    "SELECT 1 FROM stays WHERE status IN ('held','confirmed') AND checkOut>? AND checkIn<? AND id<>? LIMIT 1",
  );
  const promote = (on: string) => {
    const waiting = db
      .prepare(
        "SELECT id,checkIn,checkOut FROM stays WHERE status='waiting' AND checkIn>=? ORDER BY seq",
      )
      .all(on);
    for (const w of waiting)
      if (!occupied.get(w.checkIn, w.checkOut, "")) {
        db.prepare("UPDATE stays SET status='confirmed' WHERE id=?").run(w.id);
      }
  };
  // Replay simultaneous releases as one event, even after downtime.
  for (const { holdExpiresAt: t } of db
    .prepare(
      "SELECT DISTINCT holdExpiresAt FROM stays WHERE status='held' AND holdExpiresAt<=? ORDER BY holdExpiresAt",
    )
    .all(iso(now))) {
    db.prepare(
      "UPDATE stays SET status='expired',holdExpiresAt=NULL WHERE status='held' AND holdExpiresAt=?",
    ).run(t);
    promote(String(t).slice(0, 10));
  }
  const [resource, id, action] = path,
    method = req.method;
  const missing = () => error("Reservation or route not found.", 404);
  if (resource === "room" && path.length === 1 && method === "GET")
    return ok(room);
  if (resource === "availability" && path.length === 1 && method === "GET") {
    const q = new URL(req.url).searchParams,
      from = q.get("from"),
      to = q.get("to");
    if (!valid(from) || !valid(to) || from >= to)
      return error("Enter valid dates with from before to.");
    const busy = new Set<string>();
    for (const row of db
      .prepare(
        "SELECT checkIn,checkOut FROM stays WHERE status IN ('held','confirmed') AND checkOut>? AND checkIn<?",
      )
      .all(from, to)) {
      for (
        let i = Date.parse(String(row.checkIn));
        i < Date.parse(String(row.checkOut));
        i += day
      )
        busy.add(date(i));
    }
    const nights = [];
    for (let i = Date.parse(from); i < Date.parse(to); i += day)
      nights.push({ date: date(i), available: !busy.has(date(i)) });
    return ok({ nights });
  }
  if (
    resource !== "bookings" ||
    path.length > 3 ||
    (action && (action !== "confirm" || method !== "POST"))
  )
    return missing();
  const read = (key: string) =>
    db.prepare("SELECT " + fields + " FROM stays WHERE id=?").get(key) as
      Stay | undefined;
  const current = id ? read(id) : undefined;
  if (id && !current) return missing();
  if (method === "GET")
    return ok(
      current ?? {
        bookings: db
          .prepare("SELECT " + fields + " FROM stays ORDER BY seq")
          .all(),
      },
    );
  if (current && action === "confirm") {
    if (current.status === "confirmed") return ok(current);
    if (current.status !== "held")
      return error("Only a live hold can be confirmed.", 409);
    db.prepare(
      "UPDATE stays SET status='confirmed',holdExpiresAt=NULL WHERE id=?",
    ).run(id);
    return ok(read(id));
  }
  if (current && method === "DELETE") {
    if (current.status === "expired")
      return error("This hold has expired.", 409);
    if (current.status === "cancelled") return ok(current);
    const days = (Date.parse(current.checkIn) - Date.parse(today)) / day;
    const refund =
      current.status !== "confirmed"
        ? 0
        : days >= 7
          ? current.totalPrice
          : days >= 2
            ? Math.floor(current.totalPrice / 2)
            : 0;
    db.prepare(
      "UPDATE stays SET status='cancelled',holdExpiresAt=NULL,refundAmount=? WHERE id=?",
    ).run(refund, id);
    if (current.status !== "waiting") promote(today);
    return ok(read(id));
  }
  if (current ? method !== "PATCH" : method !== "POST") return missing();
  if (!body) return error("Send a JSON object with your stay details.");
  const { checkIn, checkOut, guestName, hold = false, waitlist = false } = body;
  if (!valid(checkIn) || !valid(checkOut) || checkIn < today)
    return error("Choose real calendar dates starting today or later (UTC).");
  const count = (Date.parse(checkOut) - Date.parse(checkIn)) / day;
  if (count < 1 || count > 30) return error("Choose a stay of 1 to 30 nights.");
  const price = count * room.pricePerNight;
  const busy = occupied.get(checkIn, checkOut, id || "");
  const conflict = () => error("Those nights are already reserved.", 409);
  if (current) {
    if (current.status !== "confirmed")
      return error("Only confirmed stays can be moved.", 409);
    if (busy) return conflict();
    db.prepare(
      "UPDATE stays SET checkIn=?,checkOut=?,totalPrice=? WHERE id=?",
    ).run(checkIn, checkOut, price, id);
    promote(today);
    return ok(read(id));
  }
  if (
    typeof guestName !== "string" ||
    !guestName.trim() ||
    Array.from(guestName.trim()).length > 100
  )
    return error("Enter a guest name of 1 to 100 characters.");
  if (
    typeof hold !== "boolean" ||
    typeof waitlist !== "boolean" ||
    (hold && waitlist)
  )
    return error("Hold and waitlist must be booleans. Select at most one.");
  if (busy && !waitlist) return conflict();
  const key = crypto.randomUUID();
  db.prepare(
    "INSERT INTO stays(id,guestName,checkIn,checkOut,totalPrice,status,holdExpiresAt) VALUES(?,?,?,?,?,?,?)",
  ).run(
    key,
    guestName.trim(),
    checkIn,
    checkOut,
    price,
    busy ? "waiting" : hold ? "held" : "confirmed",
    hold ? iso(now + 1000 * Number(process.env.HOLD_SECONDS || 600)) : null,
  );
  return ok(read(key), 201);
}
async function handle(req: Request, ctx: RouteContext<"/api/[...path]">) {
  const { path } = await ctx.params;
  const body =
    req.method === "PATCH" || (req.method === "POST" && path.length === 1)
      ? await req.json().catch(() => null)
      : null;
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const response = dispatch(
      db,
      req,
      path,
      body && typeof body === "object" && !Array.isArray(body) ? body : null,
    );
    db.exec("COMMIT");
    return response;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
