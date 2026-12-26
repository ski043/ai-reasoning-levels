/** Calendar helpers. Everything is a UTC day, written as YYYY-MM-DD. */

export const DAY_MS = 86_400_000;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** True only for days that exist: 2027-02-29 and 2027-13-01 are rejected. */
export function isRealDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return !Number.isNaN(time) && toDay(time) === value;
}

/** The UTC day that contains a moment in time. */
export function toDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** Whole days since the epoch, so days can be compared and subtracted. */
export function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00.000Z`) / DAY_MS;
}

export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

export function addDays(date: string, days: number): string {
  return toDay((dayNumber(date) + days) * DAY_MS);
}

/** Every day from `from` up to, but not including, `to`. */
export function eachDay(from: string, to: string): string[] {
  const end = dayNumber(to);
  const days: string[] = [];
  for (let day = dayNumber(from); day < end; day++) days.push(toDay(day * DAY_MS));
  return days;
}
