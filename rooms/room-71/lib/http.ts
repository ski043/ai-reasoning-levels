import { ApiError } from "./bookings";

export function respond(fn: () => unknown, status = 200): Response {
  try {
    return Response.json(fn(), { status, headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof ApiError) return Response.json({ error: e.message }, { status: e.status });
    console.error(e);
    return Response.json({ error: "Something went wrong at the front desk. Please try again." }, { status: 500 });
  }
}

export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > 10_000) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // rejected by the validator with a 400
  }
}
