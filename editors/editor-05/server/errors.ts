/** An answer for the client: status and a message people can understand. */
export class HttpError extends Error {
  readonly status: number;
  readonly extra?: Record<string, unknown>;
  constructor(status: number, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const notFound = (what: string): HttpError => new HttpError(404, `This ${what} does not exist. It may have been deleted.`);
