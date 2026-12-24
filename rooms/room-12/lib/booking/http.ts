import { ApiError, isApiError } from "./errors";

const MAX_BODY_CHARS = 1_000_000;

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function respond(work: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    if (isApiError(error)) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: "Something went wrong on our side. Please try again." }, 500);
  }
}

export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) {
    throw new ApiError(400, "That request is too large.");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "The request body is not valid JSON.");
  }
}
