import { ROOM } from "./room.ts";
import { type BookingStore, openStore } from "./store.ts";

const DEFAULT_HOLD_SECONDS = 600;

export function holdSeconds(): number {
  const raw = process.env.HOLD_SECONDS?.trim();
  const seconds = raw ? Number(raw) : DEFAULT_HOLD_SECONDS;
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : DEFAULT_HOLD_SECONDS;
}

/**
 * Next.js bundles every route separately, so the one open database lives on
 * `globalThis`. It is opened on first use, never while the app is being built.
 */
const shared = globalThis as typeof globalThis & { __bookingStore?: BookingStore };

export function bookings(): BookingStore {
  shared.__bookingStore ??= openStore({
    dataDir: process.env.DATA_DIR || "./data",
    pricePerNight: ROOM.pricePerNight,
    holdSeconds: holdSeconds(),
  });
  return shared.__bookingStore;
}
