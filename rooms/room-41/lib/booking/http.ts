import { BookingError, isBookingError } from "./types.ts";

const MAX_BODY_BYTES = 64 * 1024;

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function readJson(request: Request): Promise<unknown> {
  let text: string;
  try {
    if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) throw new Error("too large");
    text = await request.text();
    if (text.length > MAX_BODY_BYTES) throw new Error("too large");
  } catch {
    throw new BookingError(400, "The request body could not be read.");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new BookingError(400, "The request body must be valid JSON.");
  }
}

/** Runs a request and turns every refusal into the agreed error body. */
export async function respond(work: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    if (isBookingError(error)) return json({ error: error.message }, error.status);
    console.error("[booking]", error);
    return json({ error: "Something went wrong at the front desk. Please try again." }, 500);
  }
}
