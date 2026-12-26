import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  daysBetween,
  enumerateNights,
  parseUtcDateMs,
  utcDateString,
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

export class ApiError extends Error {
  status: 400 | 404 | 409;

  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

const globalForDb = globalThis as unknown as {
  __room55Db?: DatabaseSync;
  __room55DbDir?: string;
};

function getDataDir(): string {
  const raw = process.env.DATA_DIR;
  return raw && raw.trim().length > 0 ? path.resolve(raw) : path.resolve("./data");
}

function getHoldDurationMs(): number {
  const raw = process.env.HOLD_SECONDS;
  if (raw !== undefined && raw.trim() !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.max(1, Math.round(parsed * 1000));
    }
  }
  return 600_000;
}

function getDb(): DatabaseSync {
  const dataDir = getDataDir();
  if (globalForDb.__room55Db && globalForDb.__room55DbDir === dataDir) {
    return globalForDb.__room55Db;
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "bookings.sqlite");
  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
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

    CREATE INDEX IF NOT EXISTS idx_bookings_hold_expiry
      ON bookings (status, hold_expires_at_ms);
  `);

  globalForDb.__room55Db = db;
  globalForDb.__room55DbDir = dataDir;
  return db;
}

function rowToBooking(row: BookingRow): Booking {
  return {
    id: row.id,
    guestName: row.guest_name,
    checkIn: row.check_in,
    checkOut: row.check_out,
    totalPrice: Number(row.total_price),
    status: row.status,
    holdExpiresAt: row.status === "held" ? row.hold_expires_at : null,
    refundAmount: Number(row.refund_amount),
  };
}

function withTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  let attempts = 0;

  while (true) {
    try {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = fn(db);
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
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        attempts < 10 &&
        (msg.includes("SQLITE_BUSY") || msg.includes("database is locked"))
      ) {
        attempts++;
        continue;
      }
      throw err;
    }
  }
}

function hasOverlap(
  db: DatabaseSync,
  checkIn: string,
  checkOut: string,
  excludeId?: string
): boolean {
  if (excludeId) {
    const stmt = db.prepare(`
      SELECT 1 FROM bookings
      WHERE status IN ('held', 'confirmed')
        AND id != ?
        AND check_in < ?
        AND check_out > ?
      LIMIT 1
    `);
    return Boolean(stmt.get(excludeId, checkOut, checkIn));
  }

  const stmt = db.prepare(`
    SELECT 1 FROM bookings
    WHERE status IN ('held', 'confirmed')
      AND check_in < ?
      AND check_out > ?
    LIMIT 1
  `);
  return Boolean(stmt.get(checkOut, checkIn));
}

function promoteWaitlist(db: DatabaseSync, referenceTodayUtc: string): void {
  const waitingRows = db
    .prepare(
      `
      SELECT seq, id, check_in, check_out
      FROM bookings
      WHERE status = 'waiting'
      ORDER BY seq ASC
    `
    )
    .all() as Array<{
    seq: number;
    id: string;
    check_in: string;
    check_out: string;
  }>;

  const confirmStmt = db.prepare(`
    UPDATE bookings
    SET status = 'confirmed',
        hold_expires_at = NULL,
        hold_expires_at_ms = NULL
    WHERE id = ?
  `);

  for (const row of waitingRows) {
    // A waiting booking whose checkIn is before today is never confirmed.
    if (row.check_in < referenceTodayUtc) {
      continue;
    }
    if (!hasOverlap(db, row.check_in, row.check_out)) {
      confirmStmt.run(row.id);
    }
  }
}

/**
 * Expire all holds whose holdExpiresAt <= nowMs in exact chronological order,
 * promoting the waitlist at each distinct expiry timestamp so that multiple
 * holds expiring at different times produce the exact same result as if each
 * had been processed at its exact holdExpiresAt.
 */
function expireHoldsAndPromote(db: DatabaseSync, nowMs: number): void {
  const expiredHolds = db
    .prepare(
      `
      SELECT id, hold_expires_at_ms
      FROM bookings
      WHERE status = 'held'
        AND hold_expires_at_ms IS NOT NULL
        AND hold_expires_at_ms <= ?
      ORDER BY hold_expires_at_ms ASC, seq ASC
    `
    )
    .all(nowMs) as Array<{ id: string; hold_expires_at_ms: number }>;

  if (expiredHolds.length === 0) return;

  const expireStmt = db.prepare(`
    UPDATE bookings
    SET status = 'expired',
        hold_expires_at = NULL,
        hold_expires_at_ms = NULL
    WHERE id = ?
  `);

  let i = 0;
  while (i < expiredHolds.length) {
    const expiryMs = Number(expiredHolds[i].hold_expires_at_ms);
    while (
      i < expiredHolds.length &&
      Number(expiredHolds[i].hold_expires_at_ms) === expiryMs
    ) {
      expireStmt.run(expiredHolds[i].id);
      i++;
    }
    promoteWaitlist(db, utcDateString(expiryMs));
  }
}

function validateStayDates(
  checkIn: unknown,
  checkOut: unknown,
  todayUtc: string
): { checkIn: string; checkOut: string; nights: number } {
  const inMs = parseUtcDateMs(checkIn);
  const outMs = parseUtcDateMs(checkOut);
  if (inMs === null) {
    throw new ApiError(400, "checkIn must be a valid YYYY-MM-DD calendar date.");
  }
  if (outMs === null) {
    throw new ApiError(400, "checkOut must be a valid YYYY-MM-DD calendar date.");
  }

  const checkInStr = checkIn as string;
  const checkOutStr = checkOut as string;

  if (checkInStr < todayUtc) {
    throw new ApiError(400, "checkIn must be today or a future date (UTC).");
  }

  const nights = daysBetween(checkInStr, checkOutStr);
  if (nights < 1) {
    throw new ApiError(400, "Stay must be at least 1 night (checkOut after checkIn).");
  }
  if (nights > 30) {
    throw new ApiError(400, "Stay cannot exceed 30 nights.");
  }

  return { checkIn: checkInStr, checkOut: checkOutStr, nights };
}

export function getAvailability(
  from: unknown,
  to: unknown
): { nights: Array<{ date: string; available: boolean }> } {
  const fromMs = parseUtcDateMs(from);
  const toMs = parseUtcDateMs(to);
  if (fromMs === null || toMs === null) {
    throw new ApiError(
      400,
      "Query parameters 'from' and 'to' must be valid YYYY-MM-DD calendar dates."
    );
  }

  const fromStr = from as string;
  const toStr = to as string;
  const count = daysBetween(fromStr, toStr);
  if (count < 0) {
    throw new ApiError(400, "'to' must be on or after 'from'.");
  }
  if (count > 3660) {
    throw new ApiError(400, "Date range is too large (maximum 3660 nights).");
  }

  return withTransaction((db) => {
    const nowMs = Date.now();
    expireHoldsAndPromote(db, nowMs);

    const occupied = db
      .prepare(
        `
        SELECT check_in, check_out
        FROM bookings
        WHERE status IN ('held', 'confirmed')
          AND check_in < ?
          AND check_out > ?
      `
      )
      .all(toStr, fromStr) as Array<{ check_in: string; check_out: string }>;

    const dates = enumerateNights(fromStr, toStr);
    const nights = dates.map((date) => {
      const taken = occupied.some(
        (b) => b.check_in <= date && date < b.check_out
      );
      return { date, available: !taken };
    });

    return { nights };
  });
}

export function listBookings(): { bookings: Booking[] } {
  return withTransaction((db) => {
    const nowMs = Date.now();
    expireHoldsAndPromote(db, nowMs);
    const rows = db
      .prepare("SELECT * FROM bookings ORDER BY seq ASC")
      .all() as unknown as BookingRow[];
    return { bookings: rows.map(rowToBooking) };
  });
}

export function getBookingById(id: string): Booking {
  return withTransaction((db) => {
    const nowMs = Date.now();
    expireHoldsAndPromote(db, nowMs);
    const row = db
      .prepare("SELECT * FROM bookings WHERE id = ?")
      .get(id) as unknown as BookingRow | undefined;
    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }
    return rowToBooking(row);
  });
}

export function createBooking(body: unknown): Booking {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError(400, "Request body must be a JSON object.");
  }

  const data = body as Record<string, unknown>;

  if (typeof data.guestName !== "string") {
    throw new ApiError(400, "guestName is required and must be a string.");
  }
  const trimmedName = data.guestName.trim();
  if (trimmedName.length < 1 || trimmedName.length > 100) {
    throw new ApiError(
      400,
      "guestName must be between 1 and 100 characters (excluding leading/trailing spaces)."
    );
  }

  const hold = data.hold === undefined ? false : data.hold;
  const waitlist = data.waitlist === undefined ? false : data.waitlist;

  if (typeof hold !== "boolean") {
    throw new ApiError(400, "hold must be a boolean.");
  }
  if (typeof waitlist !== "boolean") {
    throw new ApiError(400, "waitlist must be a boolean.");
  }
  if (hold && waitlist) {
    throw new ApiError(400, "hold and waitlist cannot both be true.");
  }

  return withTransaction((db) => {
    const nowMs = Date.now();
    const todayUtc = utcDateString(nowMs);
    const { checkIn, checkOut, nights } = validateStayDates(
      data.checkIn,
      data.checkOut,
      todayUtc
    );

    const totalPrice = nights * ROOM_INFO.pricePerNight;

    expireHoldsAndPromote(db, nowMs);

    const available = !hasOverlap(db, checkIn, checkOut);
    let status: BookingStatus;
    let holdExpiresAt: string | null = null;
    let holdExpiresAtMs: number | null = null;

    if (available) {
      if (hold) {
        status = "held";
        holdExpiresAtMs = nowMs + getHoldDurationMs();
        holdExpiresAt = new Date(holdExpiresAtMs).toISOString();
      } else {
        status = "confirmed";
      }
    } else if (waitlist) {
      status = "waiting";
    } else {
      throw new ApiError(
        409,
        "One or more selected nights are not available."
      );
    }

    const id = `bk_${crypto.randomBytes(8).toString("hex")}`;

    db.prepare(
      `
      INSERT INTO bookings (
        id, guest_name, check_in, check_out, total_price,
        status, hold_expires_at, hold_expires_at_ms, refund_amount
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    `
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

    const row = db
      .prepare("SELECT * FROM bookings WHERE id = ?")
      .get(id) as unknown as BookingRow;
    return rowToBooking(row);
  });
}

export function confirmBooking(id: string): Booking {
  return withTransaction((db) => {
    const nowMs = Date.now();
    expireHoldsAndPromote(db, nowMs);

    const row = db
      .prepare("SELECT * FROM bookings WHERE id = ?")
      .get(id) as unknown as BookingRow | undefined;
    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }

    if (row.status === "confirmed") {
      return rowToBooking(row);
    }

    if (row.status === "held") {
      db.prepare(
        `
        UPDATE bookings
        SET status = 'confirmed',
            hold_expires_at = NULL,
            hold_expires_at_ms = NULL
        WHERE id = ?
      `
      ).run(id);

      const updated = db
        .prepare("SELECT * FROM bookings WHERE id = ?")
        .get(id) as unknown as BookingRow;
      return rowToBooking(updated);
    }

    throw new ApiError(
      409,
      `Cannot confirm a booking with status '${row.status}'.`
    );
  });
}

export function moveBooking(id: string, body: unknown): Booking {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError(400, "Request body must be a JSON object.");
  }

  const data = body as Record<string, unknown>;
  return withTransaction((db) => {
    const nowMs = Date.now();
    const todayUtc = utcDateString(nowMs);
    const { checkIn, checkOut, nights } = validateStayDates(
      data.checkIn,
      data.checkOut,
      todayUtc
    );

    const newTotalPrice = nights * ROOM_INFO.pricePerNight;

    expireHoldsAndPromote(db, nowMs);

    const row = db
      .prepare("SELECT * FROM bookings WHERE id = ?")
      .get(id) as unknown as BookingRow | undefined;
    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }

    if (row.status !== "confirmed") {
      throw new ApiError(
        409,
        `Only confirmed bookings can be moved (current status is '${row.status}').`
      );
    }

    if (hasOverlap(db, checkIn, checkOut, id)) {
      throw new ApiError(
        409,
        "One or more of the requested new nights are already taken."
      );
    }

    db.prepare(
      `
      UPDATE bookings
      SET check_in = ?,
          check_out = ?,
          total_price = ?
      WHERE id = ?
    `
    ).run(checkIn, checkOut, newTotalPrice, id);

    // Old nights may now be free, so serve the waiting list immediately.
    promoteWaitlist(db, todayUtc);

    const updated = db
      .prepare("SELECT * FROM bookings WHERE id = ?")
      .get(id) as unknown as BookingRow;
    return rowToBooking(updated);
  });
}

export function cancelBooking(id: string): Booking {
  return withTransaction((db) => {
    const nowMs = Date.now();
    const todayUtc = utcDateString(nowMs);
    expireHoldsAndPromote(db, nowMs);

    const row = db
      .prepare("SELECT * FROM bookings WHERE id = ?")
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
      const daysUntilCheckIn = daysBetween(todayUtc, row.check_in);
      if (daysUntilCheckIn >= 7) {
        refundAmount = Number(row.total_price);
      } else if (daysUntilCheckIn >= 2) {
        refundAmount = Math.floor(Number(row.total_price) / 2);
      } else {
        refundAmount = 0;
      }
    }

    const freedNights = row.status === "confirmed" || row.status === "held";

    db.prepare(
      `
      UPDATE bookings
      SET status = 'cancelled',
          hold_expires_at = NULL,
          hold_expires_at_ms = NULL,
          refund_amount = ?
      WHERE id = ?
    `
    ).run(refundAmount, id);

    if (freedNights) {
      promoteWaitlist(db, todayUtc);
    }

    const updated = db
      .prepare("SELECT * FROM bookings WHERE id = ?")
      .get(id) as unknown as BookingRow;
    return rowToBooking(updated);
  });
}
