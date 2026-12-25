// Glue between the route handlers and the store.

import { resolve } from "node:path";
import { BookingError } from "./errors.ts";
import { DEFAULT_HOLD_SECONDS, ROOM } from "./room.ts";
import { BookingStore } from "./store.ts";

const MAX_BODY_CHARS = 10_000;

function holdSeconds(): number {
  const n = Number(process.env.HOLD_SECONDS?.trim() || Number.NaN);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_HOLD_SECONDS;
}

const globalStore = globalThis as typeof globalThis & {
  __room53Store?: BookingStore;
};

/** One store per server process, opened on the first request (not at build). */
export function store(): BookingStore {
  globalStore.__room53Store ??= new BookingStore({
    dataDir: resolve(
      /* turbopackIgnore: true */ process.env.DATA_DIR || "data",
    ),
    holdSeconds: holdSeconds(),
    pricePerNight: ROOM.pricePerNight,
  });
  return globalStore.__room53Store;
}

export function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

/** Runs a handler and turns errors into the `{ "error": ... }` shape. */
export async function respond(
  handler: () => Response | Promise<Response>,
): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof BookingError) {
      return json({ error: error.message }, error.status);
    }
    console.error(error);
    return json(
      { error: "Something went wrong at the front desk. Please try again." },
      500,
    );
  }
}

export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) {
    throw new BookingError(400, "That request is too large.");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new BookingError(400, "Please send your request as valid JSON.");
  }
}
