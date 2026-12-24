import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { diffDays, listNights, todayUtcFromMs, validateStayDates } from "./dates";
import { ROOM_INFO } from "./room-config";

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

export type StoreResult<T> =
  | { ok: true; status: 200 | 201; data: T }
  | { ok: false; status: 400 | 404 | 409; error: string };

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

let cachedDb: { dir: string; db: DatabaseSync } | null = null;

function resolveDataDir(): string {
  const configured = process.env.DATA_DIR;
  return path.resolve(configured && configured.trim() !== "" ? configured : "./data");
}

function getHoldSeconds(): number {
  const raw = process.env.HOLD_SECONDS;
  if (raw === undefined || raw.trim() === "") {
    return 600;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 600;
  }
  return parsed;
}

function getDb(): DatabaseSync {
  const dir = resolveDataDir();
  if (cachedDb && cachedDb.dir === dir) {
    return cachedDb.db;
  }
  if (cachedDb) {
    try {
      cachedDb.db.close();
    } catch {
      // Ignore close errors when switching directories
    }
    cachedDb = null;
  }

  fs.mkdirSync(dir, { recursive: true });
  const dbPath = path.join(dir, "bookings.db");
  const db = new DatabaseSync(dbPath, { timeout: 10_000 });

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
      hold_expires_at_ms INTEGER,
      refund_amount INTEGER NOT NULL DEFAULT 0,
      created_at_ms INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_status_dates
      ON bookings (status, check_in, check_out);

    CREATE INDEX IF NOT EXISTS idx_bookings_hold_expiry
      ON bookings (status, hold_expires_at_ms, seq);
  `);

  cachedDb = { dir, db };
  return db;
}

function toBooking(row: Record<string, SQLOutputValue>): Booking {
  const r = row as unknown as BookingRow;
  const isHeld = r.status === "held";
  return {
    id: String(r.id),
    guestName: String(r.guest_name),
    checkIn: String(r.check_in),
    checkOut: String(r.check_out),
    totalPrice: Number(r.total_price),
    status: r.status,
    holdExpiresAt: isHeld ? (r.hold_expires_at ? String(r.hold_expires_at) : null) : null,
    refundAmount: Number(r.refund_amount),
  };
}

function withTransaction<T>(fn: (db: DatabaseSync, nowMs: number) => T): T {
  const db = getDb();
  const maxAttempts = 8;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      db.exec("BEGIN IMMEDIATE");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if ((msg.includes("SQLITE_BUSY") || msg.includes("database is locked")) && attempt < maxAttempts - 1) {
        continue;
      }
      throw err;
    }

    try {
      const nowMs = Date.now();
      const result = fn(db, nowMs);
      db.exec("COMMIT");
      return result;
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // Ignore rollback failure
      }
      throw err;
    }
  }

  throw new Error("Could not acquire database lock after retries.");
}

function hasOverlap(
  db: DatabaseSync,
  checkIn: string,
  checkOut: string,
  excludeId?: string,
): boolean {
  if (excludeId) {
    const row = db
      .prepare(
        `SELECT 1 AS hit FROM bookings
         WHERE status IN ('held', 'confirmed')
           AND id != ?
           AND check_in < ?
           AND ? < check_out
         LIMIT 1`,
      )
      .get(excludeId, checkOut, checkIn);
    return row !== undefined;
  }

  const row = db
    .prepare(
      `SELECT 1 AS hit FROM bookings
       WHERE status IN ('held', 'confirmed')
         AND check_in < ?
         AND ? < check_out
       LIMIT 1`,
    )
    .get(checkOut, checkIn);
  return row !== undefined;
}

function promoteWaitlist(db: DatabaseSync, todayUtc: string): void {
  const waitingRows = db
    .prepare(
      `SELECT seq, id, check_in, check_out
       FROM bookings
       WHERE status = 'waiting'
       ORDER BY seq ASC`,
    )
    .all();

  if (waitingRows.length === 0) {
    return;
  }

  const confirmStmt = db.prepare(
    `UPDATE bookings
     SET status = 'confirmed', hold_expires_at = NULL, hold_expires_at_ms = NULL
     WHERE seq = ?`,
  );

  for (const row of waitingRows) {
    const checkIn = String(row.check_in);
    const checkOut = String(row.check_out);
    if (checkIn < todayUtc) {
      continue;
    }
    if (!hasOverlap(db, checkIn, checkOut)) {
      confirmStmt.run(Number(row.seq));
    }
  }
}

/**
 * Expire all due holds in exact chronological holdExpiresAt order,
 * promoting eligible waiting list entries immediately after each expiry instant.
 */
function advanceState(db: DatabaseSync, nowMs: number): void {
  const dueExpiries = db
    .prepare(
      `SELECT DISTINCT hold_expires_at_ms
       FROM bookings
       WHERE status = 'held'
         AND hold_expires_at_ms IS NOT NULL
         AND hold_expires_at_ms <= ?
       ORDER BY hold_expires_at_ms ASC`,
    )
    .all(nowMs);

  if (dueExpiries.length === 0) {
    return;
  }

  const expireAtStmt = db.prepare(
    `UPDATE bookings
     SET status = 'expired', hold_expires_at = NULL, hold_expires_at_ms = NULL
     WHERE status = 'held' AND hold_expires_at_ms = ?`,
  );

  for (const row of dueExpiries) {
    const expMs = Number(row.hold_expires_at_ms);
    expireAtStmt.run(expMs);
    promoteWaitlist(db, todayUtcFromMs(expMs));
  }
}

function getBookingRowById(
  db: DatabaseSync,
  id: string,
): Record<string, SQLOutputValue> | undefined {
  return db.prepare(`SELECT * FROM bookings WHERE id = ?`).get(id);
}

export function getAvailability(
  from: string,
  to: string,
): { nights: Array<{ date: string; available: boolean }> } {
  return withTransaction((db, nowMs) => {
    advanceState(db, nowMs);

    const nights = listNights(from, to);
    if (nights.length === 0) {
      return { nights: [] };
    }

    const activeStays = db
      .prepare(
        `SELECT check_in, check_out
         FROM bookings
         WHERE status IN ('held', 'confirmed')
           AND check_in < ?
           AND ? < check_out`,
      )
      .all(to, from);

    const ranges = activeStays.map((r) => ({
      checkIn: String(r.check_in),
      checkOut: String(r.check_out),
    }));

    return {
      nights: nights.map((date) => {
        const occupied = ranges.some((r) => r.checkIn <= date && date < r.checkOut);
        return { date, available: !occupied };
      }),
    };
  });
}

export function listAllBookings(): { bookings: Booking[] } {
  return withTransaction((db, nowMs) => {
    advanceState(db, nowMs);
    const rows = db.prepare(`SELECT * FROM bookings ORDER BY seq ASC`).all();
    return { bookings: rows.map(toBooking) };
  });
}

export function getBookingById(id: string): StoreResult<Booking> {
  return withTransaction((db, nowMs) => {
    advanceState(db, nowMs);
    const row = getBookingRowById(db, id);
    if (!row) {
      return { ok: false, status: 404, error: "Booking not found." };
    }
    return { ok: true, status: 200, data: toBooking(row) };
  });
}

export interface CreateBookingInput {
  guestName: unknown;
  checkIn: unknown;
  checkOut: unknown;
  hold?: unknown;
  waitlist?: unknown;
}

export function createBooking(input: CreateBookingInput): StoreResult<Booking> {
  if (typeof input.guestName !== "string") {
    return { ok: false, status: 400, error: "guestName must be a string." };
  }
  const trimmedName = input.guestName.trim();
  if (trimmedName.length < 1 || trimmedName.length > 100) {
    return {
      ok: false,
      status: 400,
      error: "guestName must be between 1 and 100 characters, not counting outer spaces.",
    };
  }

  let hold = false;
  if (input.hold !== undefined) {
    if (typeof input.hold !== "boolean") {
      return { ok: false, status: 400, error: "hold must be a boolean." };
    }
    hold = input.hold;
  }

  let waitlist = false;
  if (input.waitlist !== undefined) {
    if (typeof input.waitlist !== "boolean") {
      return { ok: false, status: 400, error: "waitlist must be a boolean." };
    }
    waitlist = input.waitlist;
  }

  if (hold && waitlist) {
    return { ok: false, status: 400, error: "hold and waitlist cannot both be true." };
  }

  return withTransaction((db, nowMs) => {
    advanceState(db, nowMs);

    const todayUtc = todayUtcFromMs(nowMs);
    const dateCheck = validateStayDates(input.checkIn, input.checkOut, todayUtc);
    if (!dateCheck.ok) {
      return { ok: false, status: 400, error: dateCheck.error };
    }

    const { checkIn, checkOut, nights } = dateCheck;
    const totalPrice = nights * ROOM_INFO.pricePerNight;
    const available = !hasOverlap(db, checkIn, checkOut);

    let status: BookingStatus;
    let holdExpiresAt: string | null = null;
    let holdExpiresAtMs: number | null = null;

    if (available) {
      if (hold) {
        const holdMs = Math.round(getHoldSeconds() * 1000);
        holdExpiresAtMs = nowMs + holdMs;
        holdExpiresAt = new Date(holdExpiresAtMs).toISOString();
        status = "held";
      } else {
        status = "confirmed";
      }
    } else if (waitlist) {
      status = "waiting";
    } else {
      return {
        ok: false,
        status: 409,
        error: "One or more of the requested nights are not available.",
      };
    }

    const id = `bk_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO bookings (
        id, guest_name, check_in, check_out, total_price,
        status, hold_expires_at, hold_expires_at_ms, refund_amount, created_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    ).run(
      id,
      trimmedName,
      checkIn,
      checkOut,
      totalPrice,
      status,
      holdExpiresAt,
      holdExpiresAtMs,
      nowMs,
    );

    const created = getBookingRowById(db, id)!;
    return { ok: true, status: 201, data: toBooking(created) };
  });
}

export function confirmBooking(id: string): StoreResult<Booking> {
  return withTransaction((db, nowMs) => {
    advanceState(db, nowMs);

    const row = getBookingRowById(db, id);
    if (!row) {
      return { ok: false, status: 404, error: "Booking not found." };
    }

    const current = toBooking(row);
    if (current.status === "confirmed") {
      return { ok: true, status: 200, data: current };
    }
    if (current.status !== "held") {
      return {
        ok: false,
        status: 409,
        error: `Cannot confirm a booking with status '${current.status}'.`,
      };
    }

    db.prepare(
      `UPDATE bookings
       SET status = 'confirmed', hold_expires_at = NULL, hold_expires_at_ms = NULL
       WHERE id = ?`,
    ).run(id);

    const updated = getBookingRowById(db, id)!;
    return { ok: true, status: 200, data: toBooking(updated) };
  });
}

export function moveBooking(
  id: string,
  input: { checkIn: unknown; checkOut: unknown },
): StoreResult<Booking> {
  return withTransaction((db, nowMs) => {
    advanceState(db, nowMs);

    const todayUtc = todayUtcFromMs(nowMs);
    const dateCheck = validateStayDates(input.checkIn, input.checkOut, todayUtc);
    if (!dateCheck.ok) {
      return { ok: false, status: 400, error: dateCheck.error };
    }

    const row = getBookingRowById(db, id);
    if (!row) {
      return { ok: false, status: 404, error: "Booking not found." };
    }

    const current = toBooking(row);
    if (current.status !== "confirmed") {
      return {
        ok: false,
        status: 409,
        error: `Only confirmed bookings can be moved (current status is '${current.status}').`,
      };
    }

    const { checkIn, checkOut, nights } = dateCheck;
    if (hasOverlap(db, checkIn, checkOut, id)) {
      return {
        ok: false,
        status: 409,
        error: "One or more of the requested new nights are taken by another booking.",
      };
    }

    const totalPrice = nights * ROOM_INFO.pricePerNight;
    db.prepare(
      `UPDATE bookings
       SET check_in = ?, check_out = ?, total_price = ?
       WHERE id = ?`,
    ).run(checkIn, checkOut, totalPrice, id);

    // Promote waiting list for any old nights that just became free
    promoteWaitlist(db, todayUtc);

    const updated = getBookingRowById(db, id)!;
    return { ok: true, status: 200, data: toBooking(updated) };
  });
}

export function cancelBooking(id: string): StoreResult<Booking> {
  return withTransaction((db, nowMs) => {
    advanceState(db, nowMs);

    const row = getBookingRowById(db, id);
    if (!row) {
      return { ok: false, status: 404, error: "Booking not found." };
    }

    const current = toBooking(row);
    if (current.status === "cancelled") {
      return { ok: true, status: 200, data: current };
    }
    if (current.status === "expired") {
      return {
        ok: false,
        status: 409,
        error: "Cannot cancel a hold that has already expired.",
      };
    }

    const todayUtc = todayUtcFromMs(nowMs);
    let refundAmount = 0;
    if (current.status === "confirmed") {
      const daysUntilCheckIn = diffDays(todayUtc, current.checkIn);
      if (daysUntilCheckIn >= 7) {
        refundAmount = current.totalPrice;
      } else if (daysUntilCheckIn >= 2) {
        refundAmount = Math.floor(current.totalPrice / 2);
      } else {
        refundAmount = 0;
      }
    }

    const freedNights = current.status === "confirmed" || current.status === "held";

    db.prepare(
      `UPDATE bookings
       SET status = 'cancelled',
           hold_expires_at = NULL,
           hold_expires_at_ms = NULL,
           refund_amount = ?
       WHERE id = ?`,
    ).run(refundAmount, id);

    if (freedNights) {
      promoteWaitlist(db, todayUtc);
    }

    const updated = getBookingRowById(db, id)!;
    return { ok: true, status: 200, data: toBooking(updated) };
  });
}
