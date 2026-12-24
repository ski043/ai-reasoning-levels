import { randomUUID } from "node:crypto";
import type { StatementSync } from "node:sqlite";
import { dayNumber, dayOf, dayString } from "./dates";
import { db } from "./db";
import { ApiError } from "./errors";
import { ROOM } from "./room";

const MAX_NIGHTS = 30;
const MAX_RANGE = 36_600;

type Status = "held" | "confirmed" | "waiting" | "cancelled" | "expired";
type Row = {
  seq: number; id: string; guest_name: string; check_in: number; check_out: number;
  total_price: number; status: Status; hold_expires_at: number | null; refund_amount: number;
};

const statements = new Map<string, StatementSync>();
function sql(text: string) {
  let s = statements.get(text);
  if (!s) statements.set(text, (s = db().prepare(text)));
  return s;
}

function holdMs() {
  const raw = process.env.HOLD_SECONDS?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) : 600_000;
}

const toBooking = (r: Row) => ({
  id: r.id,
  guestName: r.guest_name,
  checkIn: dayString(r.check_in),
  checkOut: dayString(r.check_out),
  totalPrice: r.total_price,
  status: r.status,
  holdExpiresAt: r.hold_expires_at === null ? null : new Date(r.hold_expires_at).toISOString(),
  refundAmount: r.refund_amount,
});

const price = (checkIn: number, checkOut: number) => (checkOut - checkIn) * ROOM.pricePerNight;

/** True when no active stay other than `exceptSeq` touches the nights. No stay exceeds 30 nights, which bounds the index scan. */
function isFree(checkIn: number, checkOut: number, exceptSeq = -1) {
  return !sql(
    `SELECT 1 FROM bookings WHERE status IN ('held','confirmed')
     AND check_in < ? AND check_in > ? AND check_out > ? AND seq <> ? LIMIT 1`,
  ).get(checkOut, checkIn - MAX_NIGHTS, checkIn, exceptSeq);
}

/** Serves the waiting list oldest first, as of the moment `at`. */
function serveWaitingList(at: number) {
  const waiting = sql(
    "SELECT seq, check_in, check_out FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq",
  ).all(dayOf(at)) as Pick<Row, "seq" | "check_in" | "check_out">[];
  for (const w of waiting)
    if (isFree(w.check_in, w.check_out)) sql("UPDATE bookings SET status = 'confirmed' WHERE seq = ?").run(w.seq);
}

/** Replays every hold that has run out, one exact moment at a time, in order. */
function settle(now: number) {
  for (;;) {
    const due = sql("SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?").get(
      now,
    ) as { at: number | null };
    if (due.at === null) return;
    sql("UPDATE bookings SET status = 'expired', hold_expires_at = NULL WHERE status = 'held' AND hold_expires_at = ?").run(due.at);
    serveWaitingList(due.at);
  }
}

/**
 * Every request runs in one write transaction. The clock is read only after the lock is
 * held, and overdue holds are settled first, so nobody ever acts on stale state.
 */
function transact<T>(work: (now: number) => T): T {
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  let result: T | ApiError;
  try {
    const now = Date.now();
    settle(now);
    try {
      result = work(now);
    } catch (e) {
      // Rejections happen before anything is changed; keep what settle() did.
      if (!(e instanceof ApiError)) throw e;
      result = e;
    }
    d.exec("COMMIT");
  } catch (e) {
    if (d.isTransaction) d.exec("ROLLBACK");
    throw e;
  }
  if (result instanceof ApiError) throw result;
  return result;
}

/** Reads take no write lock unless a hold is due. */
function read<T>(work: () => T): T {
  const due = sql("SELECT 1 FROM bookings WHERE status = 'held' AND hold_expires_at <= ? LIMIT 1").get(Date.now());
  return due ? transact(work) : work();
}

function find(id: string): Row {
  const row = sql("SELECT * FROM bookings WHERE id = ?").get(id) as Row | undefined;
  if (!row) throw new ApiError(404, "We could not find a booking with that number.");
  return row;
}

function asObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body))
    throw new ApiError(400, "The request must be a JSON object.");
  return body as Record<string, unknown>;
}

function parseStay(body: Record<string, unknown>) {
  const checkIn = dayNumber(body.checkIn);
  const checkOut = dayNumber(body.checkOut);
  if (checkIn === null) throw new ApiError(400, "The check-in date must be a real date written as YYYY-MM-DD.");
  if (checkOut === null) throw new ApiError(400, "The check-out date must be a real date written as YYYY-MM-DD.");
  if (checkOut <= checkIn) throw new ApiError(400, "Check-out must be at least one night after check-in.");
  if (checkOut - checkIn > MAX_NIGHTS) throw new ApiError(400, `A stay can be at most ${MAX_NIGHTS} nights.`);
  return { checkIn, checkOut };
}

function assertNotPast(checkIn: number, now: number) {
  if (checkIn < dayOf(now)) throw new ApiError(400, "Check-in cannot be in the past.");
}

function parseFlag(body: Record<string, unknown>, key: "hold" | "waitlist") {
  const v = body[key];
  if (v === undefined) return false;
  if (typeof v !== "boolean") throw new ApiError(400, `"${key}" must be true or false.`);
  return v;
}

export function createBooking(input: unknown) {
  const body = asObject(input);
  const guestName = typeof body.guestName === "string" ? body.guestName.trim() : "";
  const length = [...guestName].length;
  if (length < 1 || length > 100) throw new ApiError(400, "Please give a guest name of 1 to 100 characters.");
  const { checkIn, checkOut } = parseStay(body);
  const hold = parseFlag(body, "hold");
  const waitlist = parseFlag(body, "waitlist");
  if (hold && waitlist) throw new ApiError(400, "Choose either a hold or the waiting list, not both.");

  return transact((now) => {
    assertNotPast(checkIn, now);
    const free = isFree(checkIn, checkOut);
    if (!free && !waitlist) throw new ApiError(409, "Some of those nights are already taken.");
    const status: Status = !free ? "waiting" : hold ? "held" : "confirmed";
    const id = randomUUID();
    sql(
      `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, guestName, checkIn, checkOut, price(checkIn, checkOut), status, status === "held" ? now + holdMs() : null);
    return toBooking(find(id));
  });
}

export const listBookings = () =>
  read(() => (sql("SELECT * FROM bookings ORDER BY seq").all() as Row[]).map(toBooking));

export const getBooking = (id: string) => read(() => toBooking(find(id)));

export function confirmBooking(id: string) {
  return transact(() => {
    const b = find(id);
    if (b.status === "confirmed") return toBooking(b);
    if (b.status === "expired") throw new ApiError(409, "This hold has run out. Please choose your nights again.");
    if (b.status !== "held") throw new ApiError(409, `Only a held booking can be confirmed; this one is ${b.status}.`);
    sql("UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE seq = ?").run(b.seq);
    return toBooking(find(id));
  });
}

export function moveBooking(id: string, readBody: unknown) {
  return transact((now) => {
    const b = find(id);
    const { checkIn, checkOut } = parseStay(asObject(readBody));
    assertNotPast(checkIn, now);
    if (b.status !== "confirmed") throw new ApiError(409, `Only a confirmed booking can be moved; this one is ${b.status}.`);
    if (!isFree(checkIn, checkOut, b.seq)) throw new ApiError(409, "Another guest has some of those nights. Your booking is unchanged.");
    sql("UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE seq = ?").run(
      checkIn, checkOut, price(checkIn, checkOut), b.seq,
    );
    serveWaitingList(now);
    return toBooking(find(id));
  });
}

export function cancelBooking(id: string) {
  return transact((now) => {
    const b = find(id);
    if (b.status === "cancelled") return toBooking(b);
    if (b.status === "expired") throw new ApiError(409, "This hold has already run out, so there is nothing to cancel.");
    const days = b.check_in - dayOf(now);
    const refund = b.status !== "confirmed" ? 0 : days >= 7 ? b.total_price : days >= 2 ? Math.floor(b.total_price / 2) : 0;
    sql("UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE seq = ?").run(refund, b.seq);
    if (b.status !== "waiting") serveWaitingList(now);
    return toBooking(find(id));
  });
}

export function availability(from: string | null, to: string | null) {
  const a = dayNumber(from);
  const b = dayNumber(to);
  if (a === null || b === null) throw new ApiError(400, "Please give real \"from\" and \"to\" dates written as YYYY-MM-DD.");
  if (b < a) throw new ApiError(400, "\"to\" must not be before \"from\".");
  if (b - a > MAX_RANGE) throw new ApiError(400, "That range is too long. Please ask for at most 100 years.");
  return read(() => {
    const taken = new Set<number>();
    const rows = sql(
      `SELECT check_in, check_out FROM bookings WHERE status IN ('held','confirmed')
       AND check_in < ? AND check_in > ? AND check_out > ?`,
    ).all(b, a - MAX_NIGHTS, a) as Pick<Row, "check_in" | "check_out">[];
    for (const r of rows) for (let d = r.check_in; d < r.check_out; d++) taken.add(d);
    return Array.from({ length: b - a }, (_, i) => ({ date: dayString(a + i), available: !taken.has(a + i) }));
  });
}
