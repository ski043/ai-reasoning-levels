export class ApiError extends Error {
  constructor(readonly status: 400 | 404 | 409, message: string) {
    super(message);
  }
}

/** Runs a handler and turns every failure into the JSON error shape of SPEC.md. */
export async function respond(run: () => unknown, status = 200): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json(await run(), { status, headers });
  } catch (error) {
    if (error instanceof ApiError) {
      return Response.json({ error: error.message }, { status: error.status, headers });
    }
    console.error(error);
    return Response.json(
      { error: "Something went wrong at the front desk. Please try again." },
      { status: 500, headers },
    );
  }
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, "The request body must be valid JSON.");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ApiError(400, "The request body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}
