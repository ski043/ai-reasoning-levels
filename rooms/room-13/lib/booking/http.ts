import type { Outcome } from "./service";

const MAX_BODY_CHARACTERS = 64 * 1024;
const HEADERS = { "Cache-Control": "no-store" };

export function errorResponse(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: HEADERS });
}

export function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: HEADERS });
}

/** Runs a booking operation and turns its outcome into a response. */
export function respond<T>(operation: () => Outcome<T>): Response {
  try {
    const outcome = operation();
    return outcome.ok
      ? jsonResponse(outcome.body, outcome.status)
      : errorResponse(outcome.status, outcome.error);
  } catch (error) {
    console.error(error);
    return errorResponse(500, "The front desk could not complete that just now. Please try again.");
  }
}

/**
 * The parsed JSON body, or `undefined` if it is missing, malformed or oversized.
 * The booking operations reject `undefined` with a 400.
 */
export async function readBody(request: Request): Promise<unknown> {
  try {
    const text = await request.text();
    return text.length > MAX_BODY_CHARACTERS ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}
