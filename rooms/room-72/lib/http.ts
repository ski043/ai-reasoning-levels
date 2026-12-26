import "server-only";
import { ApiError } from "./bookings";

const headers = { "Cache-Control": "no-store" };

export async function respond(work: () => unknown | Promise<unknown>, status = 200): Promise<Response> {
  try {
    return Response.json(await work(), { status, headers });
  } catch (error) {
    if (error instanceof ApiError) return Response.json({ error: error.message }, { status: error.status, headers });
    console.error(error);
    return Response.json({ error: "Something went wrong at the front desk. Please try again." }, { status: 500, headers });
  }
}

/** Returns a reader that yields the JSON object in the body, or throws a 400. */
export async function jsonBody(request: Request): Promise<() => Record<string, unknown>> {
  const text = await request.text();
  return () => {
    if (text.length > 10_000) throw new ApiError(400, "That request is too large.");
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      throw new ApiError(400, "The request must be valid JSON.");
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new ApiError(400, "The request must be a JSON object.");
    }
    return value as Record<string, unknown>;
  };
}
