import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { BookingSystem } from "../../../lib/booking/bookingSystem.ts";
import { openDatabase } from "../../../lib/booking/database.ts";
import { BookingError, type BookingErrorKind } from "../../../lib/booking/errors.ts";
import type { Booking } from "../../../lib/booking/types.ts";

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** A booking system with a clock that only moves when a test moves it. */
export class TestHotel {
  readonly database: DatabaseSync;
  readonly bookings: BookingSystem;
  time: number;
  holdSeconds = 600;

  constructor(startTime = "2027-03-01T12:00:00.000Z", databaseFile = ":memory:") {
    this.time = Date.parse(startTime);
    this.database = openDatabase(databaseFile);
    this.bookings = new BookingSystem({
      database: this.database,
      now: () => this.time,
      holdSeconds: () => this.holdSeconds,
    });
  }

  setTime(time: string): void {
    this.time = Date.parse(time);
  }

  book(guestName: string, checkIn: string, checkOut: string, extra: Record<string, unknown> = {}): Booking {
    return this.bookings.create({ guestName, checkIn, checkOut, ...extra });
  }

  hold(guestName: string, checkIn: string, checkOut: string, seconds = this.holdSeconds): Booking {
    const usualSeconds = this.holdSeconds;
    this.holdSeconds = seconds;
    try {
      return this.book(guestName, checkIn, checkOut, { hold: true });
    } finally {
      this.holdSeconds = usualSeconds;
    }
  }

  wait(guestName: string, checkIn: string, checkOut: string): Booking {
    return this.book(guestName, checkIn, checkOut, { waitlist: true });
  }

  /** "Ada: confirmed, Bob: waiting" */
  summary(): string {
    return this.bookings
      .list()
      .map((booking) => `${booking.guestName}: ${booking.status}`)
      .join(", ");
  }
}

/** For assert.throws: a refusal of this kind whose message fits. */
export function refusal(kind: BookingErrorKind, message = /./) {
  return (error: unknown): true => {
    assert.ok(error instanceof BookingError, String(error));
    assert.equal(error.kind, kind, error.message);
    assert.match(error.message, message);
    return true;
  };
}
