/** An error whose message is safe and meaningful to show to a guest. */
export class BookingError extends Error {
  readonly status: 400 | 404 | 409;

  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.name = "BookingError";
    this.status = status;
  }
}
