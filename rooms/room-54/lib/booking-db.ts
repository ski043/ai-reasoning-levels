import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";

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

export interface RoomInfo {
  name: string;
  description: string;
  pricePerNight: number;
}

export const ROOM_INFO: RoomInfo = {
  name: "Suite 54 — The Midnight Observatory",
  description:
    "An Art Deco penthouse suite high above the New Year's Eve skyline, featuring panoramic city views, a stargazing balcony, fireplace, and a midnight celebration button.",
  pricePerNight: 35000,
};

export class ApiError extends Error {
  status: number;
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

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) {
    return false;
  }
  const [yStr, mStr, dStr] = value.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (m < 1 || m > 12 || d < 1 || d > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function getTodayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function dateToUtcMs(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function diffDays(fromDate: string, toDate: string): number {
  return Math.round((dateToUtcMs(toDate) - dateToUtcMs(fromDate)) / 86_400_000);
}

export function addDays(dateStr: string, days: number): string {
  const dt = new Date(dateToUtcMs(dateStr) + days * 86_400_000);
  return dt.toISOString().slice(0, 10);
}

function getHoldSeconds(): number {
  const raw = process.env.HOLD_SECONDS;
  if (!raw) return 600;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return 600;
  return parsed;
}

function getDataDir(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || "./data");
}

const globalForDb = globalThis as unknown as {
  __room54Db?: DatabaseSync;
  __room54DbPath?: string;
};

function getDb(): DatabaseSync {
  const dataDir = getDataDir();
  const dbPath = path.join(dataDir, "bookings.sqlite");

  if (globalForDb.__room54Db && globalForDb.__room54DbPath === dbPath) {
    return globalForDb.__room54Db;
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS bookings (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      guest_name TEXT NOT NULL,
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      total_price INTEGER NOT NULL,
      status TEXT NOT NULL,
      hold_expires_at TEXT,
      refund_amount INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_bookings_status_dates
      ON bookings (status, check_in, check_out);
    CREATE INDEX IF NOT EXISTS idx_bookings_status_expires
      ON bookings (status, hold_expires_at);
  `);

  globalForDb.__room54Db = db;
  globalForDb.__room54DbPath = dbPath;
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
      // ignore rollback error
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
  const row = excludeId
    ? (db
        .prepare(
          `SELECT 1 AS hit FROM bookings
           WHERE status IN ('held', 'confirmed')
             AND id != ?
             AND check_in < ?
             AND ? < check_out
           LIMIT 1`
        )
        .get(excludeId, checkOut, checkIn) as { hit: number } | undefined)
    : (db
        .prepare(
          `SELECT 1 AS hit FROM bookings
           WHERE status IN ('held', 'confirmed')
             AND check_in < ?
             AND ? < check_out
           LIMIT 1`
        )
        .get(checkOut, checkIn) as { hit: number } | undefined);
  return Boolean(row);
}

function promoteWaitlist(db: DatabaseSync, todayUtc: string): void {
  const waitingRows = db
    .prepare(
      `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
       FROM bookings
       WHERE status = 'waiting'
       ORDER BY seq ASC`
    )
    .all() as unknown as BookingRow[];

  const updateStmt = db.prepare(
    `UPDATE bookings
     SET status = 'confirmed', hold_expires_at = NULL
     WHERE id = ?`
  );

  for (const w of waitingRows) {
    if (w.check_in < todayUtc) {
      continue;
    }
    if (!hasOverlap(db, w.check_in, w.check_out)) {
      updateStmt.run(w.id);
    }
  }
}

/**
 * Expires all holds whose hold_expires_at <= nowIso in exact chronological order,
 * promoting the waitlist immediately after each individual hold expires.
 */
function processExpirationsInTx(db: DatabaseSync, now: Date): void {
  const nowIso = now.toISOString();
  const todayUtc = getTodayUtc(now);

  const expiredHolds = db
    .prepare(
      `SELECT seq, id, hold_expires_at
       FROM bookings
       WHERE status = 'held' AND hold_expires_at IS NOT NULL AND hold_expires_at <= ?
       ORDER BY hold_expires_at ASC, seq ASC`
    )
    .all(nowIso) as unknown as Array<{
    seq: number;
    id: string;
    hold_expires_at: string;
  }>;

  if (expiredHolds.length === 0) {
    return;
  }

  const expireStmt = db.prepare(
    `UPDATE bookings
     SET status = 'expired', hold_expires_at = NULL
     WHERE id = ?`
  );

  for (const hold of expiredHolds) {
    expireStmt.run(hold.id);
    promoteWaitlist(db, todayUtc);
  }
}

function ensureExpirationsProcessed(db: DatabaseSync, now: Date): void {
  const nowIso = now.toISOString();
  const pending = db
    .prepare(
      `SELECT 1 AS hit FROM bookings
       WHERE status = 'held' AND hold_expires_at IS NOT NULL AND hold_expires_at <= ?
       LIMIT 1`
    )
    .get(nowIso) as { hit: number } | undefined;

  if (pending) {
    runInImmediateTransaction(db, () => {
      processExpirationsInTx(db, now);
    });
  }
}

function validateStayDates(
  checkIn: unknown,
  checkOut: unknown,
  todayUtc: string
): { checkIn: string; checkOut: string; nights: number } {
  if (!isValidDateString(checkIn) || !isValidDateString(checkOut)) {
    throw new ApiError(
      400,
      "checkIn and checkOut must be valid YYYY-MM-DD calendar dates."
    );
  }
  if (checkIn < todayUtc) {
    throw new ApiError(400, "checkIn must be today (UTC) or later.");
  }
  const nights = diffDays(checkIn, checkOut);
  if (nights < 1 || nights > 30) {
    throw new ApiError(400, "Stay must be between 1 and 30 nights.");
  }
  return { checkIn, checkOut, nights };
}

export function getRoom(): RoomInfo {
  return { ...ROOM_INFO };
}

export function getAvailability(
  from: unknown,
  to: unknown
): { nights: Array<{ date: string; available: boolean }> } {
  if (!isValidDateString(from) || !isValidDateString(to)) {
    throw new ApiError(
      400,
      "Query parameters 'from' and 'to' must be valid YYYY-MM-DD calendar dates."
    );
  }
  const totalDays = diffDays(from, to);
  if (totalDays < 0) {
    throw new ApiError(400, "'to' date must be on or after 'from' date.");
  }
  if (totalDays > 366) {
    throw new ApiError(400, "Date range cannot exceed 366 nights.");
  }

  const db = getDb();
  const now = new Date();
  ensureExpirationsProcessed(db, now);

  const activeBookings = db
    .prepare(
      `SELECT check_in, check_out
       FROM bookings
       WHERE status IN ('held', 'confirmed')
         AND check_in < ?
         AND ? < check_out`
    )
    .all(to, from) as unknown as Array<{ check_in: string; check_out: string }>;

  const nights: Array<{ date: string; available: boolean }> = [];
  for (let i = 0; i < totalDays; i++) {
    const date = addDays(from, i);
    let available = true;
    for (const b of activeBookings) {
      if (b.check_in <= date && date < b.check_out) {
        available = false;
        break;
      }
    }
    nights.push({ date, available });
  }

  return { nights };
}

export function listBookings(): Booking[] {
  const db = getDb();
  const now = new Date();
  ensureExpirationsProcessed(db, now);

  const rows = db
    .prepare(
      `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
       FROM bookings
       ORDER BY seq ASC`
    )
    .all() as unknown as BookingRow[];

  return rows.map(rowToBooking);
}

export function getBookingById(id: string): Booking {
  const db = getDb();
  const now = new Date();
  ensureExpirationsProcessed(db, now);

  const row = db
    .prepare(
      `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
       FROM bookings
       WHERE id = ?`
    )
    .get(id) as unknown as BookingRow | undefined;

  if (!row) {
    throw new ApiError(404, "Booking not found.");
  }
  return rowToBooking(row);
}

export function createBooking(input: unknown): Booking {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "Request body must be a JSON object.");
  }
  const body = input as Record<string, unknown>;

  if (typeof body.guestName !== "string") {
    throw new ApiError(400, "guestName must be a string.");
  }
  const trimmedName = body.guestName.trim();
  if (trimmedName.length < 1 || trimmedName.length > 100) {
    throw new ApiError(
      400,
      "guestName must be between 1 and 100 characters (excluding leading/trailing spaces)."
    );
  }

  if (body.hold !== undefined && typeof body.hold !== "boolean") {
    throw new ApiError(400, "hold must be a boolean.");
  }
  if (body.waitlist !== undefined && typeof body.waitlist !== "boolean") {
    throw new ApiError(400, "waitlist must be a boolean.");
  }
  const hold = body.hold === true;
  const waitlist = body.waitlist === true;

  if (hold && waitlist) {
    throw new ApiError(400, "Cannot set both hold and waitlist to true.");
  }

  const now = new Date();
  const todayUtc = getTodayUtc(now);
  const { checkIn, checkOut, nights } = validateStayDates(
    body.checkIn,
    body.checkOut,
    todayUtc
  );

  const totalPrice = nights * ROOM_INFO.pricePerNight;
  const db = getDb();

  return runInImmediateTransaction(db, () => {
    processExpirationsInTx(db, now);

    const occupied = hasOverlap(db, checkIn, checkOut);

    if (occupied && !waitlist) {
      throw new ApiError(
        409,
        "One or more of the requested nights are not available."
      );
    }

    let status: BookingStatus;
    let holdExpiresAt: string | null = null;

    if (occupied && waitlist) {
      status = "waiting";
    } else if (hold) {
      status = "held";
      holdExpiresAt = new Date(
        now.getTime() + getHoldSeconds() * 1000
      ).toISOString();
    } else {
      status = "confirmed";
    }

    const id = `bk_${crypto.randomBytes(8).toString("hex")}`;
    db.prepare(
      `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(
      id,
      trimmedName,
      checkIn,
      checkOut,
      totalPrice,
      status,
      holdExpiresAt,
      now.toISOString()
    );

    const created = db
      .prepare(
        `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
         FROM bookings WHERE id = ?`
      )
      .get(id) as unknown as BookingRow;

    return rowToBooking(created);
  });
}

export function confirmBooking(id: string): Booking {
  const db = getDb();
  const now = new Date();

  return runInImmediateTransaction(db, () => {
    processExpirationsInTx(db, now);

    const row = db
      .prepare(
        `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
         FROM bookings WHERE id = ?`
      )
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
      `UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE id = ?`
    ).run(id);

    const updated = db
      .prepare(
        `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
         FROM bookings WHERE id = ?`
      )
      .get(id) as unknown as BookingRow;

    return rowToBooking(updated);
  });
}

export function moveBooking(id: string, input: unknown): Booking {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "Request body must be a JSON object.");
  }
  const body = input as Record<string, unknown>;
  const now = new Date();
  const todayUtc = getTodayUtc(now);
  const { checkIn, checkOut, nights } = validateStayDates(
    body.checkIn,
    body.checkOut,
    todayUtc
  );

  const db = getDb();

  return runInImmediateTransaction(db, () => {
    processExpirationsInTx(db, now);

    const row = db
      .prepare(
        `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
         FROM bookings WHERE id = ?`
      )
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

    if (hasOverlap(db, checkIn, checkOut, id)) {
      throw new ApiError(
        409,
        "One or more of the requested new nights are already taken."
      );
    }

    const newTotalPrice = nights * ROOM_INFO.pricePerNight;
    db.prepare(
      `UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE id = ?`
    ).run(checkIn, checkOut, newTotalPrice, id);

    // Promote waiting list for any old nights that became free
    promoteWaitlist(db, todayUtc);

    const updated = db
      .prepare(
        `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
         FROM bookings WHERE id = ?`
      )
      .get(id) as unknown as BookingRow;

    return rowToBooking(updated);
  });
}

export function cancelBooking(id: string): Booking {
  const db = getDb();
  const now = new Date();
  const todayUtc = getTodayUtc(now);

  return runInImmediateTransaction(db, () => {
    processExpirationsInTx(db, now);

    const row = db
      .prepare(
        `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
         FROM bookings WHERE id = ?`
      )
      .get(id) as unknown as BookingRow | undefined;

    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }

    if (row.status === "cancelled") {
      return rowToBooking(row);
    }

    if (row.status === "expired") {
      throw new ApiError(409, "Cannot cancel an expired hold.");
    }

    let refundAmount = 0;
    const freedNights = row.status === "confirmed" || row.status === "held";

    if (row.status === "confirmed") {
      const daysUntil = diffDays(todayUtc, row.check_in);
      if (daysUntil >= 7) {
        refundAmount = row.total_price;
      } else if (daysUntil >= 2) {
        refundAmount = Math.floor(row.total_price / 2);
      } else {
        refundAmount = 0;
      }
    }

    db.prepare(
      `UPDATE bookings
       SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ?
       WHERE id = ?`
    ).run(refundAmount, id);

    if (freedNights) {
      promoteWaitlist(db, todayUtc);
    }

    const updated = db
      .prepare(
        `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
         FROM bookings WHERE id = ?`
      )
      .get(id) as unknown as BookingRow;

    return rowToBooking(updated);
  });
}
