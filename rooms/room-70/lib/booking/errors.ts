export type BookingErrorKind = "invalid" | "notFound" | "conflict";

/** A request that has to be refused. The message is written for the guest. */
export class BookingError extends Error {
  readonly kind: BookingErrorKind;

  constructor(kind: BookingErrorKind, message: string) {
    super(message);
    this.name = "BookingError";
    this.kind = kind;
  }
}

export function bookingNotFound(): BookingError {
  return new BookingError("notFound", "We cannot find this booking. Please check the booking number.");
}
