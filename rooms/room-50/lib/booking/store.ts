import { randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { dayOf, formatDate, parseDate } from "./dates.ts";

export type BookingStatus = "held" | "confirmed" | "waiting" | "cancelled" | "expired";

export type Booking = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: BookingStatus;
  holdExpiresAt: string | null;
  refundAmount: number;
};

export type Night = { date: string; available: boolean };

/** A request the hotel turns down, with a message the guest can understand. */
export class BookingError extends Error {
  readonly status: 400 | 404 | 409;

  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.name = "BookingError";
    this.status = status;
  }
}

/**
 * Next.js bundles every route with its own copy of this module, and the store is
 * shared between them. An error can therefore come from another copy of the
 * class, which `instanceof` does not recognise. Its name is the same everywhere.
 */
export function isBookingError(error: unknown): error is BookingError {
  return error instanceof Error && error.name === "BookingError";
}

export const MAX_NIGHTS = 30;
export const MAX_NAME_LENGTH = 100;
/** About a century. Keeps a careless range from building a huge answer. */
const MAX_AVAILABILITY_NIGHTS = 36_600;

type Row = {
  seq: number;
  id: string;
  guest_name: string;
  check_in: number;
  check_out: number;
  total_price: number;
  status: BookingStatus;
  hold_expires_at: number | null;
  refund_amount: number;
};

export type StoreOptions = {
  dataDir: string;
  pricePerNight: number;
  holdSeconds: number;
  /** Milliseconds since 1970. Tests pass their own clock. */
  now?: () => number;
};

/**
 * Dates are stored as day numbers (see dates.ts), moments as milliseconds.
 *
 * `occupied` has one row per taken night, and the night is its primary key. The
 * rules below never try to give a night to two guests, and even if they did,
 * the database would refuse.
 */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    seq             INTEGER PRIMARY KEY AUTOINCREMENT,
    id              TEXT    NOT NULL UNIQUE,
    guest_name      TEXT    NOT NULL,
    check_in        INTEGER NOT NULL,
    check_out       INTEGER NOT NULL,
    total_price     INTEGER NOT NULL,
    status          TEXT    NOT NULL
                    CHECK (status IN ('held', 'confirmed', 'waiting', 'cancelled', 'expired')),
    hold_expires_at INTEGER,
    refund_amount   INTEGER NOT NULL DEFAULT 0,
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL,
    CHECK (check_out > check_in),
    CHECK ((status = 'held') = (hold_expires_at IS NOT NULL))
  ) STRICT;

  CREATE TABLE IF NOT EXISTS occupied (
    night      INTEGER PRIMARY KEY,
    booking_id TEXT    NOT NULL REFERENCES bookings (id)
  ) STRICT;

  CREATE INDEX IF NOT EXISTS occupied_by_booking ON occupied (booking_id);
  CREATE INDEX IF NOT EXISTS holds_by_expiry ON bookings (hold_expires_at) WHERE status = 'held';
  CREATE INDEX IF NOT EXISTS waiting_in_order ON bookings (seq) WHERE status = 'waiting';
`;

const COLUMNS =
  "seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount";

export type BookingStore = ReturnType<typeof openStore>;

export function openStore({ dataDir, pricePerNight, holdSeconds, now = Date.now }: StoreOptions) {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, "bookings.sqlite"));

  // Wait for another process instead of failing, and only answer a guest once
  // the change is on the disk itself, not just in a cache.
  db.exec(`
    PRAGMA busy_timeout = 10000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA fullfsync = ON;
    PRAGMA checkpoint_fullfsync = ON;
    PRAGMA foreign_keys = ON;
  `);
  db.exec(SCHEMA);

  const sql = {
    nextExpiry: db.prepare("SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held'"),
    heldUntil: db.prepare("SELECT id FROM bookings WHERE status = 'held' AND hold_expires_at = ?"),
    waitingFrom: db.prepare(
      `SELECT ${COLUMNS} FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq`,
    ),
    all: db.prepare(`SELECT ${COLUMNS} FROM bookings ORDER BY seq`),
    byId: db.prepare(`SELECT ${COLUMNS} FROM bookings WHERE id = ?`),
    occupiedBetween: db.prepare("SELECT night FROM occupied WHERE night >= ? AND night < ?"),
    takenByOthers: db.prepare(
      "SELECT 1 FROM occupied WHERE night >= ? AND night < ? AND booking_id <> ? LIMIT 1",
    ),
    occupy: db.prepare("INSERT INTO occupied (night, booking_id) VALUES (?, ?)"),
    vacate: db.prepare("DELETE FROM occupied WHERE booking_id = ?"),
    insert: db.prepare(
      `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    setStatus: db.prepare(
      "UPDATE bookings SET status = ?, hold_expires_at = NULL, refund_amount = ?, updated_at = ? WHERE id = ?",
    ),
    move: db.prepare(
      "UPDATE bookings SET check_in = ?, check_out = ?, total_price = ?, updated_at = ? WHERE id = ?",
    ),
  };

  /** Runs `work` as one all-or-nothing change that no other request can interleave with. */
  function transaction<T>(work: () => T): T {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw error;
    }
  }

  function occupy(id: string, checkIn: number, checkOut: number) {
    for (let night = checkIn; night < checkOut; night++) sql.occupy.run(night, id);
  }

  function isFree(checkIn: number, checkOut: number, ignoring = "") {
    return sql.takenByOthers.get(checkIn, checkOut, ignoring) === undefined;
  }

  /** Nights have just become free at `at`: offer them to the waiting list, oldest first. */
  function serveWaitingList(at: number) {
    for (const row of sql.waitingFrom.all(dayOf(at)) as Row[]) {
      if (!isFree(row.check_in, row.check_out)) continue;
      occupy(row.id, row.check_in, row.check_out);
      sql.setStatus.run("confirmed", 0, at, row.id);
    }
  }

  function hasDueHold(at: number) {
    const next = (sql.nextExpiry.get() as { at: number | null }).at;
    return next !== null && next <= at;
  }

  /**
   * Replays every hold that ran out up to `at`, one moment at a time and in
   * order, each followed by its own round of the waiting list. The outcome is
   * therefore the same whether the app was busy, idle or switched off when it
   * happened. Holds that run out in the same millisecond free their nights
   * together.
   */
  function expireHolds(at: number) {
    while (hasDueHold(at)) {
      const moment = (sql.nextExpiry.get() as { at: number }).at;
      for (const { id } of sql.heldUntil.all(moment) as { id: string }[]) {
        sql.vacate.run(id);
        sql.setStatus.run("expired", 0, moment, id);
      }
      serveWaitingList(moment);
    }
  }

  /** Every change goes through here, so it always starts from an up-to-date hotel. */
  function change<T>(work: (at: number) => T): T {
    return transaction(() => {
      const at = now();
      expireHolds(at);
      return work(at);
    });
  }

  /** Reads only need the write lock when a hold has actually run out. */
  function read<T>(work: () => T): T {
    return hasDueHold(now()) ? change(work) : work();
  }

  function find(id: string): Row {
    const row = sql.byId.get(id) as Row | undefined;
    if (!row) throw new BookingError(404, "We could not find that booking.");
    return row;
  }

  function checkStay(body: Record<string, unknown>, at: number) {
    const checkIn = parseDate(body.checkIn);
    const checkOut = parseDate(body.checkOut);
    if (checkIn === null) {
      throw new BookingError(400, "Please give a real check-in date, written as YYYY-MM-DD.");
    }
    if (checkOut === null) {
      throw new BookingError(400, "Please give a real check-out date, written as YYYY-MM-DD.");
    }
    if (checkIn < dayOf(at)) {
      throw new BookingError(400, "That check-in date is in the past. Please choose today or later.");
    }
    if (checkOut <= checkIn) {
      throw new BookingError(400, "Check-out must be at least one night after check-in.");
    }
    if (checkOut - checkIn > MAX_NIGHTS) {
      throw new BookingError(400, `A stay can be at most ${MAX_NIGHTS} nights.`);
    }
    return { checkIn, checkOut, totalPrice: (checkOut - checkIn) * pricePerNight };
  }

  return {
    list(): Booking[] {
      return read(() => (sql.all.all() as Row[]).map(toBooking));
    },

    get(id: string): Booking {
      return read(() => toBooking(find(id)));
    },

    availability(from: unknown, to: unknown): Night[] {
      const first = parseDate(from);
      const end = parseDate(to);
      if (first === null || end === null) {
        throw new BookingError(400, "Please give real 'from' and 'to' dates, written as YYYY-MM-DD.");
      }
      if (end < first) {
        throw new BookingError(400, "The 'to' date must not be before the 'from' date.");
      }
      if (end - first > MAX_AVAILABILITY_NIGHTS) {
        throw new BookingError(400, "Please ask for a shorter range of dates.");
      }
      return read(() => {
        const rows = sql.occupiedBetween.all(first, end) as { night: number }[];
        const taken = new Set(rows.map((row) => row.night));
        return Array.from({ length: end - first }, (_, i) => ({
          date: formatDate(first + i),
          available: !taken.has(first + i),
        }));
      });
    },

    create(input: unknown): Booking {
      const body = toObject(input);
      const guestName = checkName(body.guestName);
      const hold = checkFlag(body, "hold");
      const waitlist = checkFlag(body, "waitlist");
      if (hold && waitlist) {
        throw new BookingError(400, "Please choose either a hold or the waiting list, not both.");
      }

      return change((at) => {
        const { checkIn, checkOut, totalPrice } = checkStay(body, at);
        const free = isFree(checkIn, checkOut);
        if (!free && !waitlist) {
          throw new BookingError(409, "Sorry, at least one of those nights is already taken.");
        }

        let id = bookingCode();
        while (sql.byId.get(id)) id = bookingCode();
        const status = !free ? "waiting" : hold ? "held" : "confirmed";
        const expires = status === "held" ? at + Math.round(holdSeconds * 1000) : null;
        sql.insert.run(id, guestName, checkIn, checkOut, totalPrice, status, expires, at, at);
        if (free) occupy(id, checkIn, checkOut);
        return toBooking(find(id));
      });
    },

    confirm(id: string): Booking {
      return change((at) => {
        const row = find(id);
        if (row.status === "confirmed") return toBooking(row);
        if (row.status !== "held") {
          throw new BookingError(409, CANNOT_CONFIRM[row.status]);
        }
        sql.setStatus.run("confirmed", 0, at, id);
        return toBooking(find(id));
      });
    },

    move(id: string, input: unknown): Booking {
      const body = toObject(input);
      return change((at) => {
        const { checkIn, checkOut, totalPrice } = checkStay(body, at);
        const row = find(id);
        if (row.status !== "confirmed") {
          throw new BookingError(409, "Only a confirmed booking can be moved to other dates.");
        }
        if (!isFree(checkIn, checkOut, id)) {
          throw new BookingError(409, "Sorry, at least one of those nights is already taken.");
        }
        sql.vacate.run(id);
        occupy(id, checkIn, checkOut);
        sql.move.run(checkIn, checkOut, totalPrice, at, id);
        serveWaitingList(at);
        return toBooking(find(id));
      });
    },

    cancel(id: string): Booking {
      return change((at) => {
        const row = find(id);
        if (row.status === "cancelled") return toBooking(row);
        if (row.status === "expired") {
          throw new BookingError(409, "This hold has already run out, so there is nothing to cancel.");
        }
        const refund =
          row.status === "confirmed" ? refundFor(row.total_price, row.check_in - dayOf(at)) : 0;
        sql.vacate.run(id);
        sql.setStatus.run("cancelled", refund, at, id);
        serveWaitingList(at);
        return toBooking(find(id));
      });
    },

    /** Lets time catch up without waiting for the next guest. */
    settle() {
      read(() => undefined);
    },

    close() {
      db.close();
    },
  };
}

/** The refund for cancelling a confirmed booking this many days before check-in. */
export function refundFor(totalPrice: number, daysUntilCheckIn: number): number {
  if (daysUntilCheckIn >= 7) return totalPrice;
  if (daysUntilCheckIn >= 2) return Math.floor(totalPrice / 2);
  return 0;
}

const CANNOT_CONFIRM = {
  waiting: "This booking is still on the waiting list, so it cannot be confirmed yet.",
  cancelled: "This booking was cancelled, so it cannot be confirmed.",
  expired: "This hold has run out, so it cannot be confirmed. Please book again.",
} as const;

/** Short enough to write on a luggage tag, without characters that look alike. */
function bookingCode(): string {
  const letters = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
  const four = () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join("");
  return `DM-${four()}-${four()}`;
}

function toObject(input: unknown): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new BookingError(400, "Please send the booking details as a JSON object.");
  }
  return input as Record<string, unknown>;
}

function checkName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (name === "") throw new BookingError(400, "Please tell us the name of the guest.");
  // Counts characters rather than UTF-16 units, so an emoji is one, not two.
  if ([...name].length > MAX_NAME_LENGTH) {
    throw new BookingError(400, `A guest name can be at most ${MAX_NAME_LENGTH} characters long.`);
  }
  return name;
}

function checkFlag(body: Record<string, unknown>, key: "hold" | "waitlist"): boolean {
  const value = body[key];
  if (value === undefined) return false;
  if (typeof value !== "boolean") {
    throw new BookingError(400, `'${key}' must be true or false.`);
  }
  return value;
}

function toBooking(row: Row): Booking {
  return {
    id: row.id,
    guestName: row.guest_name,
    checkIn: formatDate(row.check_in),
    checkOut: formatDate(row.check_out),
    totalPrice: row.total_price,
    status: row.status,
    holdExpiresAt:
      row.hold_expires_at === null ? null : new Date(row.hold_expires_at).toISOString(),
    refundAmount: row.refund_amount,
  };
}
