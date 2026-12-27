export class ApiError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

export const invalid = (message: string) => new ApiError(400, message);
export const notFound = () => new ApiError(404, "We could not find that booking.");
export const conflict = (message: string) => new ApiError(409, message);
