import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  dayNumToDateString,
  getTodayUtc,
  getTodayUtcDayNum,
  parseDateString,
} from "./dates";
import { getDb, runInImmediateTransaction } from "./db";
import { ROOM_DETAILS } from "./room-config";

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

function getHoldSeconds(): number {
  const raw = process.env.HOLD_SECONDS;
  if (raw === undefined || raw.trim() === "") {
    return 600;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 600;
  }
  return parsed;
}

function hasBlockingOverlap(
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

/**
 * Promotes eligible waiting bookings in strict FIFO creation order (oldest first).
 * A waiting booking whose checkIn is before todayUtc is never confirmed.
 * Must be called inside an active IMMEDIATE transaction.
 */
function promoteWaitlist(db: DatabaseSync, todayUtc: string): void {
  const waitingRows = db
    .prepare(
      `SELECT id, check_in, check_out
       FROM bookings
       WHERE status = 'waiting'
       ORDER BY seq ASC`
    )
    .all();

  if (waitingRows.length === 0) {
    return;
  }

  const confirmStmt = db.prepare(
    `UPDATE bookings
     SET status = 'confirmed', hold_expires_at = NULL, hold_expires_at_ms = NULL
     WHERE id = ? AND status = 'waiting'`
  );

  for (const row of waitingRows) {
    const id = row.id as string;
    const checkIn = row.check_in as string;
    const checkOut = row.check_out as string;

    if (checkIn < todayUtc) {
      continue;
    }

    if (!hasBlockingOverlap(db, checkIn, checkOut)) {
      confirmStmt.run(id);
    }
  }
}

/**
 * Reconciles all holds whose holdExpiresAt <= nowMs in exact chronological order.
 * If multiple holds expired at different timestamps (even while the app was offline),
 * each distinct timestamp is processed separately with immediate waitlist promotion
 * using the UTC date at that exact expiration timestamp.
 * Must be called inside an active IMMEDIATE transaction.
 */
function reconcileExpiredHoldsInTx(db: DatabaseSync, nowMs: number): void {
  const dueHolds = db
    .prepare(
      `SELECT id, hold_expires_at_ms
       FROM bookings
       WHERE status = 'held' AND hold_expires_at_ms <= ?
       ORDER BY hold_expires_at_ms ASC, seq ASC`
    )
    .all(nowMs);

  if (dueHolds.length === 0) {
    return;
  }

  const expireStmt = db.prepare(
    `UPDATE bookings
     SET status = 'expired', hold_expires_at = NULL, hold_expires_at_ms = NULL
     WHERE id = ? AND status = 'held'`
  );

  let idx = 0;
  while (idx < dueHolds.length) {
    const eventTimeMs = Number(dueHolds[idx].hold_expires_at_ms);

    while (
      idx < dueHolds.length &&
      Number(dueHolds[idx].hold_expires_at_ms) === eventTimeMs
    ) {
      expireStmt.run(dueHolds[idx].id as string);
      idx++;
    }

    const eventTodayUtc = getTodayUtc(eventTimeMs);
    promoteWaitlist(db, eventTodayUtc);
  }
}

function ensureReconciledForRead(explicitNowMs?: number): DatabaseSync {
  const nowMs = explicitNowMs ?? Date.now();
  const db = getDb();
  const due = db
    .prepare(
      `SELECT 1 FROM bookings
       WHERE status = 'held' AND hold_expires_at_ms <= ?
       LIMIT 1`
    )
    .get(nowMs);

  if (due !== undefined) {
    runInImmediateTransaction((txDb) => {
      reconcileExpiredHoldsInTx(txDb, explicitNowMs ?? Date.now());
    });
  }

  return getDb();
}

function validateStayDates(
  checkInRaw: unknown,
  checkOutRaw: unknown,
  todayUtc: string
): { checkIn: string; checkOut: string; nights: number } {
  const parsedIn = parseDateString(checkInRaw);
  if (!parsedIn) {
    throw new ApiError(
      400,
      "checkIn must be a valid calendar date in YYYY-MM-DD format."
    );
  }

  const parsedOut = parseDateString(checkOutRaw);
  if (!parsedOut) {
    throw new ApiError(
      400,
      "checkOut must be a valid calendar date in YYYY-MM-DD format."
    );
  }

  if (parsedIn.date < todayUtc) {
    throw new ApiError(400, "checkIn must be today or a future UTC date.");
  }

  const nights = parsedOut.dayNum - parsedIn.dayNum;
  if (nights < 1) {
    throw new ApiError(
      400,
      "checkOut must be at least 1 night after checkIn."
    );
  }
  if (nights > 30) {
    throw new ApiError(400, "A stay cannot exceed 30 nights.");
  }

  return {
    checkIn: parsedIn.date,
    checkOut: parsedOut.date,
    nights,
  };
}

export function getAvailability(
  fromRaw: string | null,
  toRaw: string | null,
  explicitNowMs?: number
): { nights: AvailabilityNight[] } {
  const parsedFrom = parseDateString(fromRaw);
  if (!parsedFrom) {
    throw new ApiError(
      400,
      "Query parameter 'from' must be a valid calendar date in YYYY-MM-DD format."
    );
  }

  const parsedTo = parseDateString(toRaw);
  if (!parsedTo) {
    throw new ApiError(
      400,
      "Query parameter 'to' must be a valid calendar date in YYYY-MM-DD format."
    );
  }

  const span = parsedTo.dayNum - parsedFrom.dayNum;
  if (span < 0) {
    throw new ApiError(400, "Query parameter 'to' must not be before 'from'.");
  }
  if (span > 3660) {
    throw new ApiError(
      400,
      "Availability range cannot exceed 3660 nights in a single query."
    );
  }

  const db = ensureReconciledForRead(explicitNowMs);
  if (span === 0) {
    return { nights: [] };
  }

  const activeRows = db
    .prepare(
      `SELECT check_in, check_out
       FROM bookings
       WHERE status IN ('held', 'confirmed')
         AND check_in < ?
         AND check_out > ?`
    )
    .all(parsedTo.date, parsedFrom.date);

  const occupiedDayNums = new Set<number>();
  for (const row of activeRows) {
    const start = parseDateString(row.check_in);
    const end = parseDateString(row.check_out);
    if (!start || !end) continue;
    const clampedStart = Math.max(start.dayNum, parsedFrom.dayNum);
    const clampedEnd = Math.min(end.dayNum, parsedTo.dayNum);
    for (let d = clampedStart; d < clampedEnd; d++) {
      occupiedDayNums.add(d);
    }
  }

  const nights: AvailabilityNight[] = [];
  for (let d = parsedFrom.dayNum; d < parsedTo.dayNum; d++) {
    nights.push({
      date: dayNumToDateString(d),
      available: !occupiedDayNums.has(d),
    });
  }

  return { nights };
}

export function listBookings(explicitNowMs?: number): {
  bookings: Booking[];
} {
  const db = ensureReconciledForRead(explicitNowMs);
  const rows = db
    .prepare(`SELECT * FROM bookings ORDER BY seq ASC`)
    .all();
  return {
    bookings: rows.map(rowToBooking),
  };
}

export function getBookingById(
  id: string,
  explicitNowMs?: number
): Booking {
  const db = ensureReconciledForRead(explicitNowMs);
  const row = db
    .prepare(`SELECT * FROM bookings WHERE id = ?`)
    .get(id);
  if (!row) {
    throw new ApiError(404, "Booking not found.");
  }
  return rowToBooking(row);
}

export function createBooking(
  rawBody: unknown,
  explicitNowMs?: number
): Booking {
  if (rawBody === null || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    throw new ApiError(400, "Request body must be a JSON object.");
  }

  const body = rawBody as Record<string, unknown>;

  if (typeof body.guestName !== "string") {
    throw new ApiError(400, "guestName must be a string.");
  }
  const guestName = body.guestName.trim();
  if (guestName.length < 1 || guestName.length > 100) {
    throw new ApiError(
      400,
      "guestName must be between 1 and 100 characters, excluding leading and trailing spaces."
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
    throw new ApiError(
      400,
      "hold and waitlist cannot both be true on the same request."
    );
  }

  return runInImmediateTransaction((db) => {
    const nowMs = explicitNowMs ?? Date.now();
    const todayUtc = getTodayUtc(nowMs);
    const { checkIn, checkOut, nights } = validateStayDates(
      body.checkIn,
      body.checkOut,
      todayUtc
    );

    const totalPrice = nights * ROOM_DETAILS.pricePerNight;

    reconcileExpiredHoldsInTx(db, nowMs);

    const occupied = hasBlockingOverlap(db, checkIn, checkOut);

    let status: BookingStatus;
    let holdExpiresAt: string | null = null;
    let holdExpiresAtMs: number | null = null;

    if (!occupied) {
      if (hold) {
        status = "held";
        const expiresMs = Math.round(nowMs + getHoldSeconds() * 1000);
        holdExpiresAtMs = expiresMs;
        holdExpiresAt = new Date(expiresMs).toISOString();
      } else {
        status = "confirmed";
      }
    } else if (waitlist) {
      status = "waiting";
    } else {
      throw new ApiError(
        409,
        "One or more of the requested nights are not available."
      );
    }

    const id = crypto.randomUUID();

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

    const inserted = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id);
    return rowToBooking(inserted!);
  });
}

export function confirmBooking(
  id: string,
  explicitNowMs?: number
): Booking {
  return runInImmediateTransaction((db) => {
    const nowMs = explicitNowMs ?? Date.now();
    reconcileExpiredHoldsInTx(db, nowMs);

    const row = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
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
       SET status = 'confirmed', hold_expires_at = NULL, hold_expires_at_ms = NULL
       WHERE id = ?`
    ).run(id);

    const updated = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id);
    return rowToBooking(updated!);
  });
}

export function moveBooking(
  id: string,
  rawBody: unknown,
  explicitNowMs?: number
): Booking {
  if (rawBody === null || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    throw new ApiError(400, "Request body must be a JSON object.");
  }

  const body = rawBody as Record<string, unknown>;

  return runInImmediateTransaction((db) => {
    const nowMs = explicitNowMs ?? Date.now();
    const todayUtc = getTodayUtc(nowMs);
    const { checkIn, checkOut, nights } = validateStayDates(
      body.checkIn,
      body.checkOut,
      todayUtc
    );

    const newTotalPrice = nights * ROOM_DETAILS.pricePerNight;

    reconcileExpiredHoldsInTx(db, nowMs);

    const row = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id);
    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }

    const booking = rowToBooking(row);

    if (booking.status !== "confirmed") {
      throw new ApiError(
        409,
        `Only confirmed bookings can be moved; current status is '${booking.status}'.`
      );
    }

    if (hasBlockingOverlap(db, checkIn, checkOut, id)) {
      throw new ApiError(
        409,
        "Another booking already occupies one or more of the requested nights."
      );
    }

    db.prepare(
      `UPDATE bookings
       SET check_in = ?, check_out = ?, total_price = ?
       WHERE id = ?`
    ).run(checkIn, checkOut, newTotalPrice, id);

    promoteWaitlist(db, todayUtc);

    const updated = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id);
    return rowToBooking(updated!);
  });
}

export function cancelBooking(
  id: string,
  explicitNowMs?: number
): Booking {
  return runInImmediateTransaction((db) => {
    const nowMs = explicitNowMs ?? Date.now();
    const todayDayNum = getTodayUtcDayNum(nowMs);
    const todayUtc = getTodayUtc(nowMs);

    reconcileExpiredHoldsInTx(db, nowMs);

    const row = db
      .prepare(`SELECT * FROM bookings WHERE id = ?`)
      .get(id);
    if (!row) {
      throw new ApiError(404, "Booking not found.");
    }

    const booking = rowToBooking(row);

    if (booking.status === "cancelled") {
      return booking;
    }

    if (booking.status === "expired") {
      throw new ApiError(409, "An expired hold cannot be cancelled.");
    }

    let refundAmount = 0;
    if (booking.status === "confirmed") {
      const checkInParsed = parseDateString(booking.checkIn)!;
      const daysUntilCheckIn = checkInParsed.dayNum - todayDayNum;
      if (daysUntilCheckIn >= 7) {
        refundAmount = booking.totalPrice;
      } else if (daysUntilCheckIn >= 2) {
        refundAmount = Math.floor(booking.totalPrice / 2);
      } else {
        refundAmount = 0;
      }
    }

    const freedNights =
      booking.status === "confirmed" || booking.status === "held";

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
      .get(id);
    return rowToBooking(updated!);
  });
}
