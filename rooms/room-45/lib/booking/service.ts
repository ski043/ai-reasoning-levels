import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getHoldSeconds, ROOM_INFO } from "./config";
import {
  diffDays,
  enumerateNights,
  getTodayUtc,
  parseUtcDate,
  toUtcDateString,
} from "./dates";
import { runTransaction } from "./db";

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

export interface AvailabilityNight {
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
  created_at_ms: number;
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateStayDates(
  checkInRaw: unknown,
  checkOutRaw: unknown,
  todayUtc: string
): { checkIn: string; checkOut: string; nights: number } {
  if (typeof checkInRaw !== "string" || parseUtcDate(checkInRaw) === null) {
    throw new ApiError(
      400,
      "checkIn must be a valid calendar date in YYYY-MM-DD format."
    );
  }
  if (typeof checkOutRaw !== "string" || parseUtcDate(checkOutRaw) === null) {
    throw new ApiError(
      400,
      "checkOut must be a valid calendar date in YYYY-MM-DD format."
    );
  }
  if (checkInRaw < todayUtc) {
    throw new ApiError(
      400,
      `checkIn must be today (${todayUtc}) or a later date.`
    );
  }
  const nights = diffDays(checkInRaw, checkOutRaw);
  if (nights < 1) {
    throw new ApiError(
      400,
      "checkOut must be at least 1 night after checkIn."
    );
  }
  if (nights > 30) {
    throw new ApiError(400, "A stay may be at most 30 nights long.");
  }
  return { checkIn: checkInRaw, checkOut: checkOutRaw, nights };
}

function promoteWaitlist(db: DatabaseSync, todayAtEvent: string): void {
  const waitingRows = db
    .prepare(
      `SELECT seq, id, check_in, check_out
       FROM bookings
       WHERE status = 'waiting'
       ORDER BY seq ASC`
    )
    .all() as Array<{
    seq: number;
    id: string;
    check_in: string;
    check_out: string;
  }>;

  if (waitingRows.length === 0) {
    return;
  }

  const checkConflictStmt = db.prepare(
    `SELECT 1 FROM booked_nights WHERE night >= ? AND night < ? LIMIT 1`
  );
  const confirmStmt = db.prepare(
    `UPDATE bookings
     SET status = 'confirmed', hold_expires_at = NULL, hold_expires_at_ms = NULL
     WHERE id = ?`
  );
  const insertNightStmt = db.prepare(
    `INSERT INTO booked_nights (night, booking_id) VALUES (?, ?)`
  );

  for (const row of waitingRows) {
    if (row.check_in < todayAtEvent) {
      continue;
    }
    const conflict = checkConflictStmt.get(row.check_in, row.check_out);
    if (!conflict) {
      confirmStmt.run(row.id);
      const nights = enumerateNights(row.check_in, row.check_out);
      for (const night of nights) {
        insertNightStmt.run(night, row.id);
      }
    }
  }
}

/**
 * Advances expired holds up to nowMs in exact chronological order of holdExpiresAt.
 * After each distinct expiration instant, the waiting list is promoted immediately,
 * reproducing the exact state as if each hold had been handled at its exact holdExpiresAt.
 */
function advanceTime(db: DatabaseSync, nowMs: number): void {
  const dueHolds = db
    .prepare(
      `SELECT id, hold_expires_at_ms
       FROM bookings
       WHERE status = 'held'
         AND hold_expires_at_ms IS NOT NULL
         AND hold_expires_at_ms <= ?
       ORDER BY hold_expires_at_ms ASC, seq ASC`
    )
    .all(nowMs) as Array<{ id: string; hold_expires_at_ms: number }>;

  if (dueHolds.length === 0) {
    return;
  }

  const expireStmt = db.prepare(
    `UPDATE bookings
     SET status = 'expired', hold_expires_at = NULL, hold_expires_at_ms = NULL
     WHERE id = ?`
  );
  const deleteNightsStmt = db.prepare(
    `DELETE FROM booked_nights WHERE booking_id = ?`
  );

  let i = 0;
  while (i < dueHolds.length) {
    const eventTimeMs = dueHolds[i].hold_expires_at_ms;
    while (
      i < dueHolds.length &&
      dueHolds[i].hold_expires_at_ms === eventTimeMs
    ) {
      const holdId = dueHolds[i].id;
      expireStmt.run(holdId);
      deleteNightsStmt.run(holdId);
      i++;
    }
    const todayAtEvent = toUtcDateString(eventTimeMs);
    promoteWaitlist(db, todayAtEvent);
  }
}

export function getAvailability(
  fromRaw: string | null,
  toRaw: string | null,
  nowMs: number = Date.now(),
  overrideDataDir?: string
): { nights: AvailabilityNight[] } {
  if (!fromRaw || parseUtcDate(fromRaw) === null) {
    throw new ApiError(
      400,
      "Query parameter 'from' must be a valid calendar date in YYYY-MM-DD format."
    );
  }
  if (!toRaw || parseUtcDate(toRaw) === null) {
    throw new ApiError(
      400,
      "Query parameter 'to' must be a valid calendar date in YYYY-MM-DD format."
    );
  }
  const span = diffDays(fromRaw, toRaw);
  if (span < 0) {
    throw new ApiError(
      400,
      "Query parameter 'to' must not be earlier than 'from'."
    );
  }
  if (span > 3660) {
    throw new ApiError(400, "Requested date range cannot exceed 10 years.");
  }

  return runTransaction((db) => {
    advanceTime(db, nowMs);

    const occupiedRows = db
      .prepare(
        `SELECT night FROM booked_nights WHERE night >= ? AND night < ?`
      )
      .all(fromRaw, toRaw) as Array<{ night: string }>;

    const occupied = new Set(occupiedRows.map((r) => r.night));
    const dates = enumerateNights(fromRaw, toRaw);
    return {
      nights: dates.map((date) => ({
        date,
        available: !occupied.has(date),
      })),
    };
  }, overrideDataDir);
}

export function listBookings(
  nowMs: number = Date.now(),
  overrideDataDir?: string
): { bookings: Booking[] } {
  return runTransaction((db) => {
    advanceTime(db, nowMs);
    const rows = db
      .prepare(`SELECT * FROM bookings ORDER BY seq ASC`)
      .all() as unknown as BookingRow[];
    return { bookings: rows.map(rowToBooking) };
  }, overrideDataDir);
}

export function getBookingById(
  id: string,
  nowMs: number = Date.now(),
  overrideDataDir?: string
): Booking {
  return runTransaction((db) => {
    advanceTime(db, nowMs);
    const row = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow | undefined;
    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }
    return rowToBooking(row);
  }, overrideDataDir);
}

export function createBooking(
  body: unknown,
  nowMs: number = Date.now(),
  overrideDataDir?: string
): Booking {
  if (!isPlainObject(body)) {
    throw new ApiError(400, "Request body must be a JSON object.");
  }

  if (typeof body.guestName !== "string") {
    throw new ApiError(400, "guestName must be a string.");
  }
  const guestName = body.guestName.trim();
  if (guestName.length < 1 || guestName.length > 100) {
    throw new ApiError(
      400,
      "guestName must be between 1 and 100 characters, not counting spaces at either end."
    );
  }

  if (body.hold !== undefined && typeof body.hold !== "boolean") {
    throw new ApiError(400, "hold must be a boolean if provided.");
  }
  if (body.waitlist !== undefined && typeof body.waitlist !== "boolean") {
    throw new ApiError(400, "waitlist must be a boolean if provided.");
  }

  const hold = body.hold ?? false;
  const waitlist = body.waitlist ?? false;

  if (hold && waitlist) {
    throw new ApiError(
      400,
      "hold and waitlist cannot both be true on the same request."
    );
  }

  const todayUtc = getTodayUtc(nowMs);
  const { checkIn, checkOut, nights } = validateStayDates(
    body.checkIn,
    body.checkOut,
    todayUtc
  );

  const totalPrice = nights * ROOM_INFO.pricePerNight;

  return runTransaction((db) => {
    advanceTime(db, nowMs);

    const conflict = db
      .prepare(
        `SELECT 1 FROM booked_nights WHERE night >= ? AND night < ? LIMIT 1`
      )
      .get(checkIn, checkOut);

    const allAvailable = !conflict;

    if (!allAvailable && !waitlist) {
      throw new ApiError(
        409,
        "One or more of the requested nights are not available."
      );
    }

    const id = `bk_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    let status: BookingStatus;
    let holdExpiresAt: string | null = null;
    let holdExpiresAtMs: number | null = null;

    if (allAvailable) {
      if (hold) {
        status = "held";
        const holdSeconds = getHoldSeconds();
        holdExpiresAtMs = nowMs + Math.round(holdSeconds * 1000);
        holdExpiresAt = new Date(holdExpiresAtMs).toISOString();
      } else {
        status = "confirmed";
      }
    } else {
      status = "waiting";
    }

    db.prepare(
      `INSERT INTO bookings (
        id, guest_name, check_in, check_out, total_price,
        status, hold_expires_at, hold_expires_at_ms, refund_amount, created_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(
      id,
      guestName,
      checkIn,
      checkOut,
      totalPrice,
      status,
      holdExpiresAt,
      holdExpiresAtMs,
      nowMs
    );

    if (status === "held" || status === "confirmed") {
      const insertNightStmt = db.prepare(
        `INSERT INTO booked_nights (night, booking_id) VALUES (?, ?)`
      );
      for (const night of enumerateNights(checkIn, checkOut)) {
        insertNightStmt.run(night, id);
      }
    }

    const created = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow;
    return rowToBooking(created);
  }, overrideDataDir);
}

export function confirmBooking(
  id: string,
  nowMs: number = Date.now(),
  overrideDataDir?: string
): Booking {
  return runTransaction((db) => {
    advanceTime(db, nowMs);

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
  }, overrideDataDir);
}

export function moveBooking(
  id: string,
  body: unknown,
  nowMs: number = Date.now(),
  overrideDataDir?: string
): Booking {
  if (!isPlainObject(body)) {
    throw new ApiError(400, "Request body must be a JSON object.");
  }

  const todayUtc = getTodayUtc(nowMs);
  const { checkIn, checkOut, nights } = validateStayDates(
    body.checkIn,
    body.checkOut,
    todayUtc
  );
  const newTotalPrice = nights * ROOM_INFO.pricePerNight;

  return runTransaction((db) => {
    advanceTime(db, nowMs);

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

    const conflict = db
      .prepare(
        `SELECT 1 FROM booked_nights
         WHERE night >= ? AND night < ? AND booking_id != ?
         LIMIT 1`
      )
      .get(checkIn, checkOut, id);

    if (conflict) {
      throw new ApiError(
        409,
        "One or more of the requested new nights are already taken by another booking."
      );
    }

    db.prepare(`DELETE FROM booked_nights WHERE booking_id = ?`).run(id);
    const insertNightStmt = db.prepare(
      `INSERT INTO booked_nights (night, booking_id) VALUES (?, ?)`
    );
    for (const night of enumerateNights(checkIn, checkOut)) {
      insertNightStmt.run(night, id);
    }

    db.prepare(
      `UPDATE bookings
       SET check_in = ?, check_out = ?, total_price = ?
       WHERE id = ?`
    ).run(checkIn, checkOut, newTotalPrice, id);

    // Old nights that are no longer occupied may now fulfill waiting bookings immediately.
    promoteWaitlist(db, todayUtc);

    const updated = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow;
    return rowToBooking(updated);
  }, overrideDataDir);
}

export function cancelBooking(
  id: string,
  nowMs: number = Date.now(),
  overrideDataDir?: string
): Booking {
  const todayUtc = getTodayUtc(nowMs);

  return runTransaction((db) => {
    advanceTime(db, nowMs);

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
      db.prepare(`DELETE FROM booked_nights WHERE booking_id = ?`).run(id);
      promoteWaitlist(db, todayUtc);
    }

    const updated = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id) as unknown as BookingRow;
    return rowToBooking(updated);
  }, overrideDataDir);
}
