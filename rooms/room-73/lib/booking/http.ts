import { ApiError } from "./errors";

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** Turns refusals into the error body the hotel expects. */
export async function respond(run: () => unknown | Promise<unknown>, status = 200): Promise<Response> {
  try {
    return json(await run(), status);
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: "Something went wrong at the front desk. Please try again." }, 500);
  }
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return JSON.parse(await request.text());
  } catch {
    throw new ApiError(400, "The request body must be valid JSON.");
  }
}
