import { resolve } from "node:path";
import { BookingError, invalid, notFound } from "./errors.ts";
import { ROOM } from "./room.ts";
import { BookingStore } from "./store.ts";

const DEFAULT_HOLD_SECONDS = 600;
const MAX_BODY_BYTES = 64 * 1024;

function holdSeconds(): number {
  const text = process.env.HOLD_SECONDS?.trim();
  const seconds = text ? Number(text) : Number.NaN;
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : DEFAULT_HOLD_SECONDS;
}

// Next.js may load this module once per route, so the one open database is kept
// on globalThis. It opens on the first request, never during `next build`.
const shared = globalThis as typeof globalThis & { __bookingStore?: BookingStore };

export function bookings(): BookingStore {
  shared.__bookingStore ??= new BookingStore({
    dataDir: resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "./data"),
    pricePerNight: ROOM.pricePerNight,
    holdSeconds: holdSeconds(),
  });
  return shared.__bookingStore;
}

export function reply(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** Runs a handler and turns refusals into the `{ "error": "..." }` body of SPEC.md. */
export async function answer(work: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof BookingError) return reply({ error: error.message }, error.status);
    console.error("Booking request failed:", error);
    return reply({ error: "Something went wrong at our end. Please try again." }, 500);
  }
}

export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) throw invalid("That request is too long.");
  try {
    return JSON.parse(text);
  } catch {
    throw invalid("The request is not valid JSON.");
  }
}

export { notFound };
