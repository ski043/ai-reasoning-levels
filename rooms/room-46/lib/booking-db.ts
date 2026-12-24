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
  name: "The Starlight Chalet — Suite 46",
  description:
    "A warm timber-and-stone Alpine Christmas observatory suite with a crackling hearth, panoramic snowy mountain views, a working brass light switch, and a mysterious red button.",
  pricePerNight: 28000,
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

let cachedDb: DatabaseSync | null = null;
let cachedDataDir: string | null = null;

function getDataDir(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || "./data");
}

function getHoldSeconds(): number {
  const raw = process.env.HOLD_SECONDS;
  if (raw === undefined || raw === "") return 600;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return 600;
  return parsed;
}

function getDb(): DatabaseSync {
  const dataDir = getDataDir();
  if (cachedDb && cachedDataDir === dataDir) {
    return cachedDb;
  }
  if (cachedDb) {
    try {
      cachedDb.close();
    } catch {
      // ignore
    }
    cachedDb = null;
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "bookings.sqlite");
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS bookings (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT UNIQUE NOT NULL,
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

export function getTodayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidCalendarDate(dateStr: unknown): dateStr is string {
  if (typeof dateStr !== "string" || !DATE_RE.test(dateStr)) return false;
  const [yStr, mStr, dStr] = dateStr.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function dateToUtcMs(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function diffDays(fromDate: string, toDate: string): number {
  return Math.round((dateToUtcMs(toDate) - dateToUtcMs(fromDate)) / 86_400_000);
}

export function addDays(dateStr: string, days: number): string {
  const ms = dateToUtcMs(dateStr) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function validateStayDates(
  checkIn: unknown,
  checkOut: unknown,
  todayUtc: string
): { checkIn: string; checkOut: string; nights: number } {
  if (!isValidCalendarDate(checkIn)) {
    throw new ApiError(400, "checkIn must be a valid YYYY-MM-DD calendar date.");
  }
  if (!isValidCalendarDate(checkOut)) {
    throw new ApiError(400, "checkOut must be a valid YYYY-MM-DD calendar date.");
  }
  if (checkIn < todayUtc) {
    throw new ApiError(400, "checkIn must be today or later.");
  }
  const nights = diffDays(checkIn, checkOut);
  if (nights < 1 || nights > 30) {
    throw new ApiError(400, "Stay must be between 1 and 30 nights.");
  }
  return { checkIn, checkOut, nights };
}

function hasConflict(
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
      `SELECT * FROM bookings
       WHERE status = 'waiting'
       ORDER BY seq ASC`
    )
    .all() as unknown as BookingRow[];

  const confirmStmt = db.prepare(
    `UPDATE bookings
     SET status = 'confirmed', hold_expires_at = NULL
     WHERE id = ?`
  );

  for (const row of waitingRows) {
    if (row.check_in < todayUtc) {
      continue;
    }
    if (!hasConflict(db, row.check_in, row.check_out)) {
      confirmStmt.run(row.id);
    }
  }
}

function settleExpiredHolds(db: DatabaseSync, now: Date): void {
  const nowIso = now.toISOString();
  const todayUtc = getTodayUtc(now);

  const expiredHolds = db
    .prepare(
      `SELECT * FROM bookings
       WHERE status = 'held'
         AND hold_expires_at IS NOT NULL
         AND hold_expires_at <= ?
       ORDER BY hold_expires_at ASC, seq ASC`
    )
    .all(nowIso) as unknown as BookingRow[];

  if (expiredHolds.length === 0) return;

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

function withTransaction<T>(fn: (db: DatabaseSync, now: Date) => T): T {
  const db = getDb();
  const now = new Date();
  db.exec("BEGIN IMMEDIATE");
  try {
    settleExpiredHolds(db, now);
    const result = fn(db, now);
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

export function getAvailability(
  from: unknown,
  to: unknown
): { nights: Array<{ date: string; available: boolean }> } {
  if (!isValidCalendarDate(from) || !isValidCalendarDate(to)) {
    throw new ApiError(
      400,
      "Both 'from' and 'to' query parameters must be valid YYYY-MM-DD dates."
    );
  }
  const totalDays = diffDays(from, to);
  if (totalDays < 0) {
    throw new ApiError(400, "'to' date must be on or after 'from' date.");
  }
  if (totalDays > 366) {
    throw new ApiError(400, "Date range cannot exceed 366 nights.");
  }

  return withTransaction((db) => {
    const occupying = db
      .prepare(
        `SELECT check_in, check_out FROM bookings
         WHERE status IN ('held', 'confirmed')
           AND check_in < ?
           AND check_out > ?`
      )
      .all(to, from) as unknown as Array<{ check_in: string; check_out: string }>;

    const nights: Array<{ date: string; available: boolean }> = [];
    for (let i = 0; i < totalDays; i++) {
      const date = addDays(from, i);
      const taken = occupying.some(
        (b) => b.check_in <= date && date < b.check_out
      );
      nights.push({ date, available: !taken });
    }
    return { nights };
  });
}

export function listBookings(): { bookings: Booking[] } {
  return withTransaction((db) => {
    const rows = db
      .prepare(`SELECT * FROM bookings ORDER BY seq ASC`)
      .all() as unknown as BookingRow[];
    return { bookings: rows.map(rowToBooking) };
  });
}

export function getBookingById(id: string): Booking {
  return withTransaction((db) => {
    const row = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow | undefined;
    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }
    return rowToBooking(row);
  });
}

export function createBooking(body: unknown): Booking {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ApiError(400, "Request body must be a JSON object.");
  }
  const input = body as Record<string, unknown>;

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
    throw new ApiError(400, "hold and waitlist cannot both be true.");
  }

  return withTransaction((db, now) => {
    const todayUtc = getTodayUtc(now);
    const { checkIn, checkOut, nights } = validateStayDates(
      input.checkIn,
      input.checkOut,
      todayUtc
    );

    const conflict = hasConflict(db, checkIn, checkOut);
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
      holdExpiresAt = new Date(
        now.getTime() + getHoldSeconds() * 1000
      ).toISOString();
    } else {
      status = "confirmed";
    }

    const id = `bk_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const totalPrice = nights * ROOM_INFO.pricePerNight;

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
  return withTransaction((db) => {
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
      `UPDATE bookings SET status = 'confirmed', hold_expires_at = NULL WHERE id = ?`
    ).run(id);

    const updated = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow;
    return rowToBooking(updated);
  });
}

export function moveBooking(id: string, body: unknown): Booking {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ApiError(400, "Request body must be a JSON object.");
  }
  const input = body as Record<string, unknown>;

  return withTransaction((db, now) => {
    const todayUtc = getTodayUtc(now);
    const { checkIn, checkOut, nights } = validateStayDates(
      input.checkIn,
      input.checkOut,
      todayUtc
    );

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

    const totalPrice = nights * ROOM_INFO.pricePerNight;
    db.prepare(
      `UPDATE bookings SET check_in = ?, check_out = ?, total_price = ? WHERE id = ?`
    ).run(checkIn, checkOut, totalPrice, id);

    promoteWaitlist(db, todayUtc);

    const updated = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow;
    return rowToBooking(updated);
  });
}

export function cancelBooking(id: string): Booking {
  return withTransaction((db, now) => {
    const todayUtc = getTodayUtc(now);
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
      throw new ApiError(409, "Cannot cancel an expired hold.");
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
       SET status = 'cancelled', hold_expires_at = NULL, refund_amount = ?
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
