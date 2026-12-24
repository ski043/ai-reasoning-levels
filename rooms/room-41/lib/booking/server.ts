import path from "node:path";
import { ROOM } from "./room.ts";
import { BookingStore } from "./store.ts";

function holdSeconds(): number {
  const raw = process.env.HOLD_SECONDS?.trim();
  const seconds = raw ? Number(raw) : NaN;
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : 600;
}

// Next.js may load this module once per route; the ledger must be opened once per process.
const shared = globalThis as typeof globalThis & { __lanternRoomStore?: BookingStore };

export function bookings(): BookingStore {
  return (shared.__lanternRoomStore ??= new BookingStore({
    dataDir: path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.DATA_DIR || "data"),
    pricePerNight: ROOM.pricePerNight,
    holdSeconds: holdSeconds(),
  }));
}
