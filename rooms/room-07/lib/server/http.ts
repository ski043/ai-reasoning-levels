import { invalid, isBookingError } from "./errors.ts";

const MAX_BODY_BYTES = 64 * 1024;

const HEADERS = { "Cache-Control": "no-store" };

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: HEADERS });
}

/** Runs a request and turns every failure into `{ "error": "…" }`. */
export async function respond(work: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    if (isBookingError(error)) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: "Something went wrong on our side. Please try again." }, 500);
  }
}

/** Reads a JSON body without trusting its size or its content type. */
export async function readJson(request: Request): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > MAX_BODY_BYTES) throw invalid("The request body is too large.");
      chunks.push(chunk);
    }
  }
  if (size === 0) throw invalid("Please send a JSON body.");
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw invalid("The request body is not valid JSON.");
  }
}
