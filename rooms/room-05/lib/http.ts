import { BookingError } from "./store";

const headers = { "Cache-Control": "no-store" };

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers });
}

/** Turns anything thrown by the booking system into a clear JSON error. */
export async function answer(work: () => unknown, status = 200): Promise<Response> {
  try {
    return json(await work(), status);
  } catch (error) {
    if (error instanceof BookingError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: "Something went wrong at the front desk. Please try again." }, 500);
  }
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new BookingError(400, "The request body is not valid JSON.");
  }
}
