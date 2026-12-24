import { invalid, isBookingError } from "./errors.ts";

const MAX_BODY_CHARACTERS = 100_000;
const HEADERS = { "Cache-Control": "no-store" };

/** Runs a route and turns every failure into the JSON error the hotel expects. */
export async function respond(work: () => unknown | Promise<unknown>, status = 200): Promise<Response> {
  try {
    return Response.json(await work(), { status, headers: HEADERS });
  } catch (error) {
    if (isBookingError(error)) return errorResponse(error.status, error.message);
    console.error(error);
    return errorResponse(500, "Something went wrong at the front desk. Please try again.");
  }
}

export function errorResponse(status: number, message: string, headers?: HeadersInit): Response {
  return Response.json({ error: message }, { status, headers: { ...HEADERS, ...headers } });
}

export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_BODY_CHARACTERS) throw invalid("That request is too large.");
  try {
    return JSON.parse(text);
  } catch {
    throw invalid("Please send the booking details as valid JSON.");
  }
}
