import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  diffDays,
  enumerateNights,
  getTodayUtc,
  parseCalendarDate,
  validateStayDates,
} from "./dates";
import { ROOM_INFO } from "./room";

export type BookingStatus =
  | "held"
  | "confirmed"
  | "waiting"
  | "cancelled"
  | "expired";

export interface Booking {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: BookingStatus;
  holdExpiresAt: string | null;
  refundAmount: number;
}

export class ApiError extends Error {
  readonly status: number;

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
  refund_amount: number;
}

function rowToBooking(row: Record<string, unknown>): Booking {
  const r = row as unknown as BookingRow;
  return {
    id: r.id,
    guestName: r.guest_name,
    checkIn: r.check_in,
    checkOut: r.check_out,
    totalPrice: Number(r.total_price),
    status: r.status,
    holdExpiresAt: r.status === "held" ? r.hold_expires_at : null,
    refundAmount: Number(r.refund_amount),
  };
}

let cachedDb: DatabaseSync | null = null;
let cachedDbPath: string | null = null;

function getDbPath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || "./data";
  const resolvedDir = path.resolve(/*turbopackIgnore: true*/ dataDir);
  fs.mkdirSync(resolvedDir, { recursive: true });
  return path.join(resolvedDir, "bookings.sqlite");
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
  const dbPath = getDbPath();
  if (cachedDb && cachedDbPath === dbPath) {
    return cachedDb;
  }
  if (cachedDb) {
    try {
      cachedDb.close();
    } catch {
      // ignore close errors when switching paths
    }
  }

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
      status TEXT NOT NULL CHECK (status IN ('held', 'confirmed', 'waiting', 'cancelled', 'expired')),
      hold_expires_at TEXT,
      refund_amount INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_status_dates
      ON bookings (status, check_in, check_out);

    CREATE INDEX IF NOT EXISTS idx_bookings_held_expires
      ON bookings (status, hold_expires_at, seq);
  `);

  cachedDb = db;
  cachedDbPath = dbPath;
  return db;
}

function runInImmediateTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore rollback failure if already rolled back
    }
    throw err;
  }
}

function hasOverlap(
  db: DatabaseSync,
  checkIn: string,
  checkOut: string,
  excludeId?: string
): boolean {
  if (excludeId) {
    const row = db
      .prepare(
        `SELECT 1 FROM bookings
         WHERE status IN ('held', 'confirmed')
           AND id != ?
           AND check_in < ?
           AND check_out > ?
         LIMIT 1`
      )
      .get(excludeId, checkOut, checkIn);
    return row !== undefined;
  }

  const row = db
    .prepare(
      `SELECT 1 FROM bookings
       WHERE status IN ('held', 'confirmed')
         AND check_in < ?
         AND check_out > ?
       LIMIT 1`
    )
    .get(checkOut, checkIn);
  return row !== undefined;
}

function promoteWaitlist(db: DatabaseSync, referenceTodayUtc: string): void {
  const waitingRows = db
    .prepare(
      `SELECT id, check_in, check_out FROM bookings
       WHERE status = 'waiting'
       ORDER BY seq ASC`
    )
    .all();

  const confirmStmt = db.prepare(
    `UPDATE bookings
     SET status = 'confirmed', hold_expires_at = NULL
     WHERE id = ? AND status = 'waiting'`
  );

  for (const row of waitingRows) {
    const id = row.id as string;
    const checkIn = row.check_in as string;
    const checkOut = row.check_out as string;

    if (checkIn < referenceTodayUtc) {
      continue;
    }

    if (!hasOverlap(db, checkIn, checkOut)) {
      confirmStmt.run(id);
    }
  }
}

/**
 * Expires all holds whose hold_expires_at <= nowIso, one by one in exact
 * chronological order of hold_expires_at (tie-broken by seq), running waitlist
 * promotion immediately after each hold expires.
 */
function processExpirationsInTx(db: DatabaseSync, nowIso: string): void {
  const expiredRows = db
    .prepare(
      `SELECT id, hold_expires_at FROM bookings
       WHERE status = 'held'
         AND hold_expires_at IS NOT NULL
         AND hold_expires_at <= ?
       ORDER BY hold_expires_at ASC, seq ASC`
    )
    .all(nowIso);

  if (expiredRows.length === 0) return;

  const expireStmt = db.prepare(
    `UPDATE bookings
     SET status = 'expired', hold_expires_at = NULL
     WHERE id = ? AND status = 'held'`
  );

  for (const row of expiredRows) {
    const id = row.id as string;
    const expiresAt = row.hold_expires_at as string;
    const res = expireStmt.run(id);
    if (Number(res.changes) > 0) {
      const todayAtExpiry = expiresAt.slice(0, 10);
      promoteWaitlist(db, todayAtExpiry);
    }
  }
}

function ensureExpirationsProcessed(db: DatabaseSync, nowIso: string): void {
  const pending = db
    .prepare(
      `SELECT 1 FROM bookings
       WHERE status = 'held'
         AND hold_expires_at IS NOT NULL
         AND hold_expires_at <= ?
       LIMIT 1`
    )
    .get(nowIso);

  if (pending !== undefined) {
    runInImmediateTransaction(db, () => {
      processExpirationsInTx(db, nowIso);
    });
  }
}

export function getAvailability(
  from: string | null,
  to: string | null
): { nights: { date: string; available: boolean }[] } {
  const fromMs = parseCalendarDate(from);
  if (fromMs === null) {
    throw new ApiError(400, "Query parameter 'from' must be a valid YYYY-MM-DD date.");
  }
  const toMs = parseCalendarDate(to);
  if (toMs === null) {
    throw new ApiError(400, "Query parameter 'to' must be a valid YYYY-MM-DD date.");
  }
  if (toMs < fromMs) {
    throw new ApiError(400, "Query parameter 'to' must be on or after 'from'.");
  }
  const daySpan = Math.round((toMs - fromMs) / 86_400_000);
  if (daySpan > 3660) {
    throw new ApiError(400, "Date range cannot exceed 3660 days.");
  }

  const db = getDb();
  const nowIso = new Date().toISOString();
  ensureExpirationsProcessed(db, nowIso);

  const fromStr = from as string;
  const toStr = to as string;
  const dates = enumerateNights(fromStr, toStr);
  if (dates.length === 0) {
    return { nights: [] };
  }

  const occupyingRows = db
    .prepare(
      `SELECT check_in, check_out FROM bookings
       WHERE status IN ('held', 'confirmed')
         AND check_in < ?
         AND check_out > ?`
    )
    .all(toStr, fromStr);

  const occupiedRanges = occupyingRows.map((r) => ({
    checkIn: r.check_in as string,
    checkOut: r.check_out as string,
  }));

  const nights = dates.map((date) => {
    const taken = occupiedRanges.some(
      (range) => date >= range.checkIn && date < range.checkOut
    );
    return { date, available: !taken };
  });

  return { nights };
}

export function listBookings(): { bookings: Booking[] } {
  const db = getDb();
  const nowIso = new Date().toISOString();
  ensureExpirationsProcessed(db, nowIso);

  const rows = db
    .prepare(
      `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
       FROM bookings
       ORDER BY seq ASC`
    )
    .all();

  return { bookings: rows.map(rowToBooking) };
}

export function getBookingById(id: string): Booking {
  const db = getDb();
  const nowIso = new Date().toISOString();
  ensureExpirationsProcessed(db, nowIso);

  const row = db
    .prepare(
      `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
       FROM bookings
       WHERE id = ?`
    )
    .get(id);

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
    throw new ApiError(400, "guestName must be a string.");
  }
  const trimmedName = input.guestName.trim();
  if (trimmedName.length < 1 || trimmedName.length > 100) {
    throw new ApiError(
      400,
      "guestName must be between 1 and 100 characters (excluding leading/trailing spaces)."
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
    throw new ApiError(400, "hold and waitlist cannot both be true.");
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const todayUtc = getTodayUtc(now);

  const dateValidation = validateStayDates(input.checkIn, input.checkOut, todayUtc);
  if ("error" in dateValidation) {
    throw new ApiError(400, dateValidation.error);
  }

  const { checkIn, checkOut, nights } = dateValidation;
  const totalPrice = nights * ROOM_INFO.pricePerNight;

  const db = getDb();

  return runInImmediateTransaction(db, () => {
    processExpirationsInTx(db, nowIso);

    const conflict = hasOverlap(db, checkIn, checkOut);
    let status: BookingStatus;
    let holdExpiresAt: string | null = null;

    if (conflict) {
      if (!waitlist) {
        throw new ApiError(
          409,
          "One or more of the requested nights are not available."
        );
      }
      status = "waiting";
    } else if (hold) {
      status = "held";
      holdExpiresAt = new Date(now.getTime() + getHoldDurationMs()).toISOString();
    } else {
      status = "confirmed";
    }

    const id = `bk_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

    db.prepare(
      `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
    ).run(id, trimmedName, checkIn, checkOut, totalPrice, status, holdExpiresAt);

    return {
      id,
      guestName: trimmedName,
      checkIn,
      checkOut,
      totalPrice,
      status,
      holdExpiresAt,
      refundAmount: 0,
    };
  });
}

export function confirmBooking(id: string): Booking {
  const db = getDb();
  const nowIso = new Date().toISOString();

  return runInImmediateTransaction(db, () => {
    processExpirationsInTx(db, nowIso);

    const row = db
      .prepare(
        `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
         FROM bookings
         WHERE id = ?`
      )
      .get(id);

    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }

    const booking = rowToBooking(row);

    if (booking.status === "confirmed") {
      return booking;
    }

    if (booking.status !== "held") {
      throw new ApiError(
        409,
        `Cannot confirm a booking with status '${booking.status}'.`
      );
    }

    db.prepare(
      `UPDATE bookings
       SET status = 'confirmed', hold_expires_at = NULL
       WHERE id = ?`
    ).run(id);

    return {
      ...booking,
      status: "confirmed",
      holdExpiresAt: null,
    };
  });
}

export interface MoveBookingInput {
  checkIn?: unknown;
  checkOut?: unknown;
}

export function moveBooking(id: string, input: MoveBookingInput): Booking {
  const db = getDb();
  const now = new Date();
  const nowIso = now.toISOString();
  const todayUtc = getTodayUtc(now);

  const dateValidation = validateStayDates(input.checkIn, input.checkOut, todayUtc);
  if ("error" in dateValidation) {
    throw new ApiError(400, dateValidation.error);
  }

  const { checkIn, checkOut, nights } = dateValidation;
  const newTotalPrice = nights * ROOM_INFO.pricePerNight;

  return runInImmediateTransaction(db, () => {
    processExpirationsInTx(db, nowIso);

    const row = db
      .prepare(
        `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
         FROM bookings
         WHERE id = ?`
      )
      .get(id);

    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }

    const booking = rowToBooking(row);

    if (booking.status !== "confirmed") {
      throw new ApiError(
        409,
        `Only confirmed bookings can be moved (current status: '${booking.status}').`
      );
    }

    if (hasOverlap(db, checkIn, checkOut, id)) {
      throw new ApiError(
        409,
        "One or more of the requested new nights are taken by another booking."
      );
    }

    db.prepare(
      `UPDATE bookings
       SET check_in = ?, check_out = ?, total_price = ?
       WHERE id = ?`
    ).run(checkIn, checkOut, newTotalPrice, id);

    // Some previously occupied nights may now be free — promote waitlist immediately
    promoteWaitlist(db, todayUtc);

    return {
      ...booking,
      checkIn,
      checkOut,
      totalPrice: newTotalPrice,
    };
  });
}

export function cancelBooking(id: string): Booking {
  const db = getDb();
  const now = new Date();
  const nowIso = now.toISOString();
  const todayUtc = getTodayUtc(now);

  return runInImmediateTransaction(db, () => {
    processExpirationsInTx(db, nowIso);

    const row = db
      .prepare(
        `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
         FROM bookings
         WHERE id = ?`
      )
      .get(id);

    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }

    const booking = rowToBooking(row);

    if (booking.status === "cancelled") {
      return booking;
    }

    if (booking.status === "expired") {
      throw new ApiError(409, "Cannot cancel a booking that has already expired.");
    }

    let refundAmount = 0;
    if (booking.status === "confirmed") {
      const daysUntilCheckIn = diffDays(todayUtc, booking.checkIn);
      if (daysUntilCheckIn >= 7) {
        refundAmount = booking.totalPrice;
      } else if (daysUntilCheckIn >= 2) {
        refundAmount = Math.floor(booking.totalPrice / 2);
      } else {
        refundAmount = 0;
      }
    }

    const freedNights = booking.status === "confirmed" || booking.status === "held";

    db.prepare(
      `UPDATE bookings
       SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ?
       WHERE id = ?`
    ).run(refundAmount, id);

    if (freedNights) {
      promoteWaitlist(db, todayUtc);
    }

    return {
      ...booking,
      status: "cancelled",
      holdExpiresAt: null,
      refundAmount,
    };
  });
}
