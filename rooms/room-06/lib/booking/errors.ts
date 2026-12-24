/** A refusal the guest should read. `status` is the HTTP status it maps to. */
export class BookingError extends Error {
  readonly status: 400 | 404 | 409;

  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.name = "BookingError";
    this.status = status;
  }
}

export const invalid = (message: string) => new BookingError(400, message);
export const notFound = (message: string) => new BookingError(404, message);
export const conflict = (message: string) => new BookingError(409, message);
