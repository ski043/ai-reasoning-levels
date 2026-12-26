import { BookingError } from "./bookings";

const MAX_BODY = 64 * 1024;

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

/** Runs a handler and turns refusals into the error body from SPEC.md. */
export async function respond(work: () => unknown, status = 200): Promise<Response> {
  try {
    return json(await work(), status);
  } catch (error) {
    if (error instanceof BookingError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: "Something went wrong at the front desk. Please try again." }, 500);
  }
}

/** Reads the body now, but reports a bad one only when the returned function is called. */
export async function readBody(request: Request): Promise<() => Record<string, unknown>> {
  const text = await request.text();
  return () => {
    let value: unknown;
    try {
      if (text.length <= MAX_BODY) value = JSON.parse(text);
    } catch {
      // Falls through to the error below.
    }
    if (typeof value !== "object" || value === null || Array.isArray(value))
      throw new BookingError(400, "The request body must be a JSON object.");
    return value as Record<string, unknown>;
  };
}
