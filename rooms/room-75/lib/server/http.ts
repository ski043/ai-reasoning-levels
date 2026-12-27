import { ApiError } from "./errors";

const MAX_BODY_CHARS = 20_000;

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) {
    throw new ApiError(400, "That request is too large.");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "The request body must be valid JSON.");
  }
}

/** Runs a handler and turns every failure into `{ error }`. */
export async function respond(handler: () => unknown, status = 200): Promise<Response> {
  try {
    return json(await handler(), status);
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: "Something went wrong at the front desk. Please try again." }, 500);
  }
}
