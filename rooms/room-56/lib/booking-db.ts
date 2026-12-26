import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { ApiError } from "./api-helpers";
import {
  diffDays,
  enumerateNights,
  getTodayUtc,
  isValidDateString,
  utcMsToDateString,
} from "./dates";
import {
  DEFAULT_HOLD_SECONDS,
  MAX_AVAILABILITY_DAYS,
  MAX_STAY_NIGHTS,
  ROOM_INFO,
} from "./room-config";

export type BookingStatus =
  | "held"
  | "confirmed"
  | "waiting"
  | "cancelled"
  | "expired";

export interface BookingRecord {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: BookingStatus;
  holdExpiresAt: string | null;
  refundAmount: number;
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
}

interface GlobalDbState {
  dbMap?: Map<string, DatabaseSync>;
}

const globalState = globalThis as unknown as GlobalDbState;
if (!globalState.dbMap) {
  globalState.dbMap = new Map<string, DatabaseSync>();
}

function getDataDir(): string {
  const configured = process.env.DATA_DIR;
  return path.resolve(configured && configured.trim() !== "" ? configured : "./data");
}

function getHoldSeconds(): number {
  const raw = process.env.HOLD_SECONDS;
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_HOLD_SECONDS;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_HOLD_SECONDS;
  }
  return parsed;
}

function getDatabase(): DatabaseSync {
  const dataDir = getDataDir();
  const existing = globalState.dbMap!.get(dataDir);
  if (existing) {
    return existing;
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "bookings.sqlite");
  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 10000;

    CREATE TABLE IF NOT EXISTS bookings (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      guest_name TEXT NOT NULL,
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      total_price INTEGER NOT NULL,
      status TEXT NOT NULL,
      hold_expires_at TEXT,
      hold_expires_at_ms INTEGER,
      refund_amount INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_status_dates
      ON bookings (status, check_in, check_out);

    CREATE INDEX IF NOT EXISTS idx_bookings_held_expiry
      ON bookings (status, hold_expires_at_ms);
  `);

  globalState.dbMap!.set(dataDir, db);
  return db;
}

function rowToBooking(row: BookingRow): BookingRecord {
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

function runInWriteTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Ignore rollback errors if transaction is already closed.
    }
    throw err;
  }
}

/**
 * Promote waiting bookings in strict creation order (oldest to newest).
 * Any waiting booking whose checkIn is before `todayUtc` is never confirmed.
 */
function promoteWaitlist(db: DatabaseSync, todayUtc: string): void {
  const waitingRows = db
    .prepare(
      `SELECT id, check_in, check_out
       FROM bookings
       WHERE status = 'waiting'
       ORDER BY seq ASC`
    )
    .all() as unknown as Array<{ id: string; check_in: string; check_out: string }>;

  if (waitingRows.length === 0) {
    return;
  }

  const conflictStmt = db.prepare(
    `SELECT 1
     FROM bookings
     WHERE status IN ('held', 'confirmed')
       AND check_in < ?
       AND check_out > ?
     LIMIT 1`
  );

  const confirmStmt = db.prepare(
    `UPDATE bookings
     SET status = 'confirmed',
         hold_expires_at = NULL,
         hold_expires_at_ms = NULL
     WHERE id = ?`
  );

  for (const row of waitingRows) {
    if (row.check_in < todayUtc) {
      continue;
    }
    const conflict = conflictStmt.get(row.check_out, row.check_in);
    if (!conflict) {
      confirmStmt.run(row.id);
    }
  }
}

/**
 * Expire all due holds in exact chronological order of their holdExpiresAt.
 * After each distinct expiration timestamp, immediately run waitlist promotion
 * using the UTC date at that exact expiration timestamp so the outcome is
 * identical to handling each hold expiration at its exact holdExpiresAt.
 */
function expireDueHoldsInTx(db: DatabaseSync, nowMs: number): void {
  const nextExpiryStmt = db.prepare(
    `SELECT MIN(hold_expires_at_ms) AS next_ms
     FROM bookings
     WHERE status = 'held'
       AND hold_expires_at_ms IS NOT NULL
       AND hold_expires_at_ms <= ?`
  );

  const expireAtStmt = db.prepare(
    `UPDATE bookings
     SET status = 'expired',
         hold_expires_at = NULL,
         hold_expires_at_ms = NULL
     WHERE status = 'held'
       AND hold_expires_at_ms = ?`
  );

  while (true) {
    const row = nextExpiryStmt.get(nowMs) as unknown as
      | { next_ms: number | null }
      | undefined;
    const nextMs = row?.next_ms;
    if (nextMs === null || nextMs === undefined) {
      break;
    }
    expireAtStmt.run(nextMs);
    promoteWaitlist(db, utcMsToDateString(nextMs));
  }
}

function ensureExpirationsProcessed(db: DatabaseSync, nowMs: number): void {
  const hasDue = db
    .prepare(
      `SELECT 1
       FROM bookings
       WHERE status = 'held'
         AND hold_expires_at_ms IS NOT NULL
         AND hold_expires_at_ms <= ?
       LIMIT 1`
    )
    .get(nowMs);

  if (hasDue) {
    runInWriteTransaction(db, () => {
      expireDueHoldsInTx(db, nowMs);
    });
  }
}

function validateStayDates(
  checkIn: unknown,
  checkOut: unknown,
  todayUtc: string
): { checkIn: string; checkOut: string; nights: number } {
  if (!isValidDateString(checkIn)) {
    throw new ApiError(400, "checkIn must be a valid calendar date in YYYY-MM-DD format.");
  }
  if (!isValidDateString(checkOut)) {
    throw new ApiError(400, "checkOut must be a valid calendar date in YYYY-MM-DD format.");
  }
  if (checkIn < todayUtc) {
    throw new ApiError(400, `checkIn must be today (${todayUtc}) or later.`);
  }
  const nights = diffDays(checkIn, checkOut);
  if (nights < 1) {
    throw new ApiError(400, "checkOut must be at least 1 night after checkIn.");
  }
  if (nights > MAX_STAY_NIGHTS) {
    throw new ApiError(400, `Stay length cannot exceed ${MAX_STAY_NIGHTS} nights.`);
  }
  return { checkIn, checkOut, nights };
}

function hasOverlap(
  db: DatabaseSync,
  checkIn: string,
  checkOut: string,
  excludeBookingId?: string
): boolean {
  if (excludeBookingId) {
    const row = db
      .prepare(
        `SELECT 1
         FROM bookings
         WHERE status IN ('held', 'confirmed')
           AND id != ?
           AND check_in < ?
           AND check_out > ?
         LIMIT 1`
      )
      .get(excludeBookingId, checkOut, checkIn);
    return row !== undefined;
  }

  const row = db
    .prepare(
      `SELECT 1
       FROM bookings
       WHERE status IN ('held', 'confirmed')
         AND check_in < ?
         AND check_out > ?
       LIMIT 1`
    )
    .get(checkOut, checkIn);
  return row !== undefined;
}

export function ensureDatabaseReady(): void {
  getDatabase();
}

export function getAvailability(
  from: unknown,
  to: unknown
): { nights: Array<{ date: string; available: boolean }> } {
  if (!isValidDateString(from)) {
    throw new ApiError(400, "Query parameter 'from' must be a valid YYYY-MM-DD date.");
  }
  if (!isValidDateString(to)) {
    throw new ApiError(400, "Query parameter 'to' must be a valid YYYY-MM-DD date.");
  }
  const totalDays = diffDays(from, to);
  if (totalDays < 0) {
    throw new ApiError(400, "Query parameter 'to' must not be earlier than 'from'.");
  }
  if (totalDays > MAX_AVAILABILITY_DAYS) {
    throw new ApiError(
      400,
      `Date range cannot exceed ${MAX_AVAILABILITY_DAYS} days.`
    );
  }

  const db = getDatabase();
  const nowMs = Date.now();
  ensureExpirationsProcessed(db, nowMs);

  const dates = enumerateNights(from, to);
  if (dates.length === 0) {
    return { nights: [] };
  }

  const blocking = db
    .prepare(
      `SELECT check_in, check_out
       FROM bookings
       WHERE status IN ('held', 'confirmed')
         AND check_in < ?
         AND check_out > ?`
    )
    .all(to, from) as unknown as Array<{ check_in: string; check_out: string }>;

  const nights = dates.map((date) => {
    const taken = blocking.some((b) => b.check_in <= date && date < b.check_out);
    return { date, available: !taken };
  });

  return { nights };
}

export function listBookings(): BookingRecord[] {
  const db = getDatabase();
  const nowMs = Date.now();
  ensureExpirationsProcessed(db, nowMs);

  const rows = db
    .prepare(`SELECT * FROM bookings ORDER BY seq ASC`)
    .all() as unknown as BookingRow[];
  return rows.map(rowToBooking);
}

export function getBookingById(id: string): BookingRecord {
  const db = getDatabase();
  const nowMs = Date.now();
  ensureExpirationsProcessed(db, nowMs);

  const row = db
    .prepare(`SELECT * FROM bookings WHERE id = ?`)
    .get(id) as unknown as BookingRow | undefined;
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

export function createBooking(input: CreateBookingInput): BookingRecord {
  if (typeof input.guestName !== "string") {
    throw new ApiError(400, "guestName must be a string.");
  }
  const trimmedName = input.guestName.trim();
  if (trimmedName.length < 1 || trimmedName.length > 100) {
    throw new ApiError(
      400,
      "guestName must be between 1 and 100 characters (excluding leading and trailing spaces)."
    );
  }

  const hold = input.hold === undefined ? false : input.hold;
  const waitlist = input.waitlist === undefined ? false : input.waitlist;

  if (typeof hold !== "boolean") {
    throw new ApiError(400, "hold must be a boolean.");
  }
  if (typeof waitlist !== "boolean") {
    throw new ApiError(400, "waitlist must be a boolean.");
  }
  if (hold && waitlist) {
    throw new ApiError(400, "hold and waitlist cannot both be true.");
  }

  const db = getDatabase();
  const nowMs = Date.now();
  const todayUtc = getTodayUtc(nowMs);
  const { checkIn, checkOut, nights } = validateStayDates(
    input.checkIn,
    input.checkOut,
    todayUtc
  );

  const totalPrice = nights * ROOM_INFO.pricePerNight;
  const holdSeconds = getHoldSeconds();

  return runInWriteTransaction(db, () => {
    expireDueHoldsInTx(db, nowMs);

    const occupied = hasOverlap(db, checkIn, checkOut);
    let status: BookingStatus;
    let holdExpiresAt: string | null = null;
    let holdExpiresAtMs: number | null = null;

    if (hold) {
      if (occupied) {
        throw new ApiError(
          409,
          "One or more of the selected nights are not available."
        );
      }
      status = "held";
      holdExpiresAtMs = Math.round(nowMs + holdSeconds * 1000);
      holdExpiresAt = new Date(holdExpiresAtMs).toISOString();
    } else if (waitlist) {
      status = occupied ? "waiting" : "confirmed";
    } else {
      if (occupied) {
        throw new ApiError(
          409,
          "One or more of the selected nights are not available."
        );
      }
      status = "confirmed";
    }

    const id = `r56_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

    db.prepare(
      `INSERT INTO bookings (
         id, guest_name, check_in, check_out, total_price,
         status, hold_expires_at, hold_expires_at_ms, refund_amount
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
    ).run(
      id,
      trimmedName,
      checkIn,
      checkOut,
      totalPrice,
      status,
      holdExpiresAt,
      holdExpiresAtMs
    );

    const inserted = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow;
    return rowToBooking(inserted);
  });
}

export function confirmBooking(id: string): BookingRecord {
  const db = getDatabase();
  const nowMs = Date.now();

  return runInWriteTransaction(db, () => {
    expireDueHoldsInTx(db, nowMs);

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
       SET status = 'confirmed',
           hold_expires_at = NULL,
           hold_expires_at_ms = NULL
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

export function moveBooking(id: string, input: MoveBookingInput): BookingRecord {
  const db = getDatabase();
  const nowMs = Date.now();
  const todayUtc = getTodayUtc(nowMs);

  const { checkIn, checkOut, nights } = validateStayDates(
    input.checkIn,
    input.checkOut,
    todayUtc
  );

  const newTotalPrice = nights * ROOM_INFO.pricePerNight;

  return runInWriteTransaction(db, () => {
    expireDueHoldsInTx(db, nowMs);

    const row = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow | undefined;
    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }

    if (row.status !== "confirmed") {
      throw new ApiError(
        409,
        `Only confirmed bookings can be moved; this booking is '${row.status}'.`
      );
    }

    if (hasOverlap(db, checkIn, checkOut, id)) {
      throw new ApiError(
        409,
        "One or more of the requested nights are already taken by another booking."
      );
    }

    db.prepare(
      `UPDATE bookings
       SET check_in = ?,
           check_out = ?,
           total_price = ?
       WHERE id = ?`
    ).run(checkIn, checkOut, newTotalPrice, id);

    // Moving dates can free up previously held nights for the waiting list.
    promoteWaitlist(db, todayUtc);

    const updated = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow;
    return rowToBooking(updated);
  });
}

export function cancelBooking(id: string): BookingRecord {
  const db = getDatabase();
  const nowMs = Date.now();
  const todayUtc = getTodayUtc(nowMs);

  return runInWriteTransaction(db, () => {
    expireDueHoldsInTx(db, nowMs);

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
      throw new ApiError(409, "Expired holds cannot be cancelled.");
    }

    let refundAmount = 0;
    if (row.status === "confirmed") {
      const daysUntilCheckIn = diffDays(todayUtc, row.check_in);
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
