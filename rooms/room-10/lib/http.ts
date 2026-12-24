import "server-only";
import { ApiError } from "./bookings";

const noStore = { "Cache-Control": "no-store" };

export function respond(run: () => unknown, status = 200): Response {
  try {
    return Response.json(run(), { status, headers: noStore });
  } catch (err) {
    if (err instanceof ApiError) {
      return Response.json({ error: err.message }, { status: err.status, headers: noStore });
    }
    console.error(err);
    return Response.json({ error: "Something went wrong on our side." }, { status: 500, headers: noStore });
  }
}

/** Returns the parsed body, or undefined for malformed or oversized input (which validation rejects). */
export async function readJson(request: Request): Promise<unknown> {
  try {
    const text = await request.text();
    return text.length > 10_000 ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}
