/** Dates travel through the whole system as `YYYY-MM-DD` strings, which sort correctly as text. */

const DAY_MS = 86_400_000;

export function isRealDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** The UTC calendar date at the given instant. */
export function utcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return utcDate(Date.parse(`${date}T00:00:00.000Z`) + days * DAY_MS);
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY_MS);
}

/** Every night from `from` up to, but not including, `to`. */
export function nightsOf(from: string, to: string): string[] {
  const nights: string[] = [];
  const count = daysBetween(from, to);
  for (let i = 0; i < count; i++) nights.push(addDays(from, i));
  return nights;
}
