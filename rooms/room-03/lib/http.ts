import { ApiError } from "./errors";

const headers = { "Cache-Control": "no-store" };

export async function respond(work: () => unknown, status = 200): Promise<Response> {
  try {
    return Response.json(await work(), { status, headers });
  } catch (e) {
    if (e instanceof ApiError) return Response.json({ error: e.message }, { status: e.status, headers });
    console.error(e);
    return Response.json({ error: "Something went wrong at the front desk. Please try again." }, { status: 500, headers });
  }
}

/** undefined when the body is not JSON; validation then answers 400. */
export async function jsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}
