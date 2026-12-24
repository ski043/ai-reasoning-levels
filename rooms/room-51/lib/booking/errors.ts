type GuestErrorStatus = 400 | 404 | 409;

/** Set on every BookingError. A registered symbol is the same in every bundle. */
const BRAND = Symbol.for("room-51.booking-error");

/** A problem the guest caused and can understand. Anything else is a bug and becomes a 500. */
export class BookingError extends Error {
  readonly status: GuestErrorStatus;
  readonly [BRAND] = true;

  constructor(status: GuestErrorStatus, message: string) {
    super(message);
    this.name = "BookingError";
    this.status = status;
  }
}

/**
 * Use this instead of `instanceof`: Next.js gives each route its own copy of the class,
 * while the store that throws it is shared by all of them.
 */
export function isBookingError(error: unknown): error is BookingError {
  return typeof error === "object" && error !== null && BRAND in error;
}

export const invalid = (message: string) => new BookingError(400, message);
export const notFound = (message = "We could not find that booking.") => new BookingError(404, message);
export const conflict = (message: string) => new BookingError(409, message);
