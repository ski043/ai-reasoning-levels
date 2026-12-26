import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { room, Booking, day, date, nights } from '../../hotel'

let db: DatabaseSync
function connect() {
  if (db) return db
  const dir = process.env.DATA_DIR || './data'
  mkdirSync(dir, { recursive: true })
  const conn = new DatabaseSync(join(dir, 'suite.sqlite'))
  conn.exec(`PRAGMA busy_timeout=15000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS stays (
      id TEXT PRIMARY KEY, guestName TEXT, checkIn TEXT, checkOut TEXT,
      totalPrice INTEGER, status TEXT, holdExpiresAt TEXT, refundAmount INTEGER
    );
    CREATE INDEX IF NOT EXISTS active ON stays(status,checkOut,checkIn);`)
  db = conn
  return db
}
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const error = (message: string, status = 400) =>
  json({ error: message }, status)
function valid(d: unknown): d is string {
  return (
    typeof d === 'string' &&
    /^\d{4}-\d\d-\d\d$/.test(d) &&
    !d.startsWith('0000') &&
    Number.isFinite(Date.parse(d)) &&
    date(Date.parse(d)) === d
  )
}
function handle(req: Request, path: string[], body: Record<string, unknown>) {
  const [resource, id, action] = path
  const method = req.method
  const now = Date.now(),
    today = date(now)
  const occupied = db.prepare(
    "SELECT 1 FROM stays WHERE status IN ('held','confirmed') AND checkIn < ? AND checkOut > ? AND id <> ? LIMIT 1",
  )
  function promote(on: string) {
    const waiting = db
      .prepare(
        "SELECT * FROM stays WHERE status='waiting' AND checkIn>=? ORDER BY rowid",
      )
      .all(on)
    for (const w of waiting) {
      if (!occupied.get(w.checkOut, w.checkIn, ''))
        db.prepare("UPDATE stays SET status='confirmed' WHERE id=?").run(w.id)
    }
  }
  // Replay simultaneous releases together, in event order even after downtime.
  const times = db
    .prepare(
      "SELECT DISTINCT holdExpiresAt FROM stays WHERE status='held' AND holdExpiresAt<=? ORDER BY holdExpiresAt",
    )
    .all(new Date(now).toISOString())
  for (const { holdExpiresAt: t } of times) {
    db.prepare(
      "UPDATE stays SET status='expired',holdExpiresAt=NULL WHERE status='held' AND holdExpiresAt=?",
    ).run(t)
    promote(String(t).slice(0, 10))
  }
  const missing = () => error('Booking or endpoint not found.', 404)
  if (resource === 'room' && !id && method === 'GET') return json(room)
  if (resource === 'availability' && !id && method === 'GET') {
    const q = new URL(req.url).searchParams,
      a = q.get('from'),
      b = q.get('to')
    if (!valid(a) || !valid(b) || b <= a)
      return error('Choose real dates with from before to.')
    const busy = db
      .prepare(
        "SELECT checkIn,checkOut FROM stays WHERE status IN ('held','confirmed') AND checkIn<? AND checkOut>? ORDER BY checkIn",
      )
      .all(b, a)
    let i = 0
    return json({
      nights: Array.from({ length: nights(a, b) }, (_, j) => {
        const d = date(Date.parse(a) + day * j)
        while (i < busy.length && String(busy[i].checkOut) <= d) i++
        return {
          date: d,
          available: i === busy.length || String(busy[i].checkIn) > d,
        }
      }),
    })
  }
  if (resource !== 'bookings' || path.length > 3) return missing()
  const get = () =>
    db.prepare('SELECT * FROM stays WHERE id=?').get(id) as Booking | undefined
  const old = id ? get() : undefined
  if (id && !old) return missing()
  if (action) {
    if (action !== 'confirm' || method !== 'POST' || !old) return missing()
    if (old.status === 'confirmed') return json(old)
    if (old.status !== 'held')
      return error('Only an active hold can be confirmed.', 409)
    db.prepare(
      "UPDATE stays SET status='confirmed',holdExpiresAt=NULL WHERE id=?",
    ).run(id)
    return json(get())
  }
  if (method === 'GET')
    return json(
      old ?? {
        bookings: db.prepare('SELECT * FROM stays ORDER BY rowid').all(),
      },
    )
  if (method === 'DELETE' && old) {
    if (old.status === 'cancelled') return json(old)
    if (old.status === 'expired') return error('This hold has expired.', 409)
    const days = nights(today, old.checkIn)
    const refund =
      old.status !== 'confirmed' || days < 2
        ? 0
        : days >= 7
          ? old.totalPrice
          : Math.floor(old.totalPrice / 2)
    db.prepare(
      "UPDATE stays SET status='cancelled',holdExpiresAt=NULL,refundAmount=? WHERE id=?",
    ).run(refund, id)
    promote(today)
    return json(get())
  }
  if (old ? method !== 'PATCH' : method !== 'POST') return missing()
  const {
    guestName,
    checkIn: a,
    checkOut: b,
    hold = false,
    waitlist = false,
  } = body
  if (!valid(a) || !valid(b) || a < today || b <= a || nights(a, b) > 30)
    return error(
      'Choose 1–30 nights starting today or later, using YYYY-MM-DD.',
    )
  const price = nights(a, b) * room.pricePerNight
  const taken = occupied.get(b, a, id || '')
  const conflict = () => error('Some nights are already reserved.', 409)
  if (old) {
    if (old.status !== 'confirmed')
      return error('Only confirmed stays can be moved.', 409)
    if (taken) return conflict()
    db.prepare(
      'UPDATE stays SET checkIn=?,checkOut=?,totalPrice=? WHERE id=?',
    ).run(a, b, price, id)
    promote(today)
    return json(get())
  }
  const name = typeof guestName === 'string' ? guestName.trim() : ''
  if (!name || Array.from(name).length > 100)
    return error('Enter a guest name of 1–100 characters.')
  if (
    typeof hold !== 'boolean' ||
    typeof waitlist !== 'boolean' ||
    (hold && waitlist)
  )
    return error('Use true or false for hold and waitlist. Choose at most one.')
  if (taken && !waitlist) return conflict()
  const booking: Booking = {
    id: crypto.randomUUID(),
    guestName: name,
    checkIn: a,
    checkOut: b,
    totalPrice: price,
    status: taken ? 'waiting' : hold ? 'held' : 'confirmed',
    holdExpiresAt: hold
      ? new Date(
          now + 1000 * Number(process.env.HOLD_SECONDS || 600),
        ).toISOString()
      : null,
    refundAmount: 0,
  }
  db.prepare('INSERT INTO stays VALUES (?,?,?,?,?,?,?,?)').run(
    ...Object.values(booking),
  )
  return json(booking, 201)
}
async function route(req: Request, ctx: RouteContext<'/api/[...path]'>) {
  const { path } = await ctx.params
  let body = {}
  if (req.method === 'PATCH' || (req.method === 'POST' && path.length === 1)) {
    try {
      body = await req.json()
    } catch {
      return error('Send a JSON object.')
    }
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return error('Send a JSON object.')
  }
  const conn = connect()
  conn.exec('BEGIN IMMEDIATE')
  try {
    const result = handle(req, path, body)
    conn.exec('COMMIT')
    return result
  } catch (e) {
    conn.exec('ROLLBACK')
    throw e
  }
}
export { route as GET, route as POST, route as PATCH, route as DELETE }
