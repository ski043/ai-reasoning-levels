import { DatabaseSync } from "node:sqlite"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import { Booking, DAY, Night, nightsBetween, refund, room, utcDate } from "../stay"

let connection: DatabaseSync | undefined
function database() {
  if (connection) return connection
  const dir = process.env.DATA_DIR || "./data"
  mkdirSync(dir, { recursive: true })
  const db = new DatabaseSync(join(dir, "starlight.sqlite"))
  db.exec(`
    PRAGMA busy_timeout=15000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS bookings (
      seq INTEGER PRIMARY KEY,
      id TEXT UNIQUE NOT NULL,
      guestName TEXT NOT NULL,
      checkIn TEXT NOT NULL,
      checkOut TEXT NOT NULL,
      totalPrice INTEGER NOT NULL,
      status TEXT NOT NULL,
      holdExpiresAt TEXT,
      refundAmount INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS queue ON bookings(status,seq);
    CREATE INDEX IF NOT EXISTS deadlines ON bookings(holdExpiresAt) WHERE status='held';
    CREATE TABLE IF NOT EXISTS occupied (
      night TEXT PRIMARY KEY,
      id TEXT NOT NULL REFERENCES bookings(id)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS guest_nights ON occupied(id);
  `)
  connection = db
  return db
}

export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

function validDate(d: unknown): d is string {
  return (
    typeof d === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(d) &&
    d >= "0001-01-01" &&
    Number.isFinite(Date.parse(d)) &&
    utcDate(Date.parse(d)) === d
  )
}
function dates(start: unknown, end: unknown, today?: string) {
  if (!validDate(start) || !validDate(end)) throw new Problem(400, "Enter real dates in YYYY-MM-DD format.")
  if (end <= start) throw new Problem(400, "The end date must be after the start date.")
  const nights = nightsBetween(start, end)
  if (today && start < today) throw new Problem(400, "Check-in cannot be in the past.")
  if (today && nights > 30) throw new Problem(400, "A stay can be at most 30 nights.")
  return { checkIn: start, checkOut: end, totalPrice: nights * room.pricePerNight }
}

type Range = Pick<Booking, "checkIn" | "checkOut">
const projection = "id,guestName,checkIn,checkOut,totalPrice,status,holdExpiresAt,refundAmount"

class Desk {
  constructor(
    readonly db: DatabaseSync,
    readonly now: number,
  ) {}
  readonly today = utcDate(this.now)
  readonly clash = this.db.prepare(
    "SELECT 1 FROM occupied WHERE night >= ? AND night < ? AND id <> ? LIMIT 1",
  )
  readonly assign = this.db.prepare("INSERT INTO occupied(night,id) VALUES(?,?)")
  readonly release = this.db.prepare("DELETE FROM occupied WHERE id=?")

  free(range: Range, exceptId = "") {
    return !this.clash.get(range.checkIn, range.checkOut, exceptId)
  }
  reserve(id: string, range: Range) {
    for (let ms = Date.parse(range.checkIn); ms < Date.parse(range.checkOut); ms += DAY) {
      this.assign.run(utcDate(ms), id)
    }
  }
  find(id: string) {
    const row = this.db.prepare(`SELECT ${projection} FROM bookings WHERE id=?`).get(id)
    if (!row) throw new Problem(404, "We couldn't find that reservation.")
    return row as Booking
  }
  promote(today: string) {
    const queue = this.db
      .prepare("SELECT id,checkIn,checkOut FROM bookings WHERE status='waiting' AND checkIn>=? ORDER BY seq")
      .all(today)
    for (const row of queue) {
      const b = row as Range & { id: string }
      if (this.free(b)) {
        this.reserve(b.id, b)
        this.db.prepare("UPDATE bookings SET status='confirmed' WHERE id=?").run(b.id)
      }
    }
  }
  expire() {
    // Replay distinct deadlines in order. A later hold must still block its
    // nights when considering the queue at an earlier deadline.
    const due = this.db
      .prepare(
        "SELECT DISTINCT holdExpiresAt FROM bookings WHERE status='held' AND holdExpiresAt<=? ORDER BY holdExpiresAt",
      )
      .all(new Date(this.now).toISOString())
    for (const row of due) {
      const at = row.holdExpiresAt as string
      this.db
        .prepare(
          "DELETE FROM occupied WHERE id IN (SELECT id FROM bookings WHERE status='held' AND holdExpiresAt=?)",
        )
        .run(at)
      this.db
        .prepare(
          "UPDATE bookings SET status='expired',holdExpiresAt=NULL WHERE status='held' AND holdExpiresAt=?",
        )
        .run(at)
      this.promote(at.slice(0, 10))
    }
  }
  availability(query: URLSearchParams) {
    const { checkIn, checkOut } = dates(query.get("from"), query.get("to"))
    const occupied = new Set(
      this.db
        .prepare("SELECT night FROM occupied WHERE night>=? AND night<?")
        .all(checkIn, checkOut)
        .map((r) => r.night),
    )
    const nights: Night[] = []
    const end = Date.parse(checkOut)
    for (let ms = Date.parse(checkIn); ms < end; ms += DAY) {
      const date = utcDate(ms)
      nights.push({ date, available: !occupied.has(date) })
    }
    return { nights }
  }
  create(body: Record<string, unknown>) {
    const { guestName, hold = false, waitlist = false } = body
    if (typeof guestName !== "string" || !guestName.trim() || [...guestName.trim()].length > 100)
      throw new Problem(400, "Enter a guest name between 1 and 100 characters.")
    if (typeof hold !== "boolean" || typeof waitlist !== "boolean")
      throw new Problem(400, "Use true or false for hold and waitlist.")
    if (hold && waitlist) throw new Problem(400, "Choose either a hold or the waiting list.")
    const stay = dates(body.checkIn, body.checkOut, this.today)
    const free = this.free(stay)
    if (!free && !waitlist)
      throw new Problem(409, "Some nights are taken. Choose new dates or join the waiting list.")
    const id = randomUUID()
    const status = free ? (hold ? "held" : "confirmed") : "waiting"
    const expires = hold
      ? new Date(this.now + Number(process.env.HOLD_SECONDS || 600) * 1000).toISOString()
      : null
    this.db
      .prepare(
        "INSERT INTO bookings(id,guestName,checkIn,checkOut,totalPrice,status,holdExpiresAt) VALUES(?,?,?,?,?,?,?)",
      )
      .run(id, guestName.trim(), stay.checkIn, stay.checkOut, stay.totalPrice, status, expires)
    if (free) this.reserve(id, stay)
    if (expires && Date.parse(expires) <= this.now) this.expire()
    return this.find(id)
  }
  confirm(b: Booking) {
    if (b.status === "confirmed") return b
    if (b.status !== "held") throw new Problem(409, "Only an active hold can be confirmed.")
    this.db.prepare("UPDATE bookings SET status='confirmed',holdExpiresAt=NULL WHERE id=?").run(b.id)
    return this.find(b.id)
  }
  move(b: Booking, body: Record<string, unknown>) {
    const stay = dates(body.checkIn, body.checkOut, this.today)
    if (b.status !== "confirmed") throw new Problem(409, "Only confirmed stays can be moved.")
    if (!this.free(stay, b.id))
      throw new Problem(409, "Those nights are taken. Your original dates are unchanged.")
    this.release.run(b.id)
    this.reserve(b.id, stay)
    this.db
      .prepare("UPDATE bookings SET checkIn=?, checkOut=?, totalPrice=? WHERE id=?")
      .run(stay.checkIn, stay.checkOut, stay.totalPrice, b.id)
    this.promote(this.today)
    return this.find(b.id)
  }
  cancel(b: Booking) {
    if (b.status === "cancelled") return b
    if (b.status === "expired") throw new Problem(409, "This hold has already expired.")
    const amount = b.status === "confirmed" ? refund(b.totalPrice, nightsBetween(this.today, b.checkIn)) : 0
    this.release.run(b.id)
    this.db
      .prepare("UPDATE bookings SET status='cancelled',holdExpiresAt=NULL,refundAmount=? WHERE id=?")
      .run(amount, b.id)
    if (b.status !== "waiting") this.promote(this.today)
    return this.find(b.id)
  }
  dispatch(method: string, path: string[], query: URLSearchParams, body: Record<string, unknown>) {
    const [resource, id, action] = path
    if (path.length === 1) {
      if (resource === "room" && method === "GET") return room
      if (resource === "availability" && method === "GET") return this.availability(query)
      if (resource === "bookings") {
        if (method === "GET")
          return { bookings: this.db.prepare(`SELECT ${projection} FROM bookings ORDER BY seq`).all() }
        if (method === "POST") return this.create(body)
      }
    } else if (resource === "bookings") {
      if (path.length === 3 && action === "confirm" && method === "POST") return this.confirm(this.find(id))
      if (path.length === 2) {
        if (method === "GET") return this.find(id)
        if (method === "PATCH") return this.move(this.find(id), body)
        if (method === "DELETE") return this.cancel(this.find(id))
      }
    }
    throw new Problem(404, "That service could not be found.")
  }
}

export function handle(
  method: string,
  path: string[],
  query: URLSearchParams,
  body: Record<string, unknown>,
) {
  const db = database()
  // Take the writer lock before sampling time, so all requests see one
  // consistent sequence of expirations, promotions and guest operations.
  db.exec("BEGIN IMMEDIATE")
  try {
    const desk = new Desk(db, Date.now())
    desk.expire()
    const result = desk.dispatch(method, path, query, body)
    db.exec("COMMIT")
    return result
  } catch (error) {
    db.exec("ROLLBACK")
    throw error
  }
}
