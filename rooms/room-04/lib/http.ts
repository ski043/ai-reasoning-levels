import { BookingError } from "./bookings";

/** Turns a handler's result, or anything it throws, into the JSON SPEC.md asks for. */
export async function respond(work: () => unknown | Promise<unknown>, status = 200): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json(await work(), { status, headers });
  } catch (error) {
    if (error instanceof BookingError)
      return Response.json({ error: error.message }, { status: error.status, headers });
    console.error(error);
    return Response.json({ error: "The ledger could not be opened. Please try again." }, { status: 500, headers });
  }
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return JSON.parse(await request.text());
  } catch {
    throw new BookingError(400, "The request body must be valid JSON.");
  }
}
