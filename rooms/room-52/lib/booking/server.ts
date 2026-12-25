import { resolve } from "node:path";
import { ApiError, BookingStore } from "./store";
import { ROOM } from "../room";

const DEFAULT_HOLD_SECONDS = 600;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_DRAIN_BYTES = 4 * 1024 * 1024;

function holdMs(): number {
  const set = process.env.HOLD_SECONDS?.trim();
  const seconds = set ? Number(set) : DEFAULT_HOLD_SECONDS;
  return Math.round((Number.isFinite(seconds) && seconds >= 0 ? seconds : DEFAULT_HOLD_SECONDS) * 1000);
}

// Next bundles each route on its own; the global keeps them on one connection.
const shared = globalThis as typeof globalThis & { __bookingStore?: BookingStore };

export function store(): BookingStore {
  shared.__bookingStore ??= new BookingStore({
    dataDir: resolve(/* turbopackIgnore: true */ process.cwd(), process.env.DATA_DIR || "data"),
    pricePerNight: ROOM.pricePerNight,
    holdMs,
  });
  return shared.__bookingStore;
}

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** Turn a route body into a Response, with the error shape SPEC.md asks for. */
export async function handle(work: () => unknown | Promise<unknown>, status = 200): Promise<Response> {
  try {
    return json(await work(), status);
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: "Something went wrong at the front desk. Please try again." }, 500);
  }
}

/**
 * The request body as parsed JSON, or `undefined` when there is none or it
 * isn't JSON. The store decides what to say about it, after it has checked
 * things such as whether the booking exists.
 */
export async function readBody(request: Request): Promise<unknown> {
  try {
    const reader = request.body?.getReader();
    if (!reader) return undefined;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size <= MAX_BODY_BYTES) chunks.push(value);
      // Read an oversized body to the end so the guest still gets an answer,
      // but not forever.
      if (size > MAX_DRAIN_BYTES) {
        await reader.cancel();
        break;
      }
    }
    if (size > MAX_BODY_BYTES) return undefined;
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return undefined;
  }
}
