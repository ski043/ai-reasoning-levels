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

export class ApiError extends Error {
  status: 400 | 404 | 409;
  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

export const ROOM_INFO: RoomInfo = {
  name: "Suite 42: The Abyssal Observatory",
  description:
    "A brass-and-walnut bathysphere suite resting at 3,800 meters on the ocean floor, featuring a panoramic trench viewport, bioluminescent night mode, and an abyssal sonar beacon.",
  pricePerNight: 42000,
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;

export function getTodayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getHoldSeconds(): number {
  const raw = process.env.HOLD_SECONDS;
  if (raw === undefined || raw === "") return 600;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return 600;
  return parsed;
}

export function parseDateUtc(dateStr: unknown): number | null {
  if (typeof dateStr !== "string" || !DATE_RE.test(dateStr)) return null;
  const [yStr, mStr, dStr] = dateStr.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const ms = Date.UTC(y, m - 1, d);
  const dt = new Date(ms);
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return ms;
}

export function formatDateUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function nightsBetween(startDate: string, endDate: string): number {
  const s = parseDateUtc(startDate);
  const e = parseDateUtc(endDate);
  if (s === null || e === null) {
    throw new ApiError(400, "Dates must be valid YYYY-MM-DD calendar dates.");
  }
  return Math.round((e - s) / MS_PER_DAY);
}

export function validateStayDates(
  checkIn: unknown,
  checkOut: unknown,
  todayUtc: string
): { checkIn: string; checkOut: string; nights: number } {
  const inMs = parseDateUtc(checkIn);
  const outMs = parseDateUtc(checkOut);
  if (inMs === null || outMs === null) {
    throw new ApiError(
      400,
      "checkIn and checkOut must be valid YYYY-MM-DD calendar dates."
    );
  }
  const todayMs = parseDateUtc(todayUtc)!;
  if (inMs < todayMs) {
    throw new ApiError(400, "checkIn must be today or a future date (UTC).");
  }
  const nights = Math.round((outMs - inMs) / MS_PER_DAY);
  if (nights < 1) {
    throw new ApiError(400, "checkOut must be at least 1 night after checkIn.");
  }
  if (nights > 30) {
    throw new ApiError(400, "A stay cannot exceed 30 nights.");
  }
  return { checkIn: checkIn as string, checkOut: checkOut as string, nights };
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

let cachedDb: DatabaseSync | null = null;
let cachedDataDir: string | null = null;

function getDb(): DatabaseSync {
  const dataDir = path.resolve(
    /*turbopackIgnore: true*/ process.env.DATA_DIR || "./data"
  );
  if (cachedDb && cachedDataDir === dataDir) {
    return cachedDb;
  }
  if (cachedDb) {
    try {
      cachedDb.close();
    } catch {
      // ignore close errors
    }
    cachedDb = null;
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "bookings.sqlite");
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS bookings (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      guest_name TEXT NOT NULL,
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      total_price INTEGER NOT NULL,
      status TEXT NOT NULL,
      hold_expires_at TEXT,
      refund_amount INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
    CREATE INDEX IF NOT EXISTS idx_bookings_dates ON bookings(check_in, check_out);
  `);

  cachedDb = db;
  cachedDataDir = dataDir;
  return db;
}

function runInTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn(db);
    db.exec("COMMIT");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore rollback errors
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
  const stmt = excludeId
    ? db.prepare(
        `SELECT 1 FROM bookings
         WHERE status IN ('held', 'confirmed')
           AND id != ?
           AND check_in < ?
           AND check_out > ?
         LIMIT 1`
      )
    : db.prepare(
        `SELECT 1 FROM bookings
         WHERE status IN ('held', 'confirmed')
           AND check_in < ?
           AND check_out > ?
         LIMIT 1`
      );
  const row = excludeId
    ? stmt.get(excludeId, checkOut, checkIn)
    : stmt.get(checkOut, checkIn);
  return row !== undefined;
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

  const confirmStmt = db.prepare(
    `UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE id = ?`
  );

  for (const w of waitingRows) {
    if (w.check_in < todayUtc) {
      continue;
    }
    if (!hasOverlap(db, w.check_in, w.check_out)) {
      confirmStmt.run(w.id);
    }
  }
}

function settleExpiredHolds(db: DatabaseSync, nowIso: string, todayUtc: string): void {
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

  if (expiredHolds.length === 0) return;

  const expireStmt = db.prepare(
    `UPDATE bookings SET status = 'expired', hold_expires_at = NULL WHERE id = ?`
  );

  for (const hold of expiredHolds) {
    expireStmt.run(hold.id);
    const holdDayUtc = hold.hold_expires_at.slice(0, 10);
    const effectiveToday = holdDayUtc > todayUtc ? holdDayUtc : todayUtc;
    promoteWaitlist(db, effectiveToday);
  }
}

export function getAvailability(
  from: string,
  to: string
): Array<{ date: string; available: boolean }> {
  const fromMs = parseDateUtc(from);
  const toMs = parseDateUtc(to);
  if (fromMs === null || toMs === null) {
    throw new ApiError(
      400,
      "Query parameters 'from' and 'to' must be valid YYYY-MM-DD dates."
    );
  }
  if (fromMs > toMs) {
    throw new ApiError(400, "'from' must be on or before 'to'.");
  }
  const dayCount = Math.round((toMs - fromMs) / MS_PER_DAY);
  if (dayCount > 366) {
    throw new ApiError(400, "Availability range cannot exceed 366 nights.");
  }

  return runInTransaction((db) => {
    const nowIso = new Date().toISOString();
    const todayUtc = nowIso.slice(0, 10);
    settleExpiredHolds(db, nowIso, todayUtc);

    const active = db
      .prepare(
        `SELECT check_in, check_out
         FROM bookings
         WHERE status IN ('held', 'confirmed')
           AND check_in < ?
           AND check_out > ?`
      )
      .all(to, from) as unknown as Array<{
      check_in: string;
      check_out: string;
    }>;

    const nights: Array<{ date: string; available: boolean }> = [];
    for (let i = 0; i < dayCount; i++) {
      const dateStr = formatDateUtc(fromMs + i * MS_PER_DAY);
      const taken = active.some(
        (b) => b.check_in <= dateStr && dateStr < b.check_out
      );
      nights.push({ date: dateStr, available: !taken });
    }
    return nights;
  });
}

export function listBookings(): Booking[] {
  return runInTransaction((db) => {
    const nowIso = new Date().toISOString();
    const todayUtc = nowIso.slice(0, 10);
    settleExpiredHolds(db, nowIso, todayUtc);

    const rows = db
      .prepare(
        `SELECT seq, id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount
         FROM bookings
         ORDER BY seq ASC`
      )
      .all() as unknown as BookingRow[];

    return rows.map(rowToBooking);
  });
}

export function getBookingById(id: string): Booking {
  return runInTransaction((db) => {
    const nowIso = new Date().toISOString();
    const todayUtc = nowIso.slice(0, 10);
    settleExpiredHolds(db, nowIso, todayUtc);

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
  });
}

export function createBooking(input: {
  guestName: unknown;
  checkIn: unknown;
  checkOut: unknown;
  hold?: unknown;
  waitlist?: unknown;
}): Booking {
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

  const hold = input.hold === undefined ? false : input.hold;
  const waitlist = input.waitlist === undefined ? false : input.waitlist;
  if (typeof hold !== "boolean" || typeof waitlist !== "boolean") {
    throw new ApiError(400, "hold and waitlist must be booleans.");
  }
  if (hold && waitlist) {
    throw new ApiError(400, "hold and waitlist cannot both be true.");
  }

  return runInTransaction((db) => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const todayUtc = nowIso.slice(0, 10);

    settleExpiredHolds(db, nowIso, todayUtc);

    const { checkIn, checkOut, nights } = validateStayDates(
      input.checkIn,
      input.checkOut,
      todayUtc
    );

    const totalPrice = nights * ROOM_INFO.pricePerNight;
    const conflict = hasOverlap(db, checkIn, checkOut);

    let status: BookingStatus;
    let holdExpiresAt: string | null = null;

    if (conflict) {
      if (waitlist) {
        status = "waiting";
      } else {
        throw new ApiError(
          409,
          "One or more of the requested nights are not available."
        );
      }
    } else if (hold) {
      status = "held";
      holdExpiresAt = new Date(nowMs + getHoldSeconds() * 1000).toISOString();
    } else {
      status = "confirmed";
    }

    const id = `bk_${crypto.randomUUID()}`;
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
  return runInTransaction((db) => {
    const nowIso = new Date().toISOString();
    const todayUtc = nowIso.slice(0, 10);
    settleExpiredHolds(db, nowIso, todayUtc);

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

    return {
      ...rowToBooking(row),
      status: "confirmed",
      holdExpiresAt: null,
    };
  });
}

export function moveBooking(
  id: string,
  input: { checkIn: unknown; checkOut: unknown }
): Booking {
  return runInTransaction((db) => {
    const nowIso = new Date().toISOString();
    const todayUtc = nowIso.slice(0, 10);
    settleExpiredHolds(db, nowIso, todayUtc);

    const { checkIn, checkOut, nights } = validateStayDates(
      input.checkIn,
      input.checkOut,
      todayUtc
    );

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

    const totalPrice = nights * ROOM_INFO.pricePerNight;
    db.prepare(
      `UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE id = ?`
    ).run(checkIn, checkOut, totalPrice, id);

    promoteWaitlist(db, todayUtc);

    return {
      ...rowToBooking(row),
      checkIn,
      checkOut,
      totalPrice,
    };
  });
}

export function cancelBooking(id: string): Booking {
  return runInTransaction((db) => {
    const nowIso = new Date().toISOString();
    const todayUtc = nowIso.slice(0, 10);
    settleExpiredHolds(db, nowIso, todayUtc);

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

    if (row.status === "cancelled") {
      return rowToBooking(row);
    }

    if (row.status === "expired") {
      throw new ApiError(409, "Cannot cancel an expired hold.");
    }

    let refundAmount = 0;
    const freesNights = row.status === "confirmed" || row.status === "held";

    if (row.status === "confirmed") {
      const daysUntilCheckIn = nightsBetween(todayUtc, row.check_in);
      if (daysUntilCheckIn >= 7) {
        refundAmount = row.total_price;
      } else if (daysUntilCheckIn >= 2) {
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

    if (freesNights) {
      promoteWaitlist(db, todayUtc);
    }

    return {
      ...rowToBooking(row),
      status: "cancelled",
      holdExpiresAt: null,
      refundAmount,
    };
  });
}
