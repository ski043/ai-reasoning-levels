import type { IsoDate, Stay } from "./types.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The UTC date of a moment given in milliseconds since 1970. */
export function utcDateOf(time: number): IsoDate {
  return new Date(time).toISOString().slice(0, 10);
}

/** True for a "YYYY-MM-DD" string that is in the calendar, so not for 2027-02-30. */
export function isRealDate(value: unknown): value is IsoDate {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const midnight = midnightOf(value);
  // Some impossible dates are not refused but roll over to the next month.
  return !Number.isNaN(midnight) && utcDateOf(midnight) === value;
}

/** Whole days from one date to another; negative if `to` is earlier. */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return (midnightOf(to) - midnightOf(from)) / DAY_MS;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return utcDateOf(midnightOf(date) + days * DAY_MS);
}

export function nightCount(stay: Stay): number {
  return daysBetween(stay.checkIn, stay.checkOut);
}

/** Every date from `from` up to, but not including, `to`. */
export function datesBetween(from: IsoDate, to: IsoDate): IsoDate[] {
  const start = midnightOf(from);
  const count = Math.max(0, daysBetween(from, to));
  return Array.from({ length: count }, (_, day) => utcDateOf(start + day * DAY_MS));
}

/** The first moment of a UTC day in milliseconds since 1970. */
function midnightOf(date: IsoDate): number {
  return new Date(`${date}T00:00:00.000Z`).getTime();
}
