import { ApiError } from "./errors";

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** Turns thrown errors into the `{ "error": "..." }` body the spec requires. */
export async function handle(work: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: "Something went wrong on our side. Please try again." }, 500);
  }
}

const MAX_BODY_BYTES = 16_384;
/** Past this we hang up rather than read an endless upload. */
const MAX_DRAIN_BYTES = 64 * 1024 * 1024;

/**
 * Reads the request body up front and returns a function that parses it, so the
 * caller decides when a bad body is reported (after "does it exist?").
 */
export async function bodyReader(request: Request): Promise<() => Record<string, unknown>> {
  let text = "";
  let size = 0;
  const reader = request.body?.getReader();
  if (reader) {
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      // An oversized body is thrown away but still read to the end: answering
      // early would reset the connection before the sender saw the 400.
      if (size <= MAX_BODY_BYTES) text += decoder.decode(value, { stream: true });
      else if (size > MAX_DRAIN_BYTES) {
        await reader.cancel();
        break;
      }
    }
    text += decoder.decode();
  }
  return () => {
    if (size > MAX_BODY_BYTES) throw new ApiError(400, "That request is too large.");
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      throw new ApiError(400, "The request body must be valid JSON.");
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new ApiError(400, "The request body must be a JSON object.");
    }
    return value as Record<string, unknown>;
  };
}
