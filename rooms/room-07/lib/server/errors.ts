/** A refusal the guest should read. Anything else that throws is our fault, not theirs. */
export class BookingError extends Error {
  readonly status: 400 | 404 | 409;

  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.name = "BookingError";
    this.status = status;
  }
}

/**
 * Next.js bundles every route on its own, so the shared store can throw a different copy of
 * this class than the one a route knows. The name is the same in all of them.
 */
export function isBookingError(error: unknown): error is BookingError {
  return error instanceof Error && error.name === "BookingError";
}

export const invalid = (message: string) => new BookingError(400, message);
export const notFound = (message: string) => new BookingError(404, message);
export const conflict = (message: string) => new BookingError(409, message);
