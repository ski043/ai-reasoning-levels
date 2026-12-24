import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { type Booking, DAY, dateKey, nightsBetween, refundFor, room } from "./room";

export class GuestError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

type Fields = Record<string, unknown>;
type Stay = Pick<Booking, "checkIn" | "checkOut" | "totalPrice">;

function calendarDate(value: unknown, field: string): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith("0000")) {
    const time = Date.parse(value);
    if (Number.isFinite(time) && dateKey(time) === value) return value;
  }
  throw new GuestError(400, `Enter a real calendar date for ${field} in YYYY-MM-DD format.`);
}

function stayDates(fields: Fields, today: string): Stay {
  const checkIn = calendarDate(fields.checkIn, "check-in");
  const checkOut = calendarDate(fields.checkOut, "check-out");
  const length = nightsBetween(checkIn, checkOut);
  if (checkIn < today) throw new GuestError(400, "Check-in must be today or later (UTC).");
  if (length < 1 || length > 30) throw new GuestError(400, "Choose a stay of 1 to 30 nights.");
  return { checkIn, checkOut, totalPrice: length * room.pricePerNight };
}

function guestDetails({ guestName, hold = false, waitlist = false }: Fields) {
  const name = typeof guestName === "string" ? guestName.trim() : "";
  if (!name || [...name].length > 100 || name.includes("\0")) {
    throw new GuestError(400, "Enter a guest name of 1 to 100 characters.");
  }
  if (typeof hold !== "boolean" || typeof waitlist !== "boolean") {
    throw new GuestError(400, "Hold and waitlist must each be true or false.");
  }
  if (hold && waitlist) throw new GuestError(400, "Choose a hold or the waiting list, not both.");
  return { guestName: name, hold, waitlist };
}

function holdDuration() {
  const seconds = Number(process.env.HOLD_SECONDS);
  return Number.isFinite(seconds) && seconds > 0 ? Math.max(1, Math.round(seconds * 1000)) : 600_000;
}

const columns = "id, guestName, checkIn, checkOut, totalPrice, status, holdExpiresAt, refundAmount";
const unavailable = "At least one of these nights is taken. Choose other dates or join the waiting list.";

// All reads and writes are serialized with the expiry sweep. No await occurs
// between taking the lock, reading the clock, allocating nights and committing.
function openLedger() {
  const dir = process.env.DATA_DIR || "./data";
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "aurelia.sqlite"));
  try {
    db.exec(`
    PRAGMA busy_timeout = 10000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA foreign_keys = ON;
    BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS bookings (
      sequence INTEGER PRIMARY KEY,
      id TEXT UNIQUE NOT NULL,
      guestName TEXT NOT NULL,
      checkIn TEXT NOT NULL, checkOut TEXT NOT NULL CHECK (checkOut > checkIn),
      totalPrice INTEGER NOT NULL CHECK (totalPrice > 0),
      status TEXT NOT NULL CHECK (status IN ('confirmed','held','expired','waiting','cancelled')),
      holdExpiresAt TEXT CHECK ((status = 'held') = (holdExpiresAt IS NOT NULL)),
      refundAmount INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS nights (
      date TEXT PRIMARY KEY,
      booking TEXT NOT NULL REFERENCES bookings(id)
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS by_guest ON nights(booking);
    CREATE INDEX IF NOT EXISTS by_deadline ON bookings(holdExpiresAt) WHERE status = 'held';
    CREATE INDEX IF NOT EXISTS queue ON bookings(sequence) WHERE status = 'waiting';
    COMMIT;
    `);
  } catch (error) {
    db.close();
    throw error;
  }
  const get = db.prepare(`SELECT ${columns} FROM bookings WHERE id = ?`);
  const all = db.prepare(`SELECT ${columns} FROM bookings ORDER BY sequence`);
  const add = db.prepare(`INSERT INTO bookings (${columns}) VALUES (?,?,?,?,?,?,?,0)`);
  const move = db.prepare("UPDATE bookings SET checkIn=?, checkOut=?, totalPrice=? WHERE id=?");
  const transition = db.prepare(
    "UPDATE bookings SET status=?, holdExpiresAt=NULL, refundAmount=? WHERE id=?",
  );
  const occupied = db.prepare("SELECT 1 FROM nights WHERE date >= ? AND date < ? AND booking != ? LIMIT 1");
  const allocate = db.prepare("INSERT INTO nights(date, booking) VALUES(?,?)");
  const release = db.prepare("DELETE FROM nights WHERE booking=?");
  const taken = db.prepare("SELECT date FROM nights WHERE date >= ? AND date < ?");
  const overdue = db.prepare(`
    SELECT id, holdExpiresAt FROM bookings WHERE status='held' AND holdExpiresAt <= ?
    ORDER BY holdExpiresAt, sequence
  `);
  const queue = db.prepare(`
    SELECT id, checkIn, checkOut FROM bookings WHERE status='waiting' AND checkIn >= ? ORDER BY sequence
  `);

  function find(id: string) {
    const booking = get.get(id) as Booking | undefined;
    if (!booking) throw new GuestError(404, "We couldn't find a booking with that ID.");
    return booking;
  }

  function claim(id: string, { checkIn, checkOut }: Pick<Stay, "checkIn" | "checkOut">) {
    const end = Date.parse(checkOut);
    for (let time = Date.parse(checkIn); time < end; time += DAY) {
      allocate.run(dateKey(time), id);
    }
  }

  function promote(today: string) {
    const guests = queue.all(today) as Pick<Booking, "id" | "checkIn" | "checkOut">[];
    for (const guest of guests) {
      if (occupied.get(guest.checkIn, guest.checkOut, "")) continue;
      claim(guest.id, guest);
      transition.run("confirmed", 0, guest.id);
    }
  }

  function expire(now: number) {
    const due = overdue.all(new Date(now).toISOString()) as { id: string; holdExpiresAt: string }[];
    // Release equal deadlines together. Between different deadlines, a
    // shorter stay may already fit even though an earlier, longer one can't.
    for (let i = 0; i < due.length; i++) {
      const { id, holdExpiresAt } = due[i];
      transition.run("expired", 0, id);
      release.run(id);
      if (due[i + 1]?.holdExpiresAt !== holdExpiresAt) promote(dateKey(now));
    }
  }

  function transaction<T>(action: (today: string, now: number) => T) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const now = Date.now();
      expire(now);
      db.exec("SAVEPOINT request");
      const result = action(dateKey(now), now);
      db.exec("COMMIT");
      return result;
    } catch (error) {
      // A rejected request must still persist any expiry it observed.
      if (error instanceof GuestError) db.exec("ROLLBACK TO request; COMMIT");
      else db.exec("ROLLBACK");
      throw error;
    }
  }

  return {
    list: () => transaction(() => ({ bookings: all.all() as Booking[] })),
    get: (id: string) => transaction(() => find(id)),
    availability(params: URLSearchParams) {
      const from = calendarDate(params.get("from"), "the start of your search");
      const to = calendarDate(params.get("to"), "the end of your search");
      if (from >= to || params.getAll("from").length !== 1 || params.getAll("to").length !== 1) {
        throw new GuestError(400, "Choose one start date and a later end date.");
      }
      const busy = transaction(() => new Set(taken.all(from, to).map((row) => row.date)));
      const start = Date.parse(from);
      const night = (i: number) => {
        const date = dateKey(start + i * DAY);
        return { date, available: !busy.has(date) };
      };
      return { length: nightsBetween(from, to), night };
    },
    create(fields: Fields) {
      const { guestName, hold, waitlist } = guestDetails(fields);
      return transaction((today, now) => {
        const stay = stayDates(fields, today);
        const busy = occupied.get(stay.checkIn, stay.checkOut, "");
        if (busy && !waitlist) throw new GuestError(409, unavailable);
        const status = busy ? "waiting" : hold ? "held" : "confirmed";
        const expires = hold ? new Date(now + holdDuration()).toISOString() : null;
        const id = randomUUID();
        add.run(id, guestName, stay.checkIn, stay.checkOut, stay.totalPrice, status, expires);
        if (!busy) claim(id, stay);
        return find(id);
      });
    },
    confirm(id: string) {
      return transaction(() => {
        const booking = find(id);
        if (booking.status === "confirmed") return booking;
        if (booking.status !== "held") throw new GuestError(409, "Only an active hold can be confirmed.");
        transition.run("confirmed", 0, id);
        return find(id);
      });
    },
    change(id: string, fields: Fields) {
      return transaction((today) => {
        const booking = find(id);
        const stay = stayDates(fields, today);
        if (booking.status !== "confirmed") throw new GuestError(409, "Only confirmed stays can be moved.");
        if (occupied.get(stay.checkIn, stay.checkOut, id)) {
          throw new GuestError(409, "Those nights are taken. Your original stay is unchanged.");
        }
        release.run(id);
        move.run(stay.checkIn, stay.checkOut, stay.totalPrice, id);
        claim(id, stay);
        promote(today);
        return find(id);
      });
    },
    cancel(id: string) {
      return transaction((today) => {
        const booking = find(id);
        if (booking.status === "cancelled") return booking;
        if (booking.status === "expired") throw new GuestError(409, "This hold has already expired.");
        transition.run("cancelled", refundFor(booking, today), id);
        if (booking.status !== "waiting") {
          release.run(id);
          promote(today);
        }
        return find(id);
      });
    },
  };
}

// Concurrent processes can race to enable WAL on a brand new file. SQLite
// can return SQLITE_BUSY immediately for a lock upgrade even with a busy
// timeout. Share a single initialization promise per process and retry only
// setup. A guest's actual transaction is never reissued.
async function initialize() {
  const until = performance.now() + 10000;
  for (let backoff = 4; ; backoff = Math.min(160, backoff * 2)) {
    try {
      return openLedger();
    } catch (error) {
      const code = ((error as { errcode?: number })?.errcode ?? 0) & 255;
      if ((code !== 5 && code !== 6) || performance.now() >= until) throw error;
      await delay(backoff);
    }
  }
}

let ready: ReturnType<typeof initialize> | undefined;
export function reservations() {
  return (ready ??= initialize().catch((error) => {
    ready = undefined;
    throw error;
  }));
}
