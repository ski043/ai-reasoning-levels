/** An error whose message is written for the guest. */
export class BookingError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
    this.name = "BookingError";
  }
}

export const invalid = (message: string) => new BookingError(400, message);
export const notFound = (message: string) => new BookingError(404, message);
export const conflict = (message: string) => new BookingError(409, message);
