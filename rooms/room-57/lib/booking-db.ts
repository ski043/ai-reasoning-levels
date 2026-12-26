import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Booking, BookingStatus, NightAvailability } from "./booking-types";
import {
  diffDaysUtc,
  enumerateNights,
  getTodayUtc,
  parseUtcDate,
  toUtcDateString,
} from "./dates";
import { SUITE_ROOM } from "./room-config";

export class ApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface BookingRow {
  seq: number;
  id: string;
  guest_name: string;
  check_in: string;
  check_out: string;
  total_price: number;
  status: BookingStatus;
  hold_expires_at: string | null;
  hold_expires_at_ms: number | null;
  refund_amount: number;
  created_at_ms: number;
}

interface ActiveInterval {
  check_in: string;
  check_out: string;
}

let cachedDb: DatabaseSync | null = null;
let cachedDbPath: string | null = null;

function resolveDbPath(): string {
  const dataDir = process.env.DATA_DIR || "./data";
  const resolvedDir = path.resolve(/*turbopackIgnore: true*/ dataDir);
  fs.mkdirSync(resolvedDir, { recursive: true });
  return path.join(/*turbopackIgnore: true*/ resolvedDir, "bookings.sqlite");
}

function getHoldDurationMs(): number {
  const raw = process.env.HOLD_SECONDS;
  if (raw !== undefined && raw.trim() !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.round(parsed * 1000);
    }
  }
  return 600_000;
}

function getDb(): DatabaseSync {
  const targetPath = resolveDbPath();
  if (cachedDb && cachedDbPath === targetPath) {
    return cachedDb;
  }
  if (cachedDb) {
    try {
      cachedDb.close();
    } catch {
      // Ignore close error on path switch
    }
    cachedDb = null;
    cachedDbPath = null;
  }

  const db = new DatabaseSync(targetPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 15000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS bookings (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      guest_name TEXT NOT NULL,
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      total_price INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('held', 'confirmed', 'waiting', 'cancelled', 'expired')),
      hold_expires_at TEXT,
      hold_expires_at_ms INTEGER,
      refund_amount INTEGER NOT NULL DEFAULT 0,
      created_at_ms INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_status_dates
      ON bookings (status, check_in, check_out);

    CREATE INDEX IF NOT EXISTS idx_bookings_held_expiry
      ON bookings (status, hold_expires_at_ms);
  `);

  cachedDb = db;
  cachedDbPath = targetPath;
  return db;
}

function rowToBooking(row: BookingRow): Booking {
  return {
    id: row.id,
    guestName: row.guest_name,
    checkIn: row.check_in,
    checkOut: row.check_out,
    totalPrice: row.total_price,
    status: row.status,
    holdExpiresAt: row.status === "held" ? row.hold_expires_at : null,
    refundAmount: row.refund_amount,
  };
}

function isBusyError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes("database is locked") ||
    msg.includes("sqlite_busy") ||
    msg.includes("database table is locked")
  );
}

function withImmediateTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  const maxAttempts = 8;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      db.exec("BEGIN IMMEDIATE");
    } catch (err) {
      if (isBusyError(err) && attempt < maxAttempts - 1) {
        continue;
      }
      throw err;
    }

    try {
      const result = fn(db);
      db.exec("COMMIT");
      return result;
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // Ignore rollback failure if transaction already aborted
      }
      if (isBusyError(err) && attempt < maxAttempts - 1) {
        continue;
      }
      throw err;
    }
  }

  throw new Error("Could not acquire database transaction lock.");
}

function promoteWaitlist(db: DatabaseSync, todayUtc: string): void {
  const waitingRows = db
    .prepare(
      `SELECT seq, id, check_in, check_out
       FROM bookings
       WHERE status = 'waiting'
       ORDER BY seq ASC`
    )
    .all() as unknown as Array<{
    seq: number;
    id: string;
    check_in: string;
    check_out: string;
  }>;

  if (waitingRows.length === 0) return;

  const active = db
    .prepare(
      `SELECT check_in, check_out
       FROM bookings
       WHERE status IN ('held', 'confirmed')`
    )
    .all() as unknown as ActiveInterval[];

  const confirmStmt = db.prepare(
    `UPDATE bookings
     SET status = 'confirmed', hold_expires_at = NULL, hold_expires_at_ms = NULL
     WHERE id = ?`
  );

  for (const w of waitingRows) {
    if (w.check_in < todayUtc) {
      continue;
    }
    const conflicts = active.some(
      (a) => a.check_in < w.check_out && w.check_in < a.check_out
    );
    if (!conflicts) {
      confirmStmt.run(w.id);
      active.push({ check_in: w.check_in, check_out: w.check_out });
    }
  }
}

/**
 * Replays every hold expiration chronologically at its exact holdExpiresAt
 * timestamp, immediately promoting eligible waiting bookings after each instant.
 */
function settleExpiredHolds(db: DatabaseSync, nowMs: number): void {
  const minExpStmt = db.prepare(
    `SELECT MIN(hold_expires_at_ms) AS min_exp
     FROM bookings
     WHERE status = 'held' AND hold_expires_at_ms <= ?`
  );
  const expireAtStmt = db.prepare(
    `UPDATE bookings
     SET status = 'expired', hold_expires_at = NULL, hold_expires_at_ms = NULL
     WHERE status = 'held' AND hold_expires_at_ms = ?`
  );

  while (true) {
    const row = minExpStmt.get(nowMs) as
      | { min_exp: number | null }
      | undefined;
    if (!row || row.min_exp === null || row.min_exp === undefined) {
      break;
    }

    const eventMs = Number(row.min_exp);
    expireAtStmt.run(eventMs);

    const eventDateUtc = toUtcDateString(eventMs);
    promoteWaitlist(db, eventDateUtc);
  }
}

function hasPendingExpiredHold(db: DatabaseSync, nowMs: number): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS found
       FROM bookings
       WHERE status = 'held' AND hold_expires_at_ms <= ?
       LIMIT 1`
    )
    .get(nowMs) as { found?: number } | undefined;
  return Boolean(row && row.found === 1);
}

function validateStayDates(
  checkInRaw: unknown,
  checkOutRaw: unknown,
  todayUtc: string
): { checkIn: string; checkOut: string; nights: number } {
  const checkInParsed = parseUtcDate(checkInRaw);
  const checkOutParsed = parseUtcDate(checkOutRaw);

  if (!checkInParsed) {
    throw new ApiError(
      400,
      "checkIn must be a valid calendar date in YYYY-MM-DD format."
    );
  }
  if (!checkOutParsed) {
    throw new ApiError(
      400,
      "checkOut must be a valid calendar date in YYYY-MM-DD format."
    );
  }
  if (checkInParsed.dateStr < todayUtc) {
    throw new ApiError(400, "checkIn must be today or a future date (UTC).");
  }

  const nights = diffDaysUtc(checkInParsed.dateStr, checkOutParsed.dateStr);
  if (nights < 1) {
    throw new ApiError(
      400,
      "checkOut must be at least one night after checkIn."
    );
  }
  if (nights > 30) {
    throw new ApiError(400, "A stay cannot be longer than 30 nights.");
  }

  return {
    checkIn: checkInParsed.dateStr,
    checkOut: checkOutParsed.dateStr,
    nights,
  };
}

function hasConflict(
  db: DatabaseSync,
  checkIn: string,
  checkOut: string,
  excludeId?: string
): boolean {
  const row = excludeId
    ? (db
        .prepare(
          `SELECT 1 AS found
           FROM bookings
           WHERE status IN ('held', 'confirmed')
             AND id != ?
             AND check_in < ?
             AND ? < check_out
           LIMIT 1`
        )
        .get(excludeId, checkOut, checkIn) as { found?: number } | undefined)
    : (db
        .prepare(
          `SELECT 1 AS found
           FROM bookings
           WHERE status IN ('held', 'confirmed')
             AND check_in < ?
             AND ? < check_out
           LIMIT 1`
        )
        .get(checkOut, checkIn) as { found?: number } | undefined);
  return Boolean(row && row.found === 1);
}

export function getAvailability(
  fromRaw: string | null,
  toRaw: string | null
): NightAvailability[] {
  const fromParsed = parseUtcDate(fromRaw);
  const toParsed = parseUtcDate(toRaw);

  if (!fromParsed) {
    throw new ApiError(
      400,
      "Query parameter 'from' must be a valid YYYY-MM-DD date."
    );
  }
  if (!toParsed) {
    throw new ApiError(
      400,
      "Query parameter 'to' must be a valid YYYY-MM-DD date."
    );
  }
  if (fromParsed.utcMs > toParsed.utcMs) {
    throw new ApiError(
      400,
      "Query parameter 'to' must be on or after 'from'."
    );
  }
  const spanDays = diffDaysUtc(fromParsed.dateStr, toParsed.dateStr);
  if (spanDays > 3660) {
    throw new ApiError(
      400,
      "Availability date range cannot exceed 3660 nights."
    );
  }

  const nowMs = Date.now();
  const db = getDb();
  const readActive = (database: DatabaseSync): ActiveInterval[] =>
    database
      .prepare(
        `SELECT check_in, check_out
         FROM bookings
         WHERE status IN ('held', 'confirmed')
           AND check_in < ?
           AND ? < check_out`
      )
      .all(toParsed.dateStr, fromParsed.dateStr) as unknown as ActiveInterval[];

  const active = hasPendingExpiredHold(db, nowMs)
    ? withImmediateTransaction((txDb) => {
        settleExpiredHolds(txDb, Date.now());
        return readActive(txDb);
      })
    : readActive(db);

  const nights = enumerateNights(fromParsed.dateStr, toParsed.dateStr);
  return nights.map((date) => {
    const occupied = active.some(
      (a) => a.check_in <= date && date < a.check_out
    );
    return { date, available: !occupied };
  });
}

export function listBookings(): Booking[] {
  const nowMs = Date.now();
  const db = getDb();
  const readAll = (database: DatabaseSync): BookingRow[] =>
    database
      .prepare(`SELECT * FROM bookings ORDER BY seq ASC`)
      .all() as unknown as BookingRow[];

  const rows = hasPendingExpiredHold(db, nowMs)
    ? withImmediateTransaction((txDb) => {
        settleExpiredHolds(txDb, Date.now());
        return readAll(txDb);
      })
    : readAll(db);

  return rows.map(rowToBooking);
}

export function getBookingById(id: string): Booking {
  const nowMs = Date.now();
  const db = getDb();
  const readOne = (database: DatabaseSync): BookingRow | undefined =>
    database
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow | undefined;

  const row = hasPendingExpiredHold(db, nowMs)
    ? withImmediateTransaction((txDb) => {
        settleExpiredHolds(txDb, Date.now());
        return readOne(txDb);
      })
    : readOne(db);

  if (!row) {
    throw new ApiError(404, "Booking not found.");
  }
  return rowToBooking(row);
}

export interface CreateBookingInput {
  guestName?: unknown;
  checkIn?: unknown;
  checkOut?: unknown;
  hold?: unknown;
  waitlist?: unknown;
}

export function createBooking(input: CreateBookingInput): Booking {
  if (typeof input.guestName !== "string") {
    throw new ApiError(400, "guestName is required and must be a string.");
  }
  const trimmedName = input.guestName.trim();
  if (trimmedName.length < 1 || trimmedName.length > 100) {
    throw new ApiError(
      400,
      "guestName must be between 1 and 100 characters (excluding surrounding spaces)."
    );
  }

  let hold = false;
  if (input.hold !== undefined) {
    if (typeof input.hold !== "boolean") {
      throw new ApiError(400, "hold must be a boolean.");
    }
    hold = input.hold;
  }

  let waitlist = false;
  if (input.waitlist !== undefined) {
    if (typeof input.waitlist !== "boolean") {
      throw new ApiError(400, "waitlist must be a boolean.");
    }
    waitlist = input.waitlist;
  }

  if (hold && waitlist) {
    throw new ApiError(
      400,
      "hold and waitlist cannot both be set to true."
    );
  }

  return withImmediateTransaction((db) => {
    const nowMs = Date.now();
    const todayUtc = getTodayUtc(nowMs);
    const { checkIn, checkOut, nights } = validateStayDates(
      input.checkIn,
      input.checkOut,
      todayUtc
    );

    settleExpiredHolds(db, nowMs);

    const conflict = hasConflict(db, checkIn, checkOut);
    let status: BookingStatus;
    let holdExpiresAt: string | null = null;
    let holdExpiresAtMs: number | null = null;

    if (conflict) {
      if (!waitlist) {
        throw new ApiError(
          409,
          "One or more selected nights are not available."
        );
      }
      status = "waiting";
    } else if (hold) {
      status = "held";
      holdExpiresAtMs = nowMs + getHoldDurationMs();
      holdExpiresAt = new Date(holdExpiresAtMs).toISOString();
    } else {
      status = "confirmed";
    }

    const id = crypto.randomUUID();
    const totalPrice = nights * SUITE_ROOM.pricePerNight;

    db.prepare(
      `INSERT INTO bookings (
        id, guest_name, check_in, check_out, total_price,
        status, hold_expires_at, hold_expires_at_ms, refund_amount, created_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(
      id,
      trimmedName,
      checkIn,
      checkOut,
      totalPrice,
      status,
      holdExpiresAt,
      holdExpiresAtMs,
      nowMs
    );

    const created = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow;
    return rowToBooking(created);
  });
}

export function confirmBooking(id: string): Booking {
  return withImmediateTransaction((db) => {
    const nowMs = Date.now();
    settleExpiredHolds(db, nowMs);

    const row = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow | undefined;

    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }

    if (row.status === "confirmed") {
      return rowToBooking(row);
    }

    if (row.status !== "held") {
      throw new ApiError(
        409,
        `Cannot confirm a booking with status '${row.status}'.`
      );
    }

    db.prepare(
      `UPDATE bookings
       SET status = 'confirmed', hold_expires_at = NULL, hold_expires_at_ms = NULL
       WHERE id = ?`
    ).run(id);

    const updated = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow;
    return rowToBooking(updated);
  });
}

export interface MoveBookingInput {
  checkIn?: unknown;
  checkOut?: unknown;
}

export function moveBooking(id: string, input: MoveBookingInput): Booking {
  return withImmediateTransaction((db) => {
    const nowMs = Date.now();
    const todayUtc = getTodayUtc(nowMs);
    const { checkIn, checkOut, nights } = validateStayDates(
      input.checkIn,
      input.checkOut,
      todayUtc
    );

    settleExpiredHolds(db, nowMs);

    const row = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow | undefined;

    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }

    if (row.status !== "confirmed") {
      throw new ApiError(
        409,
        `Only confirmed bookings can be moved (current status: '${row.status}').`
      );
    }

    if (hasConflict(db, checkIn, checkOut, id)) {
      throw new ApiError(
        409,
        "One or more of the requested new nights are already taken."
      );
    }

    const totalPrice = nights * SUITE_ROOM.pricePerNight;

    db.prepare(
      `UPDATE bookings
       SET check_in = ?, check_out = ?, total_price = ?
       WHERE id = ?`
    ).run(checkIn, checkOut, totalPrice, id);

    // Freed nights from the old stay may now satisfy waiting guests
    promoteWaitlist(db, todayUtc);

    const updated = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow;
    return rowToBooking(updated);
  });
}

export function cancelBooking(id: string): Booking {
  return withImmediateTransaction((db) => {
    const nowMs = Date.now();
    const todayUtc = getTodayUtc(nowMs);
    settleExpiredHolds(db, nowMs);

    const row = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow | undefined;

    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }

    if (row.status === "cancelled") {
      return rowToBooking(row);
    }

    if (row.status === "expired") {
      throw new ApiError(409, "Cannot cancel a hold that has already expired.");
    }

    let refundAmount = 0;
    if (row.status === "confirmed") {
      const daysUntilCheckIn = diffDaysUtc(todayUtc, row.check_in);
      if (daysUntilCheckIn >= 7) {
        refundAmount = row.total_price;
      } else if (daysUntilCheckIn >= 2) {
        refundAmount = Math.floor(row.total_price / 2);
      } else {
        refundAmount = 0;
      }
    }

    const freedNights = row.status === "confirmed" || row.status === "held";

    db.prepare(
      `UPDATE bookings
       SET status = 'cancelled',
           hold_expires_at = NULL,
           hold_expires_at_ms = NULL,
           refund_amount = ?
       WHERE id = ?`
    ).run(refundAmount, id);

    if (freedNights) {
      promoteWaitlist(db, todayUtc);
    }

    const updated = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow;
    return rowToBooking(updated);
  });
}
