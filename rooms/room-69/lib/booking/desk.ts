import { randomInt } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { dateAt, daysBetween, nightsBetween } from "./dates.ts";
import { isRefusal, Refusal } from "./refusal.ts";
import { readNewBooking, readStay, type Stay } from "./requests.ts";
import { ROOM } from "./room.ts";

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

type Row = {
  seq: number;
  id: string;
  guest_name: string;
  check_in: string;
  check_out: string;
  total_price: number;
  status: BookingStatus;
  hold_expires_at: number | null;
  refund_amount: number;
};

/**
 * `seq` is the order in which bookings were made, which is also the order of the
 * waiting list. `nights` holds one row per night that is taken: its primary key is
 * what makes a second booking for the same night impossible.
 */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    guest_name TEXT NOT NULL,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL CHECK (check_out > check_in),
    total_price INTEGER NOT NULL CHECK (total_price > 0),
    status TEXT NOT NULL CHECK (status IN ('held', 'confirmed', 'waiting', 'cancelled', 'expired')),
    hold_expires_at INTEGER,
    refund_amount INTEGER NOT NULL DEFAULT 0 CHECK (refund_amount BETWEEN 0 AND total_price),
    created_at INTEGER NOT NULL,
    CHECK ((status = 'held') = (hold_expires_at IS NOT NULL))
  ) STRICT;

  CREATE INDEX IF NOT EXISTS holds_by_expiry ON bookings (hold_expires_at) WHERE status = 'held';
  CREATE INDEX IF NOT EXISTS waiting_list ON bookings (seq) WHERE status = 'waiting';

  CREATE TABLE IF NOT EXISTS nights (
    date TEXT PRIMARY KEY,
    booking INTEGER NOT NULL REFERENCES bookings (seq)
  ) STRICT, WITHOUT ROWID;

  CREATE INDEX IF NOT EXISTS nights_by_booking ON nights (booking);
`;

export type DeskOptions = {
  /** Path of the database file, or ":memory:". */
  file: string;
  holdSeconds: number;
  now?: () => number;
};

export type BookingDesk = ReturnType<typeof openBookingDesk>;

export function openBookingDesk({ file, holdSeconds, now: clock = Date.now }: DeskOptions) {
  const db = new DatabaseSync(file);
  // A booking counts only once it is on the disk, so every commit waits for that.
  // `fullfsync` makes macOS flush the drive's own cache as well.
  db.exec(`
    PRAGMA busy_timeout = 10000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA fullfsync = ON;
    PRAGMA foreign_keys = ON;
  `);
  db.exec(SCHEMA);

  const sql = {
    byId: db.prepare("SELECT * FROM bookings WHERE id = ?"),
    all: db.prepare("SELECT * FROM bookings ORDER BY seq"),
    insert: db.prepare(`
      INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
    setStatus: db.prepare(
      "UPDATE bookings SET status = ?, hold_expires_at = NULL, refund_amount = ? WHERE seq = ?",
    ),
    setStay: db.prepare(
      "UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE seq = ?",
    ),
    waiting: db.prepare(
      "SELECT * FROM bookings WHERE status = 'waiting' AND check_in >= ? ORDER BY seq",
    ),
    nextExpiry: db.prepare(`
      SELECT hold_expires_at AS time FROM bookings
      WHERE status = 'held' AND hold_expires_at <= ? ORDER BY hold_expires_at LIMIT 1`),
    holdsEndingAt: db.prepare(
      "SELECT * FROM bookings WHERE status = 'held' AND hold_expires_at = ?",
    ),
    takenNights: db.prepare("SELECT date FROM nights WHERE date >= ? AND date < ?"),
    takenByOthers: db.prepare(
      "SELECT 1 FROM nights WHERE date >= ? AND date < ? AND booking <> ? LIMIT 1",
    ),
    takeNight: db.prepare("INSERT INTO nights (date, booking) VALUES (?, ?)"),
    freeNights: db.prepare("DELETE FROM nights WHERE booking = ?"),
  };

  function isFree({ checkIn, checkOut }: Stay, exceptBooking = 0): boolean {
    return sql.takenByOthers.get(checkIn, checkOut, exceptBooking) === undefined;
  }

  function takeNights(seq: number, { checkIn, checkOut }: Stay) {
    for (const night of nightsBetween(checkIn, checkOut)) sql.takeNight.run(night, seq);
  }

  /** Nights became free at `time`: offer them to the waiting list, oldest first. */
  function serveWaitingList(time: number) {
    for (const row of sql.waiting.all(dateAt(time)) as Row[]) {
      const stay = stayOf(row);
      if (!isFree(stay)) continue;
      takeNights(row.seq, stay);
      sql.setStatus.run("confirmed", 0, row.seq);
    }
  }

  /**
   * Ends every hold that has run out, one moment at a time and in order. The waiting
   * list is served as of each moment, so the result does not depend on when, or how
   * late, this happens to be called.
   */
  function settle(now: number) {
    for (;;) {
      const next = sql.nextExpiry.get(now) as { time: number } | undefined;
      if (!next) return;
      for (const hold of sql.holdsEndingAt.all(next.time) as Row[]) {
        sql.freeNights.run(hold.seq);
        sql.setStatus.run("expired", 0, hold.seq);
      }
      serveWaitingList(next.time);
    }
  }

  /** Runs `work` alone and all or nothing, after ending the holds that have run out. */
  function change<T>(work: (now: number) => T): T {
    db.exec("BEGIN IMMEDIATE");
    try {
      const now = clock();
      settle(now);
      const result = work(now);
      db.exec("COMMIT");
      return result;
    } catch (error) {
      // A refusal is always decided before anything is written, so the holds that
      // were just ended can stay that way.
      db.exec(isRefusal(error) ? "COMMIT" : "ROLLBACK");
      throw error;
    }
  }

  /** Brings the books up to date before reading, without locking when nothing is due. */
  function read<T>(work: () => T): T {
    if (sql.nextExpiry.get(clock())) change(() => undefined);
    return work();
  }

  function find(id: string): Row {
    const row = sql.byId.get(id) as Row | undefined;
    if (!row) throw new Refusal(404, "There is no booking with this reference.");
    return row;
  }

  function newReference(): string {
    for (;;) {
      const id = `PW-${randomLetters(4)}-${randomLetters(4)}`;
      if (!sql.byId.get(id)) return id;
    }
  }

  return {
    availability(from: string, to: string) {
      return read(() => {
        const taken = new Set((sql.takenNights.all(from, to) as { date: string }[]).map((n) => n.date));
        return nightsBetween(from, to).map((date) => ({ date, available: !taken.has(date) }));
      });
    },

    list(): Booking[] {
      return read(() => (sql.all.all() as Row[]).map(toBooking));
    },

    get(id: string): Booking {
      return read(() => toBooking(find(id)));
    },

    create(body: unknown): Booking {
      return change((now) => {
        const request = readNewBooking(body, now);
        const free = isFree(request);
        if (!free && !request.waitlist) {
          throw new Refusal(409, "The room is already taken on at least one of these nights.");
        }
        const status: BookingStatus = !free ? "waiting" : request.hold ? "held" : "confirmed";
        const id = newReference();
        const { lastInsertRowid } = sql.insert.run(
          id,
          request.guestName,
          request.checkIn,
          request.checkOut,
          priceOf(request),
          status,
          status === "held" ? now + Math.round(holdSeconds * 1000) : null,
          now,
        );
        if (free) takeNights(Number(lastInsertRowid), request);
        return toBooking(find(id));
      });
    },

    confirm(id: string): Booking {
      return change(() => {
        const row = find(id);
        if (row.status === "confirmed") return toBooking(row);
        if (row.status !== "held") throw new Refusal(409, NOT_CONFIRMABLE[row.status]);
        sql.setStatus.run("confirmed", 0, row.seq);
        return toBooking(find(id));
      });
    },

    move(id: string, body: unknown): Booking {
      return change((now) => {
        const row = find(id);
        const stay = readStay(body, now);
        if (row.status !== "confirmed") {
          throw new Refusal(409, `Only a confirmed booking can be moved. This one is ${row.status}.`);
        }
        if (!isFree(stay, row.seq)) {
          throw new Refusal(409, "Another guest has the room on at least one of these nights.");
        }
        sql.freeNights.run(row.seq);
        takeNights(row.seq, stay);
        sql.setStay.run(stay.checkIn, stay.checkOut, priceOf(stay), row.seq);
        serveWaitingList(now);
        return toBooking(find(id));
      });
    },

    cancel(id: string): Booking {
      return change((now) => {
        const row = find(id);
        if (row.status === "cancelled") return toBooking(row);
        if (row.status === "expired") {
          throw new Refusal(409, "This hold has already run out, so there is nothing to cancel.");
        }
        const refund = row.status === "confirmed" ? refundFor(row, dateAt(now)) : 0;
        sql.freeNights.run(row.seq);
        sql.setStatus.run("cancelled", refund, row.seq);
        if (row.status !== "waiting") serveWaitingList(now);
        return toBooking(find(id));
      });
    },

    close() {
      db.close();
    },
  };
}

const NOT_CONFIRMABLE = {
  waiting: "This booking is on the waiting list. It is confirmed by itself once its nights are free.",
  cancelled: "This booking was cancelled, so it cannot be confirmed.",
  expired: "This hold has run out, so it can no longer be confirmed.",
};

function stayOf(row: Row): Stay {
  return { checkIn: row.check_in, checkOut: row.check_out };
}

function priceOf({ checkIn, checkOut }: Stay): number {
  return daysBetween(checkIn, checkOut) * ROOM.pricePerNight;
}

function refundFor(row: Row, today: string): number {
  const days = daysBetween(today, row.check_in);
  if (days >= 7) return row.total_price;
  if (days >= 2) return Math.floor(row.total_price / 2);
  return 0;
}

function toBooking(row: Row): Booking {
  return {
    id: row.id,
    guestName: row.guest_name,
    checkIn: row.check_in,
    checkOut: row.check_out,
    totalPrice: row.total_price,
    status: row.status,
    holdExpiresAt: row.hold_expires_at === null ? null : new Date(row.hold_expires_at).toISOString(),
    refundAmount: row.refund_amount,
  };
}

/** Letters and digits that are hard to mix up when read aloud at a front desk. */
const REFERENCE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function randomLetters(count: number): string {
  let letters = "";
  while (letters.length < count) letters += REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)];
  return letters;
}
