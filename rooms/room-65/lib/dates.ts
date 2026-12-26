import { ApiError } from "./http";

const DAY = 86_400_000;

export const utcDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY;

export function parseDate(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ApiError(400, `${field} must be a date in the form YYYY-MM-DD.`);
  }
  const ms = Date.parse(`${value}T00:00:00.000Z`);
  if (Number.isNaN(ms) || utcDate(ms) !== value) {
    throw new ApiError(400, `${field} is not a real calendar date.`);
  }
  return value;
}

/** Every night from `from` up to, but not including, `to`. */
export function nightsOf(from: string, to: string): string[] {
  const start = Date.parse(from);
  return Array.from({ length: daysBetween(from, to) }, (_, i) => utcDate(start + i * DAY));
}

export function parseStay(checkInValue: unknown, checkOutValue: unknown, today: string) {
  const checkIn = parseDate(checkInValue, "checkIn");
  const checkOut = parseDate(checkOutValue, "checkOut");
  if (checkIn < today) throw new ApiError(400, "checkIn must be today or later.");
  const nights = daysBetween(checkIn, checkOut);
  if (nights < 1) throw new ApiError(400, "checkOut must be after checkIn.");
  if (nights > 30) throw new ApiError(400, "A stay can be at most 30 nights.");
  return { checkIn, checkOut };
}
