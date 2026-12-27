const REFUSAL = Symbol.for("paperweight.refusal");

type Status = 400 | 404 | 405 | 409;

/** A request the desk turns down, with a message the guest can understand. */
export class Refusal extends Error {
  readonly [REFUSAL] = true;
  readonly status: Status;

  constructor(status: Status, message: string) {
    super(message);
    this.name = "Refusal";
    this.status = status;
  }
}

/**
 * Next.js bundles this file into the server start-up and into the routes separately,
 * so there can be several `Refusal` classes at once and `instanceof` is not enough.
 */
export function isRefusal(error: unknown): error is Refusal {
  return error instanceof Error && REFUSAL in error;
}
