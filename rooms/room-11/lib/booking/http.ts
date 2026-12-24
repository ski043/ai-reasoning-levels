import { ROOM } from "./config";
import type { Result } from "./service";

const MAX_BODY_BYTES = 20_000;

export function json({ status, body }: Result): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** Runs a booking operation and turns unexpected failures into a JSON 500. */
export function respond(operation: () => Result): Response {
  try {
    return json(operation());
  } catch (error) {
    console.error(error);
    return json({ status: 500, body: { error: "Something went wrong on our side. Please try again." } });
  }
}

/** The parsed JSON body, or `undefined` if it is missing, too large or not JSON. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return undefined;
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export const roomResult = (): Result => ({ status: 200, body: ROOM });
