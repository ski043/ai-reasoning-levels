/** An error the guest should see, with the HTTP status it is sent with. */
export class GuestError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

export const invalid = (message: string) => new GuestError(400, message);
export const notFound = (message: string) => new GuestError(404, message);
export const conflict = (message: string) => new GuestError(409, message);
