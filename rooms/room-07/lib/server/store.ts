import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { BookingStore } from "./booking-store.ts";
import { readHoldSeconds } from "./settings.ts";

function openStore(): BookingStore {
  const folder = resolve(/* turbopackIgnore: true */ process.env.DATA_DIR?.trim() || "./data");
  mkdirSync(folder, { recursive: true });
  return new BookingStore({
    file: join(/* turbopackIgnore: true */ folder, "bookings.sqlite"),
    holdSeconds: readHoldSeconds(),
  });
}

// Next.js bundles each route on its own; the global makes them share one connection.
const shared = globalThis as typeof globalThis & { __bookingStore?: BookingStore };

export function bookingStore(): BookingStore {
  return (shared.__bookingStore ??= openStore());
}
