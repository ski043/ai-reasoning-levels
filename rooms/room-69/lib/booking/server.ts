import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { openBookingDesk, type BookingDesk } from "./desk.ts";
import { isRefusal, Refusal } from "./refusal.ts";

const DEFAULT_HOLD_SECONDS = 600;
const MAX_BODY_LENGTH = 100_000;

// Next.js may load this module once per route. Everyone has to share one desk.
const shared = globalThis as typeof globalThis & { bookingDesk?: BookingDesk };

/** Opens the database in `DATA_DIR` on first use and keeps it open. */
export function bookingDesk(): BookingDesk {
  return (shared.bookingDesk ??= openBookingDesk({
    file: join(dataFolder(), "bookings.sqlite"),
    holdSeconds: readHoldSeconds(),
  }));
}

function dataFolder(): string {
  const folder = resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "./data");
  mkdirSync(folder, { recursive: true });
  return folder;
}

function readHoldSeconds(): number {
  const text = process.env.HOLD_SECONDS?.trim();
  const seconds = text ? Number(text) : NaN;
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : DEFAULT_HOLD_SECONDS;
}

/** Answers with JSON, and turns a refusal into its status and a readable message. */
export async function answer(work: () => unknown, status = 200): Promise<Response> {
  try {
    return json(await work(), status);
  } catch (error) {
    if (isRefusal(error)) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: "Something went wrong at the front desk. Please try again." }, 500);
  }
}

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** For methods that an address has no use for. */
export function wrongMethod(request: Request): Promise<Response> {
  return answer(() => {
    throw new Refusal(405, `This address does not take ${request.method} requests.`);
  });
}

export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_BODY_LENGTH) throw new Refusal(400, "The request body is too large.");
  try {
    return JSON.parse(text);
  } catch {
    throw new Refusal(400, "The request body must be valid JSON.");
  }
}
