import path from "node:path";

export const ROOM = {
  name: "Room 13 · Hill View",
  description:
    "A walnut-and-brass room at 3,812 metres with one great round window onto the Sleeping Hill. " +
    "The hill has not stirred in nine hundred years. Please leave the red button alone.",
  /** US cents per night. */
  pricePerNight: 42_000,
} as const;

export const MAX_STAY_NIGHTS = 30;
export const MAX_NAME_LENGTH = 100;
/** Largest range GET /api/availability will list in one answer (about 100 years). */
export const MAX_AVAILABILITY_NIGHTS = 36_600;

const DEFAULT_HOLD_SECONDS = 600;

export function holdMilliseconds(): number {
  const raw = process.env.HOLD_SECONDS;
  const seconds = raw === undefined || raw.trim() === "" ? NaN : Number(raw);
  const valid = Number.isFinite(seconds) && seconds >= 0;
  return Math.round((valid ? seconds : DEFAULT_HOLD_SECONDS) * 1000);
}

export function dataDirectory(): string {
  return path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "./data");
}
