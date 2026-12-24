export const ROOM = {
  name: "The Night Porter Suite",
  description:
    "3,812 metres down. A brass-and-walnut cabin with a porthole taller than you, a bed that faces the abyss, " +
    "and a bell for the Night Porter, who has eight arms and never sleeps.",
  pricePerNight: 42000,
} as const;

export const MAX_STAY_NIGHTS = 30;
export const MAX_NAME_LENGTH = 100;
/** Longest window /api/availability will list in one request (100 years). */
export const MAX_AVAILABILITY_NIGHTS = 36600;

const DEFAULT_HOLD_SECONDS = 600;

export function holdSeconds(): number {
  const raw = process.env.HOLD_SECONDS;
  const n = raw === undefined || raw.trim() === "" ? NaN : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_HOLD_SECONDS;
  return Math.min(n, 10 * 365 * 86400);
}
