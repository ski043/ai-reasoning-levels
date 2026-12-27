/**
 * Calendar arithmetic on whole UTC days. A "day number" is the count of days
 * since 1970-01-01, which makes stays easy to compare and free of time zones.
 */
export const DAY_MS = 86_400_000;

const PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Returns the day number of a real `YYYY-MM-DD` calendar date, or null. */
export function parseDay(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(0);
  // setUTCFullYear keeps years 0-99 as written (Date.UTC would add 1900).
  date.setUTCFullYear(year, month - 1, day);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return Math.round(date.getTime() / DAY_MS);
}

export function formatDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** "Today" is today's date in UTC. */
export function dayOfTime(timeMs: number): number {
  return Math.floor(timeMs / DAY_MS);
}

/** Refund for cancelling a confirmed stay `daysAhead` days before check-in. */
export function refundFor(totalPrice: number, daysAhead: number): number {
  if (daysAhead >= 7) return totalPrice;
  if (daysAhead >= 2) return Math.floor(totalPrice / 2);
  return 0;
}
