/** Calendar dates are plain `YYYY-MM-DD` strings; all arithmetic is in UTC. */

const DAY_MS = 86_400_000;

export function isRealDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00.000Z`);
  // The round trip rejects dates such as 2027-02-30 that some parsers roll over.
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

export function utcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function toDayNumber(date: string): number {
  return Math.round(Date.parse(`${date}T00:00:00.000Z`) / DAY_MS);
}

export function fromDayNumber(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** Days from `a` to `b`; negative when `b` is earlier. */
export function daysBetween(a: string, b: string): number {
  return toDayNumber(b) - toDayNumber(a);
}

/** Every night from `from` up to, but not including, `to`. */
export function nightsBetween(from: string, to: string): string[] {
  const start = toDayNumber(from);
  const count = Math.max(0, toDayNumber(to) - start);
  return Array.from({ length: count }, (_, i) => fromDayNumber(start + i));
}
