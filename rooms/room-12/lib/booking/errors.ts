export class ApiError extends Error {
  // A plain flag instead of `instanceof`: Next can load this module once per route bundle.
  readonly isApiError = true;

  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

export function isApiError(value: unknown): value is ApiError {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { isApiError?: unknown }).isApiError === true
  );
}
