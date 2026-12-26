import { BookingError, invalid } from "./errors";

const MAX_BODY_LENGTH = 100_000;
const HEADERS = { "Cache-Control": "no-store" };

export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_BODY_LENGTH) throw invalid("The request body is too large.");
  try {
    return JSON.parse(text);
  } catch {
    throw invalid("The request body must be valid JSON.");
  }
}

/** Runs a handler and turns refusals into the error body from SPEC.md. */
export async function respond(
  work: () => unknown | Promise<unknown>,
  status = 200,
): Promise<Response> {
  try {
    return Response.json(await work(), { status, headers: HEADERS });
  } catch (error) {
    if (error instanceof BookingError) {
      return Response.json({ error: error.message }, { status: error.status, headers: HEADERS });
    }
    console.error("Booking system failure:", error);
    return Response.json(
      { error: "Something went wrong at the front desk. Please try again." },
      { status: 500, headers: HEADERS },
    );
  }
}
