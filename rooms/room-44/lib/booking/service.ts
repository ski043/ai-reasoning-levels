import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { ROOM_INFO, getHoldSeconds } from "./constants";
import { diffDays, enumerateDates, getTodayUtc, isValidDateString } from "./dates";
import { withTransaction } from "./db";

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

export interface NightAvailability {
  date: string;
  available: boolean;
}

export class ApiError extends Error {
  readonly status: 400 | 404 | 409;

  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.name = "ApiError";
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
  created_at: string;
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

function validateStayDates(
  checkIn: unknown,
  checkOut: unknown,
  todayUtc: string
): { checkIn: string; checkOut: string; nights: number } {
  if (!isValidDateString(checkIn)) {
    throw new ApiError(
      400,
      "checkIn must be a valid calendar date in YYYY-MM-DD format."
    );
  }
  if (!isValidDateString(checkOut)) {
    throw new ApiError(
      400,
      "checkOut must be a valid calendar date in YYYY-MM-DD format."
    );
  }
  if (checkIn < todayUtc) {
    throw new ApiError(400, "checkIn must be today or later (UTC).");
  }
  const nights = diffDays(checkIn, checkOut);
  if (nights < 1 || nights > 30) {
    throw new ApiError(400, "A stay must be between 1 and 30 nights.");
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
    const conflict = db
      .prepare(
        `
        SELECT 1 FROM bookings
        WHERE status IN ('held', 'confirmed')
          AND id != ?
          AND check_in < ?
          AND ? < check_out
        LIMIT 1
      `
      )
      .get(excludeBookingId, checkOut, checkIn);
    return conflict !== undefined;
  }

  const conflict = db
    .prepare(
      `
      SELECT 1 FROM bookings
      WHERE status IN ('held', 'confirmed')
        AND check_in < ?
        AND ? < check_out
      LIMIT 1
    `
    )
    .get(checkOut, checkIn);
  return conflict !== undefined;
}

function promoteWaitlist(db: DatabaseSync, todayUtc: string): void {
  const waiters = db
    .prepare(
      `
      SELECT seq, id, check_in, check_out
      FROM bookings
      WHERE status = 'waiting'
      ORDER BY seq ASC
    `
    )
    .all() as unknown as Array<{
    seq: number;
    id: string;
    check_in: string;
    check_out: string;
  }>;

  if (waiters.length === 0) {
    return;
  }

  const checkConflict = db.prepare(
    `
    SELECT 1 FROM bookings
    WHERE status IN ('held', 'confirmed')
      AND check_in < ?
      AND ? < check_out
    LIMIT 1
  `
  );

  const confirmStmt = db.prepare(
    `
    UPDATE bookings
    SET status = 'confirmed', hold_expires_at = NULL, hold_expires_at_ms = NULL
    WHERE id = ?
  `
  );

  for (const waiter of waiters) {
    if (waiter.check_in < todayUtc) {
      continue;
    }
    const conflict = checkConflict.get(waiter.check_out, waiter.check_in);
    if (conflict === undefined) {
      confirmStmt.run(waiter.id);
    }
  }
}

/**
 * Replays hold expirations in exact chronological order of hold_expires_at_ms,
 * promoting the waitlist at each expiration event's timestamp so results match
 * handling each hold at its exact holdExpiresAt even across downtime or gaps.
 */
function processExpiredHolds(db: DatabaseSync, nowMs: number): void {
  const expiredTimestamps = db
    .prepare(
      `
      SELECT DISTINCT hold_expires_at_ms
      FROM bookings
      WHERE status = 'held'
        AND hold_expires_at_ms IS NOT NULL
        AND hold_expires_at_ms <= ?
      ORDER BY hold_expires_at_ms ASC
    `
    )
    .all(nowMs) as unknown as Array<{ hold_expires_at_ms: number }>;

  if (expiredTimestamps.length === 0) {
    return;
  }

  const expireAtStmt = db.prepare(
    `
    UPDATE bookings
    SET status = 'expired', hold_expires_at = NULL, hold_expires_at_ms = NULL
    WHERE status = 'held'
      AND hold_expires_at_ms = ?
  `
  );

  for (const { hold_expires_at_ms: eventMs } of expiredTimestamps) {
    expireAtStmt.run(eventMs);
    const todayAtEvent = new Date(eventMs).toISOString().slice(0, 10);
    promoteWaitlist(db, todayAtEvent);
  }
}

function getBookingRowById(db: DatabaseSync, id: string): BookingRow | null {
  const row = db
    .prepare(`SELECT * FROM bookings WHERE id = ?`)
    .get(id) as unknown as BookingRow | undefined;
  return row ?? null;
}

export function getRoomInfo(): RoomInfo {
  return {
    name: ROOM_INFO.name,
    description: ROOM_INFO.description,
    pricePerNight: ROOM_INFO.pricePerNight,
  };
}

export function getAvailability(
  from: string | null,
  to: string | null
): { nights: NightAvailability[] } {
  if (!isValidDateString(from)) {
    throw new ApiError(
      400,
      "Query parameter 'from' must be a valid calendar date in YYYY-MM-DD format."
    );
  }
  if (!isValidDateString(to)) {
    throw new ApiError(
      400,
      "Query parameter 'to' must be a valid calendar date in YYYY-MM-DD format."
    );
  }
  const span = diffDays(from, to);
  if (span < 0) {
    throw new ApiError(400, "'to' date must be on or after 'from' date.");
  }
  if (span > 3660) {
    throw new ApiError(
      400,
      "Availability range cannot exceed 3660 nights in a single query."
    );
  }

  return withTransaction((db) => {
    const nowMs = Date.now();
    processExpiredHolds(db, nowMs);

    if (span === 0) {
      return { nights: [] };
    }

    const activeStays = db
      .prepare(
        `
        SELECT check_in, check_out
        FROM bookings
        WHERE status IN ('held', 'confirmed')
          AND check_in < ?
          AND ? < check_out
      `
      )
      .all(to, from) as unknown as Array<{
      check_in: string;
      check_out: string;
    }>;

    const dates = enumerateDates(from, to);
    const nights: NightAvailability[] = dates.map((date) => {
      const taken = activeStays.some(
        (stay) => stay.check_in <= date && date < stay.check_out
      );
      return { date, available: !taken };
    });

    return { nights };
  });
}

export function listBookings(): { bookings: Booking[] } {
  return withTransaction((db) => {
    const nowMs = Date.now();
    processExpiredHolds(db, nowMs);

    const rows = db
      .prepare(`SELECT * FROM bookings ORDER BY seq ASC`)
      .all() as unknown as BookingRow[];

    return { bookings: rows.map(rowToBooking) };
  });
}

export function getBookingById(id: string): Booking {
  return withTransaction((db) => {
    const nowMs = Date.now();
    processExpiredHolds(db, nowMs);

    const row = getBookingRowById(db, id);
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

  const input = body as Record<string, unknown>;

  if (typeof input.guestName !== "string") {
    throw new ApiError(400, "guestName is required and must be a string.");
  }
  const guestName = input.guestName.trim();
  if (guestName.length < 1 || guestName.length > 100) {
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

  return withTransaction((db) => {
    const now = new Date();
    const nowMs = now.getTime();
    const todayUtc = getTodayUtc(now);

    const { checkIn, checkOut, nights } = validateStayDates(
      input.checkIn,
      input.checkOut,
      todayUtc
    );

    processExpiredHolds(db, nowMs);

    const conflict = hasOverlap(db, checkIn, checkOut);
    const totalPrice = nights * ROOM_INFO.pricePerNight;
    const id = `bk_${crypto.randomUUID()}`;
    const createdAt = now.toISOString();

    if (conflict) {
      if (!waitlist) {
        throw new ApiError(
          409,
          "One or more selected nights are not available."
        );
      }

      db.prepare(
        `
        INSERT INTO bookings (
          id, guest_name, check_in, check_out, total_price,
          status, hold_expires_at, hold_expires_at_ms, refund_amount, created_at
        ) VALUES (?, ?, ?, ?, ?, 'waiting', NULL, NULL, 0, ?)
      `
      ).run(id, guestName, checkIn, checkOut, totalPrice, createdAt);

      const inserted = getBookingRowById(db, id)!;
      return rowToBooking(inserted);
    }

    if (hold) {
      const holdSeconds = getHoldSeconds();
      const expiresMs = Math.round(nowMs + holdSeconds * 1000);
      const expiresIso = new Date(expiresMs).toISOString();

      db.prepare(
        `
        INSERT INTO bookings (
          id, guest_name, check_in, check_out, total_price,
          status, hold_expires_at, hold_expires_at_ms, refund_amount, created_at
        ) VALUES (?, ?, ?, ?, ?, 'held', ?, ?, 0, ?)
      `
      ).run(
        id,
        guestName,
        checkIn,
        checkOut,
        totalPrice,
        expiresIso,
        expiresMs,
        createdAt
      );

      const inserted = getBookingRowById(db, id)!;
      return rowToBooking(inserted);
    }

    db.prepare(
      `
      INSERT INTO bookings (
        id, guest_name, check_in, check_out, total_price,
        status, hold_expires_at, hold_expires_at_ms, refund_amount, created_at
      ) VALUES (?, ?, ?, ?, ?, 'confirmed', NULL, NULL, 0, ?)
    `
    ).run(id, guestName, checkIn, checkOut, totalPrice, createdAt);

    const inserted = getBookingRowById(db, id)!;
    return rowToBooking(inserted);
  });
}

export function confirmBooking(id: string): Booking {
  return withTransaction((db) => {
    const nowMs = Date.now();
    processExpiredHolds(db, nowMs);

    const row = getBookingRowById(db, id);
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
        SET status = 'confirmed', hold_expires_at = NULL, hold_expires_at_ms = NULL
        WHERE id = ?
      `
      ).run(id);

      const updated = getBookingRowById(db, id)!;
      return rowToBooking(updated);
    }

    if (row.status === "expired") {
      throw new ApiError(
        409,
        "This hold has expired and cannot be confirmed."
      );
    }
    if (row.status === "cancelled") {
      throw new ApiError(
        409,
        "A cancelled booking cannot be confirmed."
      );
    }
    throw new ApiError(
      409,
      "A waiting list booking cannot be manually confirmed."
    );
  });
}

export function moveBooking(id: string, body: unknown): Booking {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError(400, "Request body must be a JSON object.");
  }

  const input = body as Record<string, unknown>;

  return withTransaction((db) => {
    const now = new Date();
    const nowMs = now.getTime();
    const todayUtc = getTodayUtc(now);

    const { checkIn, checkOut, nights } = validateStayDates(
      input.checkIn,
      input.checkOut,
      todayUtc
    );

    processExpiredHolds(db, nowMs);

    const row = getBookingRowById(db, id);
    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }

    if (row.status !== "confirmed") {
      throw new ApiError(
        409,
        "Only a confirmed booking can be moved to new dates."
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
      `
      UPDATE bookings
      SET check_in = ?, check_out = ?, total_price = ?
      WHERE id = ?
    `
    ).run(checkIn, checkOut, newTotalPrice, id);

    // Moving dates may have freed previously occupied nights
    promoteWaitlist(db, todayUtc);

    const updated = getBookingRowById(db, id)!;
    return rowToBooking(updated);
  });
}

export function cancelBooking(id: string): Booking {
  return withTransaction((db) => {
    const now = new Date();
    const nowMs = now.getTime();
    const todayUtc = getTodayUtc(now);

    processExpiredHolds(db, nowMs);

    const row = getBookingRowById(db, id);
    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }

    if (row.status === "cancelled") {
      return rowToBooking(row);
    }

    if (row.status === "expired") {
      throw new ApiError(409, "An expired hold cannot be cancelled.");
    }

    let refundAmount = 0;
    const freesNights = row.status === "confirmed" || row.status === "held";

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

    if (freesNights) {
      promoteWaitlist(db, todayUtc);
    }

    const updated = getBookingRowById(db, id)!;
    return rowToBooking(updated);
  });
}
