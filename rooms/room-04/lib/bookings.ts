import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { transaction } from "./db";
import { DAY_MS, isoDate, nightsBetween, parseDate } from "./dates";
import { ROOM } from "./room";

export type Status = "held" | "confirmed" | "waiting" | "cancelled" | "expired";

export type Booking = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: Status;
  holdExpiresAt: string | null;
  refundAmount: number;
};

export class BookingError extends Error {
  constructor(readonly status: 400 | 404 | 409, message: string) {
    super(message);
  }
}

type Row = {
  seq: number;
  id: string;
  guest_name: string;
  check_in: string;
  check_out: string;
  total_price: number;
  status: Status;
  hold_expires_at: number | null;
  refund_amount: number;
};

const toBooking = (row: Row): Booking => ({
  id: row.id,
  guestName: JSON.parse(row.guest_name),
  checkIn: row.check_in,
  checkOut: row.check_out,
  totalPrice: row.total_price,
  status: row.status,
  holdExpiresAt: row.hold_expires_at === null ? null : new Date(row.hold_expires_at).toISOString(),
  refundAmount: row.refund_amount,
});

const priceOf = (checkIn: string, checkOut: string) => nightsBetween(checkIn, checkOut) * ROOM.pricePerNight;

function holdMs(): number {
  const seconds = Number(process.env.HOLD_SECONDS || 600);
  return Math.round((Number.isFinite(seconds) && seconds > 0 ? seconds : 600) * 1000);
}

/* ---------- the ledger's inner workings (all inside a transaction) ---------- */

function isFree(conn: DatabaseSync, checkIn: string, checkOut: string, exceptSeq = -1): boolean {
  return !conn
    .prepare(
      `SELECT 1 FROM bookings WHERE status IN ('held','confirmed')
       AND check_in < ? AND check_out > ? AND seq <> ? LIMIT 1`,
    )
    .get(checkOut, checkIn, exceptSeq);
}

/** Nights have just become free at `at`: serve the waiting list, oldest first. */
function serveWaitingList(conn: DatabaseSync, at: number): void {
  const waiting = conn
    .prepare("SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq")
    .all(isoDate(at)) as unknown as Row[];
  const confirm = conn.prepare("UPDATE bookings SET status = 'confirmed' WHERE seq = ?");
  for (const row of waiting) if (isFree(conn, row.check_in, row.check_out)) confirm.run(row.seq);
}

/**
 * Replays every hold that has run out, each at its own moment, in order. Doing
 * this first in every transaction means no request can ever see or use a state
 * in which a hold is overdue, no matter how long the app was idle or off.
 */
function settle(conn: DatabaseSync, now: number): void {
  const next = conn.prepare("SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?");
  const expire = conn.prepare(
    "UPDATE bookings SET status = 'expired', hold_expires_at = NULL WHERE status = 'held' AND hold_expires_at = ?",
  );
  for (;;) {
    const { at } = next.get(now) as { at: number | null };
    if (at === null) return;
    expire.run(at);
    serveWaitingList(conn, at);
  }
}

function withLedger<T>(work: (conn: DatabaseSync, now: number) => T): T {
  return transaction((conn) => {
    const now = Date.now(); // read once we hold the lock, so time follows lock order
    settle(conn, now);
    return work(conn, now);
  });
}

function find(conn: DatabaseSync, id: string): Row {
  const row = conn.prepare("SELECT * FROM bookings WHERE id = ?").get(id) as unknown as Row | undefined;
  if (!row) throw new BookingError(404, "We have no booking with that number.");
  return row;
}

/* ---------- validation ---------- */

function asObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body))
    throw new BookingError(400, "The request must be a JSON object.");
  return body as Record<string, unknown>;
}

function flag(body: Record<string, unknown>, name: "hold" | "waitlist"): boolean {
  const value = body[name];
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new BookingError(400, `"${name}" must be true or false.`);
  return value;
}

function readStay(body: Record<string, unknown>) {
  const from = parseDate(body.checkIn);
  const to = parseDate(body.checkOut);
  if (from === null) throw new BookingError(400, "Check-in must be a real date, written YYYY-MM-DD.");
  if (to === null) throw new BookingError(400, "Check-out must be a real date, written YYYY-MM-DD.");
  const nights = Math.round((to - from) / DAY_MS);
  if (nights < 1) throw new BookingError(400, "Check-out must be after check-in.");
  if (nights > 30) throw new BookingError(400, "A stay can be at most 30 nights.");
  return { checkIn: body.checkIn as string, checkOut: body.checkOut as string };
}

function requireNotPast(checkIn: string, now: number): void {
  if (checkIn < isoDate(now)) throw new BookingError(400, "Check-in cannot be in the past.");
}

/* ---------- what guests can do ---------- */

export function listBookings(): Booking[] {
  return withLedger((conn) =>
    (conn.prepare("SELECT * FROM bookings ORDER BY seq").all() as unknown as Row[]).map(toBooking),
  );
}

export function getBooking(id: string): Booking {
  return withLedger((conn) => toBooking(find(conn, id)));
}

const MAX_RANGE = 36_600; // a century of nights

export function availability(from: unknown, to: unknown): { date: string; available: boolean }[] {
  const start = parseDate(from);
  const end = parseDate(to);
  if (start === null || end === null)
    throw new BookingError(400, '"from" and "to" must be real dates, written YYYY-MM-DD.');
  if (end < start) throw new BookingError(400, '"to" must not be before "from".');
  if ((end - start) / DAY_MS > MAX_RANGE) throw new BookingError(400, "Please ask for at most 100 years at a time.");
  const taken = withLedger(
    (conn) =>
      conn
        .prepare(
          `SELECT check_in, check_out FROM bookings WHERE status IN ('held','confirmed')
           AND check_in < ? AND check_out > ? ORDER BY check_in`,
        )
        .all(to as string, from as string) as unknown as Pick<Row, "check_in" | "check_out">[],
  );
  const nights = [];
  let i = 0;
  for (let ms = start; ms < end; ms += DAY_MS) {
    const date = isoDate(ms);
    while (i < taken.length && taken[i].check_out <= date) i++;
    nights.push({ date, available: !(i < taken.length && taken[i].check_in <= date) });
  }
  return nights;
}

export function createBooking(input: unknown): Booking {
  const body = asObject(input);
  const guestName = typeof body.guestName === "string" ? body.guestName.trim() : "";
  if (!guestName) throw new BookingError(400, "Please give a guest name.");
  if ([...guestName].length > 100) throw new BookingError(400, "A guest name can be at most 100 characters.");
  const hold = flag(body, "hold");
  const waitlist = flag(body, "waitlist");
  if (hold && waitlist) throw new BookingError(400, "Choose either a hold or the waiting list, not both.");
  const { checkIn, checkOut } = readStay(body);

  return withLedger((conn, now) => {
    requireNotPast(checkIn, now);
    const free = isFree(conn, checkIn, checkOut);
    if (!free && !waitlist) throw new BookingError(409, "Some of those nights are already taken.");
    const status: Status = !free ? "waiting" : hold ? "held" : "confirmed";
    const id = randomUUID();
    conn
      .prepare(
        `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, JSON.stringify(guestName), checkIn, checkOut, priceOf(checkIn, checkOut), status,
        status === "held" ? now + holdMs() : null);
    return toBooking(find(conn, id));
  });
}

export function confirmBooking(id: string): Booking {
  return withLedger((conn) => {
    const row = find(conn, id);
    if (row.status === "confirmed") return toBooking(row);
    if (row.status !== "held") {
      const why = {
        waiting: "This booking is still on the waiting list.",
        cancelled: "This booking was cancelled.",
        expired: "This hold has run out, so it can no longer be confirmed.",
      }[row.status];
      throw new BookingError(409, why);
    }
    conn.prepare("UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE seq = ?").run(row.seq);
    return toBooking(find(conn, id));
  });
}

export function moveBooking(id: string, input: () => unknown): Booking {
  // An unknown booking is a 404 even if the rest of the request is wrong too.
  withLedger((conn) => find(conn, id));
  const { checkIn, checkOut } = readStay(asObject(input()));
  return withLedger((conn, now) => {
    const row = find(conn, id);
    requireNotPast(checkIn, now);
    if (row.status !== "confirmed")
      throw new BookingError(409, `Only a confirmed booking can be moved. This one is ${row.status}.`);
    if (!isFree(conn, checkIn, checkOut, row.seq))
      throw new BookingError(409, "Some of those nights are already taken. Your booking has not changed.");
    conn
      .prepare("UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE seq = ?")
      .run(checkIn, checkOut, priceOf(checkIn, checkOut), row.seq);
    serveWaitingList(conn, now);
    return toBooking(find(conn, id));
  });
}

export function refundFor(checkIn: string, totalPrice: number, today: string): number {
  const days = nightsBetween(today, checkIn);
  return days >= 7 ? totalPrice : days >= 2 ? Math.floor(totalPrice / 2) : 0;
}

export function cancelBooking(id: string): Booking {
  return withLedger((conn, now) => {
    const row = find(conn, id);
    if (row.status === "cancelled") return toBooking(row);
    if (row.status === "expired") throw new BookingError(409, "This hold has already run out, so there is nothing to cancel.");
    const refund = row.status === "confirmed" ? refundFor(row.check_in, row.total_price, isoDate(now)) : 0;
    conn
      .prepare("UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE seq = ?")
      .run(refund, row.seq);
    if (row.status !== "waiting") serveWaitingList(conn, now);
    return toBooking(find(conn, id));
  });
}
