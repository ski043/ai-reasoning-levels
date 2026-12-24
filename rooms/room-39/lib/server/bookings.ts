import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { room, type Booking } from "@/lib/room";
import { transaction } from "./database";

const day = 86_400_000;
const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const fields = "id, guestName, checkIn, checkOut, totalPrice, status, holdExpiresAt, refundAmount";
const occupied = "status IN ('held','confirmed') AND checkOut > ? AND checkIn < ?";

type Input = Record<string, unknown>;
type Dates = Pick<Booking, "checkIn" | "checkOut">;

class Problem {
  constructor(
    readonly status: 400 | 404 | 409,
    readonly error: string,
  ) {}
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && date(ms) === value && !value.startsWith("0000");
}

function stay({ checkIn, checkOut }: Input, today: string) {
  if (!validDate(checkIn) || !validDate(checkOut)) {
    return new Problem(400, "Please give real check-in and check-out dates in YYYY-MM-DD format.");
  }
  if (checkIn < today) return new Problem(400, "Check-in must be today or later.");
  const nights = (Date.parse(checkOut) - Date.parse(checkIn)) / day;
  if (nights < 1 || nights > 30) {
    return new Problem(400, "Check-out must be 1 to 30 nights after check-in.");
  }
  return { checkIn, checkOut, totalPrice: nights * room.pricePerNight };
}

// Availability has no range limit. Snapshot the occupied intervals under the
// lock, then generate the calendar in bounded chunks as the client reads it.
function calendar(from: string, to: string, stays: Dates[]) {
  const encoder = new TextEncoder();
  const end = Date.parse(to);
  let next = Date.parse(from);
  let index = 0;
  let prefix = '{"nights":[';
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = [];
      for (; next < end && chunk.length < 512; next += day) {
        const night = date(next);
        while (index < stays.length && stays[index].checkOut <= night) index++;
        const available = index === stays.length || night < stays[index].checkIn;
        chunk.push(JSON.stringify({ date: night, available }));
      }
      controller.enqueue(encoder.encode(prefix + chunk.join(",") + (next === end ? "]}" : "")));
      if (next === end) controller.close();
      prefix = ",";
    },
  });
}

class Reservations {
  private readonly today: string;

  constructor(
    private db: DatabaseSync,
    private now: number,
  ) {
    this.today = date(now);
  }

  // Simultaneous expirations free their nights together. Replay distinct
  // deadlines one by one, including after the hotel has been offline.
  expireHolds() {
    const due = this.db
      .prepare(
        `
      SELECT DISTINCT holdExpiresAt FROM bookings
      WHERE status = 'held' AND holdExpiresAt <= ? ORDER BY holdExpiresAt
    `,
      )
      .all(new Date(this.now).toISOString());
    for (const { holdExpiresAt } of due) {
      this.db
        .prepare(
          `
        UPDATE bookings SET status = 'expired', holdExpiresAt = NULL
        WHERE status = 'held' AND holdExpiresAt = ?
      `,
        )
        .run(holdExpiresAt);
      this.promote(String(holdExpiresAt).slice(0, 10));
    }
  }

  private promote(asOf = this.today) {
    const queue = this.db
      .prepare(
        `
      SELECT id, checkIn, checkOut FROM bookings
      WHERE status = 'waiting' AND checkIn >= ? ORDER BY sequence
    `,
      )
      .all(asOf);
    const blocked = this.db.prepare(`SELECT 1 FROM bookings WHERE ${occupied} LIMIT 1`);
    const confirm = this.db.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?");
    for (const guest of queue) {
      // This query sees the nights claimed by earlier guests in this pass.
      if (!blocked.get(guest.checkIn, guest.checkOut)) confirm.run(guest.id);
    }
  }

  private conflict({ checkIn, checkOut }: Dates, except = "") {
    return this.db
      .prepare(`SELECT 1 FROM bookings WHERE ${occupied} AND id <> ? LIMIT 1`)
      .get(checkIn, checkOut, except);
  }

  availability(params: URLSearchParams) {
    const from = params.get("from");
    const to = params.get("to");
    if (
      !validDate(from) ||
      !validDate(to) ||
      from >= to ||
      params.getAll("from").length !== 1 ||
      params.getAll("to").length !== 1
    ) {
      return new Problem(400, "Enter a start date (from) and a later end date (to) in YYYY-MM-DD format.");
    }
    const stays = this.db
      .prepare(
        `
      SELECT checkIn, checkOut FROM bookings WHERE ${occupied} ORDER BY checkIn
    `,
      )
      .all(from, to) as Dates[];
    return calendar(from, to, stays);
  }

  list() {
    return { bookings: this.db.prepare(`SELECT ${fields} FROM bookings ORDER BY sequence`).all() };
  }

  get(id: string): Booking | Problem {
    const row = this.db.prepare(`SELECT ${fields} FROM bookings WHERE id = ?`).get(id);
    return row ? (row as Booking) : new Problem(404, "We couldn't find this booking.");
  }

  create(input: Input) {
    const { guestName, hold = false, waitlist = false } = input;
    const name = typeof guestName === "string" ? guestName.trim() : "";
    if (!name || name.length > 200 || [...name].length > 100) {
      return new Problem(400, "Please enter a guest name between 1 and 100 characters.");
    }
    if (typeof hold !== "boolean" || typeof waitlist !== "boolean") {
      return new Problem(400, "The hold and waitlist options must be true or false.");
    }
    if (hold && waitlist) {
      return new Problem(400, "Choose either a hold or the waiting list.");
    }
    const dates = stay(input, this.today);
    if (dates instanceof Problem) return dates;
    const taken = this.conflict(dates);
    if (taken && !waitlist) {
      return new Problem(409, "One or more nights are taken. Try other dates or join the waiting list.");
    }
    const id = randomUUID();
    const seconds = Number(process.env.HOLD_SECONDS || 600);
    const duration = Number.isFinite(seconds) && seconds >= 0 ? Math.floor(seconds * 1000) : 600_000;
    const status = taken ? "waiting" : !hold ? "confirmed" : duration ? "held" : "expired";
    const expires = status === "held" ? new Date(this.now + duration).toISOString() : null;
    this.db
      .prepare(`INSERT INTO bookings (${fields}) VALUES (?, ?, ?, ?, ?, ?, ?, 0)`)
      .run(id, name, dates.checkIn, dates.checkOut, dates.totalPrice, status, expires);
    return this.get(id);
  }

  confirm(id: string) {
    const booking = this.get(id);
    if (booking instanceof Problem || booking.status === "confirmed") return booking;
    if (booking.status !== "held") {
      return new Problem(409, "Only a current hold can be confirmed.");
    }
    this.db.prepare("UPDATE bookings SET status = 'confirmed', holdExpiresAt = NULL WHERE id = ?").run(id);
    return this.get(id);
  }

  change(id: string, input: Input) {
    const booking = this.get(id);
    if (booking instanceof Problem) return booking;
    const dates = stay(input, this.today);
    if (dates instanceof Problem) return dates;
    if (booking.status !== "confirmed") {
      return new Problem(409, "Only confirmed bookings can be moved.");
    }
    if (this.conflict(dates, id)) {
      return new Problem(409, "One or more nights are taken. Your original dates are unchanged.");
    }
    this.db
      .prepare("UPDATE bookings SET checkIn = ?, checkOut = ?, totalPrice = ? WHERE id = ?")
      .run(dates.checkIn, dates.checkOut, dates.totalPrice, id);
    this.promote();
    return this.get(id);
  }

  cancel(id: string) {
    const booking = this.get(id);
    if (booking instanceof Problem || booking.status === "cancelled") return booking;
    if (booking.status === "expired") return new Problem(409, "This hold has already expired.");
    let refund = 0;
    if (booking.status === "confirmed") {
      const days = (Date.parse(booking.checkIn) - Date.parse(this.today)) / day;
      if (days >= 7) refund = booking.totalPrice;
      else if (days >= 2) refund = Math.floor(booking.totalPrice / 2);
    }
    this.db
      .prepare(
        `
      UPDATE bookings SET status = 'cancelled', holdExpiresAt = NULL, refundAmount = ? WHERE id = ?
    `,
      )
      .run(refund, id);
    if (booking.status !== "waiting") this.promote();
    return this.get(id);
  }
}

export async function readInput(request: Request) {
  const value = await request.json().catch(() => null);
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Input) : null;
}

// Domain errors are results: any expirations preceding a rejected request
// still commit. SQLite errors roll back the whole transaction.
export function respond(action: (reservations: Reservations) => unknown, status = 200) {
  const result = transaction((db, now) => {
    const store = new Reservations(db, now);
    store.expireHolds();
    return action(store);
  });
  const headers = { "Cache-Control": "no-store" };
  if (result instanceof ReadableStream) {
    return new Response(result, { headers: { ...headers, "Content-Type": "application/json" } });
  }
  return result instanceof Problem
    ? Response.json({ error: result.error }, { status: result.status, headers })
    : Response.json(result, { status, headers });
}

export function invalidBody() {
  return Response.json({ error: "Please send a JSON object with the booking details." }, { status: 400 });
}
