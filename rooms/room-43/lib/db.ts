import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { daysBetween, eachNight, parseDateUTC, rangesOverlap, todayUTC, validateStayDates } from "./dates";
import { ROOM_DETAILS } from "./room-config";

export type BookingStatus = "held" | "confirmed" | "waiting" | "cancelled" | "expired";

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
  refund_amount: number;
  created_at: string;
}

export class ApiError extends Error {
  status: 400 | 404 | 409;
  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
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

function getDataDir(): string {
  const dir = process.env.DATA_DIR && process.env.DATA_DIR.trim() !== ""
    ? process.env.DATA_DIR
    : "./data";
  return path.resolve(dir);
}

function getHoldSeconds(): number {
  const raw = process.env.HOLD_SECONDS;
  if (raw !== undefined && raw.trim() !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return 600;
}

interface DbCache {
  dataDir: string;
  db: DatabaseSync;
}

const globalForDb = globalThis as unknown as { __hotelDbCache?: DbCache };

function getDb(): DatabaseSync {
  const dataDir = getDataDir();
  if (globalForDb.__hotelDbCache && globalForDb.__hotelDbCache.dataDir === dataDir) {
    return globalForDb.__hotelDbCache.db;
  }

  if (globalForDb.__hotelDbCache) {
    try {
      globalForDb.__hotelDbCache.db.close();
    } catch {
      // ignore close errors when switching DATA_DIR in tests
    }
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
      refund_amount INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
    CREATE INDEX IF NOT EXISTS idx_bookings_hold_expires ON bookings(hold_expires_at);
  `);

  globalForDb.__hotelDbCache = { dataDir, db };
  return db;
}

function withTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  const maxAttempts = 8;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      db.exec("BEGIN IMMEDIATE");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if ((msg.includes("SQLITE_BUSY") || msg.includes("database is locked")) && attempt < maxAttempts - 1) {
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
        // ignore rollback error if already rolled back
      }
      throw err;
    }
  }
  throw new Error("Database busy after retries");
}

function hasActiveConflict(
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
           AND ? < check_out
         LIMIT 1`
      )
    : db.prepare(
        `SELECT 1 FROM bookings
         WHERE status IN ('held', 'confirmed')
           AND check_in < ?
           AND ? < check_out
         LIMIT 1`
      );
  const row = excludeId
    ? stmt.get(excludeId, checkOut, checkIn)
    : stmt.get(checkOut, checkIn);
  return row !== undefined;
}

/**
 * Promotes eligible waiting bookings from oldest to newest.
 * A waiting booking whose checkIn is before `todayStr` is never confirmed.
 */
function promoteWaitlist(db: DatabaseSync, todayStr: string): void {
  const waitingRows = db
    .prepare(
      `SELECT * FROM bookings
       WHERE status = 'waiting'
       ORDER BY seq ASC`
    )
    .all() as unknown as BookingRow[];

  if (waitingRows.length === 0) return;

  const confirmStmt = db.prepare(
    `UPDATE bookings
     SET status = 'confirmed', hold_expires_at = NULL
     WHERE id = ?`
  );

  for (const w of waitingRows) {
    if (w.check_in < todayStr) {
      continue;
    }
    if (!hasActiveConflict(db, w.check_in, w.check_out)) {
      confirmStmt.run(w.id);
    }
  }
}

/**
 * Expires all holds whose hold_expires_at <= nowIso, grouped in exact chronological
 * order of hold_expires_at so that if multiple holds expired at different times,
 * waitlist promotions happen in the exact order they would have if handled live.
 */
function settleExpiredHolds(db: DatabaseSync, now: Date): void {
  const nowIso = now.toISOString();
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

  let i = 0;
  while (i < expiredHolds.length) {
    const batchTs = expiredHolds[i].hold_expires_at!;
    while (i < expiredHolds.length && expiredHolds[i].hold_expires_at === batchTs) {
      expireStmt.run(expiredHolds[i].id);
      i++;
    }
    // Use the UTC date at the exact moment this hold expired
    const eventDateUTC = batchTs.slice(0, 10);
    promoteWaitlist(db, eventDateUTC);
  }
}

export function getAvailability(
  from: string | null,
  to: string | null,
  now: Date = new Date()
): { nights: Array<{ date: string; available: boolean }> } {
  const fromMs = parseDateUTC(from);
  const toMs = parseDateUTC(to);
  if (fromMs === null || toMs === null) {
    throw new ApiError(400, "Query parameters 'from' and 'to' must be valid YYYY-MM-DD calendar dates.");
  }
  if (toMs < fromMs) {
    throw new ApiError(400, "'to' date must be on or after 'from' date.");
  }
  const dayCount = Math.round((toMs - fromMs) / 86_400_000);
  if (dayCount > 3660) {
    throw new ApiError(400, "Date range cannot exceed 10 years.");
  }

  const fromStr = from as string;
  const toStr = to as string;

  return withTransaction((db) => {
    settleExpiredHolds(db, now);

    const active = db
      .prepare(
        `SELECT check_in, check_out FROM bookings
         WHERE status IN ('held', 'confirmed')
           AND check_in < ?
           AND ? < check_out`
      )
      .all(toStr, fromStr) as unknown as Array<{ check_in: string; check_out: string }>;

    const dates = eachNight(fromStr, toStr);
    const nights = dates.map((date) => {
      const taken = active.some((b) => b.check_in <= date && date < b.check_out);
      return { date, available: !taken };
    });

    return { nights };
  });
}

export function listBookings(now: Date = new Date()): { bookings: Booking[] } {
  return withTransaction((db) => {
    settleExpiredHolds(db, now);
    const rows = db
      .prepare(`SELECT * FROM bookings ORDER BY seq ASC`)
      .all() as unknown as BookingRow[];
    return { bookings: rows.map(rowToBooking) };
  });
}

export function getBookingById(id: string, now: Date = new Date()): Booking {
  return withTransaction((db) => {
    settleExpiredHolds(db, now);
    const row = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow | undefined;
    if (!row) {
      throw new ApiError(404, `Booking '${id}' not found.`);
    }
    return rowToBooking(row);
  });
}

export function createBooking(body: unknown, now: Date = new Date()): Booking {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError(400, "Request body must be a JSON object.");
  }

  const rec = body as Record<string, unknown>;

  if (typeof rec.guestName !== "string") {
    throw new ApiError(400, "guestName must be a string.");
  }
  const trimmedName = rec.guestName.trim();
  if (trimmedName.length < 1 || trimmedName.length > 100) {
    throw new ApiError(400, "guestName must be 1 to 100 characters, not counting leading or trailing spaces.");
  }

  const holdVal = rec.hold === undefined ? false : rec.hold;
  const waitlistVal = rec.waitlist === undefined ? false : rec.waitlist;

  if (typeof holdVal !== "boolean") {
    throw new ApiError(400, "hold must be a boolean if provided.");
  }
  if (typeof waitlistVal !== "boolean") {
    throw new ApiError(400, "waitlist must be a boolean if provided.");
  }
  if (holdVal && waitlistVal) {
    throw new ApiError(400, "hold and waitlist cannot both be true.");
  }

  const dateValidation = validateStayDates(rec.checkIn, rec.checkOut, now);
  if (!dateValidation.ok) {
    throw new ApiError(400, dateValidation.error);
  }

  const { checkIn, checkOut, nights } = dateValidation;
  const totalPrice = nights * ROOM_DETAILS.pricePerNight;

  return withTransaction((db) => {
    settleExpiredHolds(db, now);

    const conflict = hasActiveConflict(db, checkIn, checkOut);
    let status: BookingStatus;
    let holdExpiresAt: string | null = null;

    if (!conflict) {
      if (holdVal) {
        status = "held";
        const holdMs = Math.round(getHoldSeconds() * 1000);
        holdExpiresAt = new Date(now.getTime() + holdMs).toISOString();
      } else {
        status = "confirmed";
      }
    } else {
      if (waitlistVal) {
        status = "waiting";
      } else {
        throw new ApiError(409, "One or more of the requested nights are not available.");
      }
    }

    const id = `bk_${crypto.randomBytes(8).toString("hex")}`;
    const createdAt = now.toISOString();

    db.prepare(
      `INSERT INTO bookings (id, guest_name, check_in, check_out, total_price, status, hold_expires_at, refund_amount, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(id, trimmedName, checkIn, checkOut, totalPrice, status, holdExpiresAt, createdAt);

    const created = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow;
    return rowToBooking(created);
  });
}

export function confirmBooking(id: string, now: Date = new Date()): Booking {
  return withTransaction((db) => {
    settleExpiredHolds(db, now);

    const row = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow | undefined;

    if (!row) {
      throw new ApiError(404, `Booking '${id}' not found.`);
    }

    if (row.status === "confirmed") {
      return rowToBooking(row);
    }

    if (row.status !== "held") {
      throw new ApiError(409, `Cannot confirm a booking with status '${row.status}'.`);
    }

    db.prepare(
      `UPDATE bookings
       SET status = 'confirmed', hold_expires_at = NULL
       WHERE id = ?`
    ).run(id);

    const updated = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow;
    return rowToBooking(updated);
  });
}

export function moveBooking(id: string, body: unknown, now: Date = new Date()): Booking {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError(400, "Request body must be a JSON object.");
  }

  const rec = body as Record<string, unknown>;
  const dateValidation = validateStayDates(rec.checkIn, rec.checkOut, now);
  if (!dateValidation.ok) {
    throw new ApiError(400, dateValidation.error);
  }

  const { checkIn, checkOut, nights } = dateValidation;
  const newTotalPrice = nights * ROOM_DETAILS.pricePerNight;

  return withTransaction((db) => {
    settleExpiredHolds(db, now);

    const row = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow | undefined;

    if (!row) {
      throw new ApiError(404, `Booking '${id}' not found.`);
    }

    if (row.status !== "confirmed") {
      throw new ApiError(409, `Only confirmed bookings can be moved (current status is '${row.status}').`);
    }

    if (hasActiveConflict(db, checkIn, checkOut, id)) {
      throw new ApiError(409, "One or more of the new dates are already taken by another booking.");
    }

    const oldCheckIn = row.check_in;
    const oldCheckOut = row.check_out;

    db.prepare(
      `UPDATE bookings
       SET check_in = ?, check_out = ?, total_price = ?
       WHERE id = ?`
    ).run(checkIn, checkOut, newTotalPrice, id);

    // If any old nights became free (i.e. new stay does not fully cover old stay), promote waitlist
    if (checkIn > oldCheckIn || checkOut < oldCheckOut || !rangesOverlap(oldCheckIn, oldCheckOut, checkIn, checkOut)) {
      promoteWaitlist(db, todayUTC(now));
    }

    const updated = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow;
    return rowToBooking(updated);
  });
}

export function cancelBooking(id: string, now: Date = new Date()): Booking {
  return withTransaction((db) => {
    settleExpiredHolds(db, now);

    const row = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow | undefined;

    if (!row) {
      throw new ApiError(404, `Booking '${id}' not found.`);
    }

    if (row.status === "cancelled") {
      return rowToBooking(row);
    }

    if (row.status === "expired") {
      throw new ApiError(409, "Cannot cancel a hold that has already expired.");
    }

    const today = todayUTC(now);
    let refundAmount = 0;
    if (row.status === "confirmed") {
      const daysUntilCheckIn = daysBetween(today, row.check_in);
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
      promoteWaitlist(db, today);
    }

    const updated = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow;
    return rowToBooking(updated);
  });
}
