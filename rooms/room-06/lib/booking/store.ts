import { randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { dateAt, daysBetween, nightsBetween } from "./dates.ts";
import { refundFor } from "./refund.ts";
import { conflict, notFound } from "./errors.ts";
import { parseNewBooking, parseStay } from "./validate.ts";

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
  status: BookingStatus;
  hold_expires_at: number | null;
  refund_amount: number;
};

export type StoreOptions = {
  dataDir: string;
  pricePerNight: number;
  holdSeconds: number;
  /** Replaced in tests, so weeks can pass in a millisecond. */
  now?: () => number;
};

// `night` is the primary key of taken_nights, so the database itself refuses to
// give one night to two guests, whatever the code above it does.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    seq             INTEGER PRIMARY KEY AUTOINCREMENT,
    id              TEXT NOT NULL UNIQUE,
    guest_name      TEXT NOT NULL,
    check_in        TEXT NOT NULL,
    check_out       TEXT NOT NULL,
    status          TEXT NOT NULL
                    CHECK (status IN ('held', 'confirmed', 'waiting', 'cancelled', 'expired')),
    hold_expires_at INTEGER,
    refund_amount   INTEGER NOT NULL DEFAULT 0,
    created_at      INTEGER NOT NULL,
    CHECK ((status = 'held') = (hold_expires_at IS NOT NULL)),
    CHECK (check_in < check_out)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS bookings_waiting ON bookings (seq) WHERE status = 'waiting';
  CREATE INDEX IF NOT EXISTS bookings_held ON bookings (hold_expires_at) WHERE status = 'held';
  CREATE TABLE IF NOT EXISTS taken_nights (
    night      TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL REFERENCES bookings (id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS taken_nights_booking ON taken_nights (booking_id);
`;

// No 0/O, 1/I/L or U, so a booking number survives being copied off a page by hand.
const ID_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const newId = () =>
  Array.from({ length: 12 }, (_, i) =>
    (i > 0 && i % 4 === 0 ? "-" : "") + ID_ALPHABET[randomInt(ID_ALPHABET.length)],
  ).join("");

/**
 * All booking rules in one place. Every method is synchronous and every change
 * runs in one `BEGIN IMMEDIATE` transaction, so requests cannot interleave, even
 * from several processes sharing the same data folder.
 *
 * Nothing runs on a timer. Before anything is read or changed, `settle` replays
 * the holds that have run out since last time, in order, at their exact times.
 */
export class BookingStore {
  readonly #db: DatabaseSync;
  readonly #price: number;
  readonly #holdMs: number;
  readonly #now: () => number;
  readonly #statements = new Map<string, StatementSync>();

  constructor(options: StoreOptions) {
    mkdirSync(options.dataDir, { recursive: true });
    this.#db = new DatabaseSync(join(options.dataDir, "bookings.sqlite"));
    this.#price = options.pricePerNight;
    this.#holdMs = Math.round(options.holdSeconds * 1000);
    this.#now = options.now ?? Date.now;
    // FULL + fullfsync: a booking is on the disk before the guest hears "yes".
    this.#db.exec(`
      PRAGMA busy_timeout = 15000;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA fullfsync = ON;
      PRAGMA foreign_keys = ON;
    `);
    this.#db.exec(`BEGIN IMMEDIATE; ${SCHEMA} COMMIT;`);
  }

  close() {
    this.#db.close();
  }

  availability(from: string, to: string) {
    this.#settleIfNeeded();
    const taken = new Set(
      this.#sql("SELECT night FROM taken_nights WHERE night >= ? AND night < ?")
        .all(from, to)
        .map((row) => row.night as string),
    );
    return nightsBetween(from, to).map((date) => ({ date, available: !taken.has(date) }));
  }

  list(): Booking[] {
    this.#settleIfNeeded();
    const rows = this.#sql("SELECT * FROM bookings ORDER BY seq").all() as unknown as Row[];
    return rows.map((row) => this.#toBooking(row));
  }

  get(id: string): Booking {
    this.#settleIfNeeded();
    return this.#toBooking(this.#find(id));
  }

  create(body: unknown): Booking {
    return this.#change((now) => {
      const request = parseNewBooking(body, dateAt(now));
      const free = this.#isFree(request.checkIn, request.checkOut);
      if (!free && !request.waitlist) {
        throw conflict(
          "Someone else has the room for at least one of those nights. " +
            "Choose other dates or join the waiting list.",
        );
      }
      const status = !free ? "waiting" : request.hold ? "held" : "confirmed";
      const id = this.#unusedId();
      this.#sql(
        `INSERT INTO bookings (id, guest_name, check_in, check_out, status, hold_expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        request.guestName,
        request.checkIn,
        request.checkOut,
        status,
        status === "held" ? now + this.#holdMs : null,
        now,
      );
      if (free) this.#takeNights(id, request.checkIn, request.checkOut);
      return this.#toBooking(this.#find(id));
    });
  }

  confirm(id: string): Booking {
    return this.#change(() => {
      const row = this.#find(id);
      if (row.status !== "confirmed") {
        if (row.status !== "held") throw conflict(CONFIRM_REFUSALS[row.status]);
        this.#sql(
          "UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE id = ?",
        ).run(id);
      }
      return this.#toBooking(this.#find(id));
    });
  }

  move(id: string, body: unknown): Booking {
    return this.#change((now) => {
      const row = this.#find(id);
      const today = dateAt(now);
      const stay = parseStay(body, today);
      if (row.status !== "confirmed") throw conflict(MOVE_REFUSALS[row.status]);
      this.#releaseNights(id);
      if (!this.#isFree(stay.checkIn, stay.checkOut)) {
        // Rolls back, so the booking gets its old nights back untouched.
        throw conflict(
          "Someone else has the room for at least one of those nights. Your booking has not changed.",
        );
      }
      this.#takeNights(id, stay.checkIn, stay.checkOut);
      this.#sql("UPDATE bookings SET check_in = ?, check_out = ? WHERE id = ?").run(
        stay.checkIn,
        stay.checkOut,
        id,
      );
      this.#serveWaitingList(today);
      return this.#toBooking(this.#find(id));
    });
  }

  cancel(id: string): Booking {
    return this.#change((now) => {
      const row = this.#find(id);
      if (row.status === "expired") {
        throw conflict("This hold has already run out, so there is nothing to cancel.");
      }
      if (row.status !== "cancelled") {
        const today = dateAt(now);
        const refund = row.status === "confirmed" ? refundFor(this.#total(row), daysBetween(today, row.check_in)) : 0;
        this.#sql(
          `UPDATE bookings SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ?
           WHERE id = ?`,
        ).run(refund, id);
        if (row.status !== "waiting") {
          this.#releaseNights(id);
          this.#serveWaitingList(today);
        }
      }
      return this.#toBooking(this.#find(id));
    });
  }

  // --- Time -----------------------------------------------------------------

  /** Reads stay lock-free unless a hold has actually run out. */
  #settleIfNeeded() {
    const due = this.#sql(
      "SELECT 1 FROM bookings WHERE status = 'held' AND hold_expires_at <= ? LIMIT 1",
    ).get(this.#now());
    if (due) this.#change(() => undefined);
  }

  /**
   * Handles every hold that ran out by `now` as if someone had been watching the
   * clock. Holds that end at the same instant all end before the waiting list is
   * served, and "today" is the date at that instant, not the date now.
   */
  #settle(now: number) {
    for (;;) {
      const next = this.#sql(
        `SELECT hold_expires_at AS time FROM bookings
         WHERE status = 'held' AND hold_expires_at <= ? ORDER BY hold_expires_at LIMIT 1`,
      ).get(now) as { time: number } | undefined;
      if (!next) return;
      this.#sql(
        `DELETE FROM taken_nights WHERE booking_id IN
         (SELECT id FROM bookings WHERE status = 'held' AND hold_expires_at = ?)`,
      ).run(next.time);
      this.#sql(
        `UPDATE bookings SET status = 'expired', hold_expires_at = NULL
         WHERE status = 'held' AND hold_expires_at = ?`,
      ).run(next.time);
      this.#serveWaitingList(dateAt(next.time));
    }
  }

  /** Oldest first; whoever still does not fit keeps their place. */
  #serveWaitingList(today: string) {
    const waiting = this.#sql(
      `SELECT id, check_in, check_out FROM bookings
       WHERE status = 'waiting' AND check_in >= ? ORDER BY seq`,
    ).all(today) as unknown as Row[];
    for (const row of waiting) {
      if (!this.#isFree(row.check_in, row.check_out)) continue;
      this.#takeNights(row.id, row.check_in, row.check_out);
      this.#sql("UPDATE bookings SET status = 'confirmed' WHERE id = ?").run(row.id);
    }
  }

  // --- Nights ---------------------------------------------------------------

  #isFree(checkIn: string, checkOut: string): boolean {
    return !this.#sql(
      "SELECT 1 FROM taken_nights WHERE night >= ? AND night < ? LIMIT 1",
    ).get(checkIn, checkOut);
  }

  #takeNights(id: string, checkIn: string, checkOut: string) {
    const insert = this.#sql("INSERT INTO taken_nights (night, booking_id) VALUES (?, ?)");
    for (const night of nightsBetween(checkIn, checkOut)) insert.run(night, id);
  }

  #releaseNights(id: string) {
    this.#sql("DELETE FROM taken_nights WHERE booking_id = ?").run(id);
  }

  // --- Rows -----------------------------------------------------------------

  #total(row: Row): number {
    return daysBetween(row.check_in, row.check_out) * this.#price;
  }

  #find(id: string): Row {
    const row = this.#sql("SELECT * FROM bookings WHERE id = ?").get(id) as unknown as
      | Row
      | undefined;
    if (!row) throw notFound("There is no booking with that number.");
    return row;
  }

  #unusedId(): string {
    for (;;) {
      const id = newId();
      if (!this.#sql("SELECT 1 FROM bookings WHERE id = ?").get(id)) return id;
    }
  }

  #toBooking(row: Row): Booking {
    return {
      id: row.id,
      guestName: row.guest_name,
      checkIn: row.check_in,
      checkOut: row.check_out,
      totalPrice: this.#total(row),
      status: row.status,
      holdExpiresAt:
        row.hold_expires_at === null ? null : new Date(row.hold_expires_at).toISOString(),
      refundAmount: row.refund_amount,
    };
  }

  // --- Database -------------------------------------------------------------

  #sql(text: string): StatementSync {
    let statement = this.#statements.get(text);
    if (!statement) {
      statement = this.#db.prepare(text);
      this.#statements.set(text, statement);
    }
    return statement;
  }

  /**
   * Runs one change. Holds that ran out are settled in their own transaction
   * first, so a refused request never undoes them. The clock is read once the
   * write lock is held: waiting for the lock takes time too.
   */
  #change<T>(work: (now: number) => T): T {
    this.#transaction(() => this.#settle(this.#now()));
    return this.#transaction(() => {
      const now = this.#now();
      this.#settle(now);
      return work(now);
    });
  }

  #transaction<T>(work: () => T): T {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.#db.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.#db.isTransaction) this.#db.exec("ROLLBACK");
      throw error;
    }
  }
}

const CONFIRM_REFUSALS = {
  waiting: "This booking is still on the waiting list. It is confirmed by itself when the nights become free.",
  cancelled: "This booking was cancelled, so it can no longer be confirmed.",
  expired: "This hold has run out. Please make a new booking.",
} as const;

const MOVE_REFUSALS = {
  held: "Confirm this hold first; then you can move it to other dates.",
  waiting: "This booking is still on the waiting list, so it cannot be moved.",
  cancelled: "This booking was cancelled, so it cannot be moved.",
  expired: "This hold has run out, so it cannot be moved.",
} as const;
