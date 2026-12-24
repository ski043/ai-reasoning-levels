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

export interface Night {
  date: string;
  available: boolean;
}

export interface RoomInfo {
  name: string;
  description: string;
  pricePerNight: number;
}

export interface Stay {
  checkIn: string;
  checkOut: string;
}

export interface NewBooking extends Stay {
  guestName: string;
  hold: boolean;
  waitlist: boolean;
}

/** A request the guest got wrong, with a message the guest can understand. */
export class BookingError extends Error {
  readonly status: 400 | 404 | 409;
  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.name = "BookingError";
    this.status = status;
  }
}

/**
 * Next.js can load this module more than once in a process (startup and routes
 * are separate bundles), so `instanceof` would miss errors from the other copy.
 */
export function isBookingError(error: unknown): error is BookingError {
  return error instanceof Error && error.name === "BookingError";
}
