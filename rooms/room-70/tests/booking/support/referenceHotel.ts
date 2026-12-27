import type { BookingStatus } from "../../../lib/booking/types.ts";
import { HOUR } from "./testHotel.ts";

/** A booking of the reference hotel. Its id is its place in the list. */
export interface ReferenceBooking {
  guestName: string;
  checkIn: string;
  checkOut: string;
  status: BookingStatus;
  holdExpiresAt: number | null;
  refundAmount: number;
}

export type Refusal = "invalid" | "notFound" | "conflict";

/**
 * SPEC.md once more, written as naively as possible and sharing no code with the real system: plain arrays,
 * and a clock that visits every single hour, so each hold is handled when it really runs out.
 * All times in it are whole hours.
 */
export class ReferenceHotel {
  readonly bookings: ReferenceBooking[] = [];
  time: number;

  constructor(time: number) {
    this.time = time;
  }

  advanceTo(time: number): void {
    while (this.time < time) {
      this.time += HOUR;
      this.expireHoldsEndingNow();
    }
  }

  create(guestName: string, checkIn: string, checkOut: string, wish: "book" | "hold" | "waitlist", holdHours: number) {
    if (checkIn < this.today()) return "invalid";
    const isFree = this.isFree(checkIn, checkOut);
    if (!isFree && wish !== "waitlist") return "conflict";
    const status = !isFree ? "waiting" : wish === "hold" ? "held" : "confirmed";
    const holdExpiresAt = status === "held" ? this.time + holdHours * HOUR : null;
    const booking: ReferenceBooking = { guestName, checkIn, checkOut, status, holdExpiresAt, refundAmount: 0 };
    this.bookings.push(booking);
    return booking;
  }

  confirm(index: number): ReferenceBooking | Refusal {
    const booking = this.bookings[index];
    if (!booking) return "notFound";
    if (booking.status === "confirmed") return booking;
    if (booking.status !== "held") return "conflict";
    booking.status = "confirmed";
    booking.holdExpiresAt = null;
    return booking;
  }

  move(index: number, checkIn: string, checkOut: string): ReferenceBooking | Refusal {
    if (checkIn < this.today()) return "invalid";
    const booking = this.bookings[index];
    if (!booking) return "notFound";
    if (booking.status !== "confirmed" || !this.isFree(checkIn, checkOut, booking)) return "conflict";
    booking.checkIn = checkIn;
    booking.checkOut = checkOut;
    this.serveWaitingList();
    return booking;
  }

  cancel(index: number): ReferenceBooking | Refusal {
    const booking = this.bookings[index];
    if (!booking) return "notFound";
    if (booking.status === "cancelled") return booking;
    if (booking.status === "expired") return "conflict";
    if (booking.status === "confirmed") {
      const price = 42_000 * nights(booking.checkIn, booking.checkOut).length;
      const daysLeft = nights(this.today(), booking.checkIn).length;
      booking.refundAmount = daysLeft >= 7 ? price : daysLeft >= 2 ? Math.floor(price / 2) : 0;
    }
    booking.status = "cancelled";
    booking.holdExpiresAt = null;
    this.serveWaitingList();
    return booking;
  }

  private expireHoldsEndingNow(): void {
    const ending = this.bookings.filter((booking) => booking.holdExpiresAt === this.time);
    if (ending.length === 0) return;
    for (const booking of ending) {
      booking.status = "expired";
      booking.holdExpiresAt = null;
    }
    this.serveWaitingList();
  }

  private serveWaitingList(): void {
    for (const booking of this.bookings) {
      if (booking.status !== "waiting" || booking.checkIn < this.today()) continue;
      if (this.isFree(booking.checkIn, booking.checkOut)) booking.status = "confirmed";
    }
  }

  private isFree(checkIn: string, checkOut: string, ignoring?: ReferenceBooking): boolean {
    const wanted = nights(checkIn, checkOut);
    return !this.bookings.some(
      (other) =>
        other !== ignoring &&
        (other.status === "held" || other.status === "confirmed") &&
        nights(other.checkIn, other.checkOut).some((night) => wanted.includes(night)),
    );
  }

  private today(): string {
    return new Date(this.time).toISOString().slice(0, 10);
  }
}

/** Every date from `from` up to, but not including, `to`. Empty if `to` is not later. */
function nights(from: string, to: string): string[] {
  const result: string[] = [];
  const day = new Date(from);
  while (day.toISOString().slice(0, 10) < to) {
    result.push(day.toISOString().slice(0, 10));
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return result;
}
