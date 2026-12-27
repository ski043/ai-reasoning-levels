import { BookingError, type BookingErrorKind } from "./errors.ts";

/** Far more than any booking needs. Named in README.md, because SPEC.md knows no limit. */
const MAX_BODY_BYTES = 1024 * 1024;

const NO_STORE = { "Cache-Control": "no-store" };

const STATUS_OF_ERROR: Record<BookingErrorKind, number> = { invalid: 400, notFound: 404, conflict: 409 };

/** Answers with the result of `work` as JSON, or with a JSON error that a guest can understand. */
export async function respond(status: number, work: () => unknown): Promise<Response> {
  try {
    return json(status, await work());
  } catch (error) {
    if (error instanceof BookingError) return refuse(error);
    console.error("The booking API failed:", error);
    return json(500, { error: "Something went wrong at the front desk. Please try again in a moment." });
  }
}

export async function readJsonBody(request: Request): Promise<unknown> {
  const bytes = await readLimitedBody(request);
  try {
    // "fatal" refuses broken UTF-8 instead of quietly replacing parts of a guest's name.
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new BookingError("invalid", "We could not read your request. It must be valid JSON.");
  }
}

/**
 * Handlers that a route exports for the methods it does not have, plus OPTIONS. Without them Next would answer
 * with an empty body. HEAD needs none: Next answers it with the GET handler.
 */
export function refuseMethods(allowed: readonly string[]) {
  const allow = [...allowed, "OPTIONS"].join(", ");
  const refuseMethod = async () =>
    json(405, { error: `This address does not work that way. It understands: ${allow}.` }, { Allow: allow });
  const describe = async () => new Response(null, { status: 204, headers: { Allow: allow, ...NO_STORE } });
  return {
    GET: refuseMethod,
    POST: refuseMethod,
    PUT: refuseMethod,
    PATCH: refuseMethod,
    DELETE: refuseMethod,
    OPTIONS: describe,
  };
}

/** For an address under /api that does not exist. */
export function notFound(): Promise<Response> {
  return respond(404, () => ({ error: "There is nothing at this address. The booking API starts at /api/bookings." }));
}

export function refuse({ kind, message }: BookingError): Response {
  return json(STATUS_OF_ERROR[kind], { error: message });
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

async function readLimitedBody(request: Request): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    const reader = request.body?.getReader();
    for (let part = await reader?.read(); part?.value; part = await reader?.read()) {
      size += part.value.byteLength;
      // The rest of an oversized body is read but dropped, because some clients only listen once they have sent it.
      if (size <= MAX_BODY_BYTES) chunks.push(part.value);
    }
  } catch {
    throw new BookingError("invalid", "Your request did not arrive completely. Please try again.");
  }
  if (size > MAX_BODY_BYTES) throw new BookingError("invalid", "Your request is too long for our front desk. Please send only the booking details.");
  return Buffer.concat(chunks);
}
