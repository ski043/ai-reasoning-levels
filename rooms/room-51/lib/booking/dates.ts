/** Calendar dates are `YYYY-MM-DD` strings, which sort correctly as text. All arithmetic is in UTC. */

const DAY_MS = 86_400_000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isRealDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00.000Z`);
  // Date.parse rolls some impossible days over (2027-02-30 -> 2027-03-02), so compare back.
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

export function utcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00.000Z`) / DAY_MS;
}

export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

/** Every date from `from` up to, but not including, `to`. */
export function eachNight(from: string, to: string): string[] {
  const start = dayNumber(from);
  const count = Math.max(0, dayNumber(to) - start);
  return Array.from({ length: count }, (_, i) => utcDate((start + i) * DAY_MS));
}
