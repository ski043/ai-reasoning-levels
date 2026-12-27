import path from "node:path";

/** The room's details. The hotel sets the price; guests can never change it. */
export const ROOM = {
  name: "Room 74 · The Whale Watch",
  description:
    "A top-floor suite above the winter city, with a fire, a moon for a lamp and a balcony. " +
    "Legend says that if you press the red button on New Year's Eve, something vast and gentle comes to see you.",
  pricePerNight: 74_000, // US cents
} as const;

export const DEFAULT_HOLD_SECONDS = 600;
export const MAX_NIGHTS = 30;
export const MAX_NAME_LENGTH = 100;
/** Upper bound for one availability request (ten years). */
export const MAX_AVAILABILITY_DAYS = 3660;

export function holdSeconds(): number {
  const raw = process.env.HOLD_SECONDS;
  if (raw === undefined || raw.trim() === "") return DEFAULT_HOLD_SECONDS;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_HOLD_SECONDS;
}

export function dataDir(): string {
  return path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "./data");
}
