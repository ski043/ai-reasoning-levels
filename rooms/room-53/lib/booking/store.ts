// The booking system. All state lives in one SQLite file in DATA_DIR.
//
// Concurrency and consistency rest on three things:
//  1. Every public method is one synchronous `BEGIN IMMEDIATE` transaction, so
//     requests are applied one after another and never see half-done work.
//  2. Each transaction first "settles" the past: every hold that has run out is
//     expired at its own expiry instant, in order, and the waiting list is
//     served at that instant. So the outcome never depends on when a request
//     happens to arrive, or on whether the app was running.
//  3. The `nights` table has one row per taken night, with the night as its
//     primary key. The database itself refuses a double booking.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomInt } from "node:crypto";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { dayOfInstant, formatDay } from "./dates.ts";
import { BookingError } from "./errors.ts";
import { MAX_STAY_NIGHTS } from "./room.ts";
import { validateMove, validateNewBooking, validateRange } from "./validate.ts";

export type Status =
  | "held"
  | "confirmed"
  | "waiting"
  | "cancelled"
  | "expired";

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

export type Night = { date: string; available: boolean };

type Row = {
  seq: number;
  id: string;
  guest_name: string;
  check_in: number;
  check_out: number;
  total_price: number;
  status: Status;
  hold_expires_at: number | null;
  refund_amount: number;
};

export type StoreOptions = {
  dataDir: string;
  holdSeconds: number;
  pricePerNight: number;
  /** Injected so that tests can move time. */
  now?: () => number;
};

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    seq             INTEGER PRIMARY KEY AUTOINCREMENT,
    id              TEXT    NOT NULL UNIQUE,
    guest_name      TEXT    NOT NULL,
    check_in        INTEGER NOT NULL,
    check_out       INTEGER NOT NULL CHECK (check_out > check_in),
    total_price     INTEGER NOT NULL,
    status          TEXT    NOT NULL
      CHECK (status IN ('held','confirmed','waiting','cancelled','expired')),
    hold_expires_at INTEGER,
    refund_amount   INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS bookings_holds
    ON bookings (hold_expires_at) WHERE status = 'held';
  CREATE INDEX IF NOT EXISTS bookings_waiting_dates
    ON bookings (check_in) WHERE status = 'waiting';
  CREATE TABLE IF NOT EXISTS nights (
    night       INTEGER PRIMARY KEY,
    booking_seq INTEGER NOT NULL REFERENCES bookings (seq)
  );
  CREATE INDEX IF NOT EXISTS nights_booking ON nights (booking_seq);
`;

// No 0/O, 1/I/L or U, so a reference can be read aloud at a front desk.
const ID_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

function newId(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += ID_ALPHABET[randomInt(ID_ALPHABET.length)];
  return `XMAS-${s.slice(0, 4)}-${s.slice(4)}`;
}

/** Refund for cancelling a confirmed booking `days` days before check-in. */
export function refundFor(days: number, totalPrice: number): number {
  if (days >= 7) return totalPrice;
  if (days >= 2) return Math.floor(totalPrice / 2);
  return 0;
}

function toBooking(r: Row): Booking {
  return {
    id: r.id,
    guestName: r.guest_name,
    checkIn: formatDay(r.check_in),
    checkOut: formatDay(r.check_out),
    totalPrice: r.total_price,
    status: r.status,
    holdExpiresAt:
      r.status === "held" && r.hold_expires_at !== null
        ? new Date(r.hold_expires_at).toISOString()
        : null,
    refundAmount: r.refund_amount,
  };
}

export class BookingStore {
  private readonly db: DatabaseSync;
  private readonly holdMs: number;
  private readonly price: number;
  private readonly clock: () => number;
  private readonly statements = new Map<string, StatementSync>();

  constructor(options: StoreOptions) {
    mkdirSync(options.dataDir, { recursive: true });
    this.db = new DatabaseSync(join(options.dataDir, "bookings.db"));
    // A committed booking must survive a crash or a power cut.
    this.db.exec(`
      PRAGMA busy_timeout = 10000;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA fullfsync = ON;
      PRAGMA foreign_keys = ON;
    `);
    this.db.exec(SCHEMA);
    this.holdMs = Math.round(options.holdSeconds * 1000);
    this.price = options.pricePerNight;
    this.clock = options.now ?? Date.now;
  }

  close(): void {
    this.db.close();
  }

  availability(from: unknown, to: unknown): Night[] {
    return this.transaction(() => {
      const range = validateRange(from, to);
      const taken = new Set(
        this.sql("SELECT night FROM nights WHERE night >= ? AND night < ?")
          .all(range.from, range.to)
          .map((r) => Number(r.night)),
      );
      const nights: Night[] = [];
      for (let day = range.from; day < range.to; day++) {
        nights.push({ date: formatDay(day), available: !taken.has(day) });
      }
      return nights;
    });
  }

  list(): Booking[] {
    return this.transaction(() =>
      (
        this.sql("SELECT * FROM bookings ORDER BY seq")
          .all() as unknown as Row[]
      ).map(toBooking),
    );
  }

  get(id: string): Booking {
    return this.transaction(() => toBooking(this.row(id)));
  }

  create(body: unknown): Booking {
    return this.transaction((now) => {
      const req = validateNewBooking(body, dayOfInstant(now));
      const free = this.isFree(req.checkIn, req.checkOut);
      if (!free && !req.waitlist) {
        throw new BookingError(
          409,
          "Sorry, at least one of those nights is already taken. You can join the waiting list instead.",
        );
      }
      const status: Status = !free ? "waiting" : req.hold ? "held" : "confirmed";
      let id = newId();
      while (this.find(id)) id = newId();
      const inserted = this.sql(
          `INSERT INTO bookings
             (id, guest_name, check_in, check_out, total_price, status, hold_expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          req.guestName,
          req.checkIn,
          req.checkOut,
          (req.checkOut - req.checkIn) * this.price,
          status,
          status === "held" ? now + this.holdMs : null,
        );
      if (status !== "waiting") {
        this.takeNights(
          Number(inserted.lastInsertRowid),
          req.checkIn,
          req.checkOut,
        );
      }
      // A zero-length hold is already over; show it as such.
      this.settle(now);
      return toBooking(this.row(id));
    });
  }

  confirm(id: string): Booking {
    return this.transaction(() => {
      const row = this.row(id);
      if (row.status === "confirmed") return toBooking(row);
      if (row.status !== "held") {
        throw new BookingError(
          409,
          {
            waiting:
              "This booking is on the waiting list. It will be confirmed automatically if the nights become free.",
            cancelled: "This booking was cancelled, so it cannot be confirmed.",
            expired:
              "The hold ran out before it was confirmed. Please book again.",
          }[row.status],
        );
      }
      this.sql(
          "UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE seq = ?",
        )
        .run(row.seq);
      return toBooking(this.row(id));
    });
  }

  move(id: string, body: unknown): Booking {
    return this.transaction((now) => {
      const row = this.row(id);
      const today = dayOfInstant(now);
      const stay = validateMove(body, today);
      if (row.status !== "confirmed") {
        throw new BookingError(
          409,
          "Only a confirmed booking can be moved to other dates.",
        );
      }
      const clash = this.sql(
          "SELECT 1 FROM nights WHERE night >= ? AND night < ? AND booking_seq <> ? LIMIT 1",
        )
        .get(stay.checkIn, stay.checkOut, row.seq);
      if (clash) {
        throw new BookingError(
          409,
          "Sorry, some of those nights are taken. Your booking is unchanged.",
        );
      }
      this.freeNights(row.seq);
      this.takeNights(row.seq, stay.checkIn, stay.checkOut);
      this.sql(
          "UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE seq = ?",
        )
        .run(
          stay.checkIn,
          stay.checkOut,
          (stay.checkOut - stay.checkIn) * this.price,
          row.seq,
        );
      this.serveWaitingList(today, row.check_in, row.check_out);
      return toBooking(this.row(id));
    });
  }

  cancel(id: string): Booking {
    return this.transaction((now) => {
      const row = this.row(id);
      if (row.status === "cancelled") return toBooking(row);
      if (row.status === "expired") {
        throw new BookingError(
          409,
          "This hold already ran out, so there is nothing to cancel.",
        );
      }
      const today = dayOfInstant(now);
      const refund =
        row.status === "confirmed"
          ? refundFor(row.check_in - today, row.total_price)
          : 0;
      this.sql(
          "UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ? WHERE seq = ?",
        )
        .run(refund, row.seq);
      if (row.status !== "waiting") {
        this.freeNights(row.seq);
        this.serveWaitingList(today, row.check_in, row.check_out);
      }
      return toBooking(this.row(id));
    });
  }

  // --- internals ------------------------------------------------------------

  /**
   * Runs `operation` atomically, after bringing the books up to date. A refused
   * request (BookingError) undoes only its own work: holds that expired stay
   * expired.
   */
  private transaction<T>(operation: (now: number) => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    let open = true;
    try {
      // Read the clock only once we hold the lock, so time never runs
      // backwards from one transaction to the next.
      const now = this.clock();
      this.settle(now);
      this.db.exec("SAVEPOINT operation");
      let result: T;
      try {
        result = operation(now);
      } catch (error) {
        this.db.exec("ROLLBACK TO operation");
        if (error instanceof BookingError) {
          this.db.exec("COMMIT");
          open = false;
        }
        throw error;
      }
      this.db.exec("COMMIT");
      open = false;
      return result;
    } finally {
      if (open) this.db.exec("ROLLBACK");
    }
  }

  /** Expires every hold that has run out by `now`, oldest expiry first. */
  private settle(now: number): void {
    const next = this.sql(
      "SELECT MIN(hold_expires_at) AS at FROM bookings WHERE status = 'held' AND hold_expires_at <= ?",
    );
    for (;;) {
      const at = next.get(now)?.at;
      if (at === null || at === undefined) return;
      // Holds that end at the very same instant free their nights together.
      const ended = this.sql(
        "SELECT seq, check_in, check_out FROM bookings WHERE status = 'held' AND hold_expires_at = ?",
      ).all(at) as unknown as Row[];
      let from = Infinity;
      let to = -Infinity;
      for (const hold of ended) {
        this.sql(
          "UPDATE bookings SET status = 'expired', hold_expires_at = NULL WHERE seq = ?",
        ).run(hold.seq);
        this.freeNights(hold.seq);
        from = Math.min(from, hold.check_in);
        to = Math.max(to, hold.check_out);
      }
      // "Today" is the day the hold ended, not the day we noticed.
      this.serveWaitingList(dayOfInstant(Number(at)), from, to);
    }
  }

  /**
   * Confirms, oldest first, every waiting booking that fits now that nights
   * between `from` and `to` have come free. Nothing on the list fitted before,
   * so only a request that touches those nights can fit now, which keeps this
   * quick however long the list grows.
   */
  private serveWaitingList(today: number, from: number, to: number): void {
    const waiting = this.sql(
      `SELECT * FROM bookings INDEXED BY bookings_waiting_dates
       WHERE status = 'waiting' AND check_in >= ? AND check_in < ? AND check_out > ?
       ORDER BY seq`,
    ).all(
      // no stay is longer than the maximum, so none starting earlier reaches `from`
      Math.max(today, from - MAX_STAY_NIGHTS + 1),
      to,
      from,
    ) as unknown as Row[];
    for (const w of waiting) {
      if (!this.isFree(w.check_in, w.check_out)) continue;
      this.takeNights(w.seq, w.check_in, w.check_out);
      this.sql("UPDATE bookings SET status = 'confirmed' WHERE seq = ?").run(w.seq);
    }
  }

  private isFree(checkIn: number, checkOut: number): boolean {
    return !this.sql("SELECT 1 FROM nights WHERE night >= ? AND night < ? LIMIT 1")
      .get(checkIn, checkOut);
  }

  private takeNights(seq: number, checkIn: number, checkOut: number): void {
    const insert = this.sql(
      "INSERT INTO nights (night, booking_seq) VALUES (?, ?)",
    );
    for (let night = checkIn; night < checkOut; night++) insert.run(night, seq);
  }

  private freeNights(seq: number): void {
    this.sql("DELETE FROM nights WHERE booking_seq = ?").run(seq);
  }

  /** A prepared statement, compiled once. */
  private sql(text: string): StatementSync {
    let statement = this.statements.get(text);
    if (!statement) {
      statement = this.db.prepare(text);
      this.statements.set(text, statement);
    }
    return statement;
  }

  private find(id: string): Row | undefined {
    return this.sql("SELECT * FROM bookings WHERE id = ?").get(id) as
      | Row
      | undefined;
  }

  private row(id: string): Row {
    const row = this.find(id);
    if (!row) {
      throw new BookingError(404, "We could not find a booking with that reference.");
    }
    return row;
  }
}
