import { BookingError, isBookingError } from "./store.ts";

/** A booking request is well under 1 KB, even with a name full of emoji. */
const MAX_BODY_LENGTH = 100_000;

const NO_STORE = { "Cache-Control": "no-store" };

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: NO_STORE });
}

/** Turns whatever goes wrong into the hotel's error format. */
export async function answer(work: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    if (isBookingError(error)) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: "Something went wrong on our side. Please try again." }, 500);
  }
}

export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_BODY_LENGTH) {
    throw new BookingError(400, "That request is too long.");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new BookingError(400, "Please send the booking details as valid JSON.");
  }
}
