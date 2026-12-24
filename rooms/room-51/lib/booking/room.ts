/** The room itself. The hotel sets these values; nothing a guest sends can change them. */
export const ROOM = {
  name: "The Lost Property Suite",
  description:
    "The smallest room in the hotel: a mouse hole behind the lobby skirting board, furnished with everything the big guests ever lost. " +
    "Sleep in a sardine tin, bathe in a teacup, and watch the lobby Christmas tree through the hole in the wall.",
  pricePerNight: 5100,
} as const;

export const MAX_NIGHTS = 30;
export const MAX_NAME_LENGTH = 100;
/** Longest range one availability request may ask for (100 years). */
export const MAX_AVAILABILITY_NIGHTS = 36_525;

const DEFAULT_HOLD_SECONDS = 600;
/** 100 years. Much later times cannot be written as a date. */
const LONGEST_HOLD = 36_525 * 86_400_000;

export function holdMilliseconds(): number {
  const raw = process.env.HOLD_SECONDS?.trim();
  if (!raw) return DEFAULT_HOLD_SECONDS * 1000;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < 0) {
    console.warn(`HOLD_SECONDS="${raw}" is not a valid number of seconds; using ${DEFAULT_HOLD_SECONDS}.`);
    return DEFAULT_HOLD_SECONDS * 1000;
  }
  return Math.min(Math.round(seconds * 1000), LONGEST_HOLD);
}
