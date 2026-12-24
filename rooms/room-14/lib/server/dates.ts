/*
 * Calendar dates are "YYYY-MM-DD" strings. All arithmetic is in UTC, and
 * zero-padded dates compare correctly as plain strings.
 */
const DAY_MS = 86_400_000;

/** Days since 1970-01-01, or null if the value is not a real calendar date. */
export function dayNumber(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  const real =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? Math.round(date.getTime() / DAY_MS) : null;
}

export function dateFromDayNumber(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** The UTC date at the given instant. */
export function utcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Nights between two valid dates. */
export function nightsBetween(from: string, to: string): number {
  return dayNumber(to)! - dayNumber(from)!;
}
