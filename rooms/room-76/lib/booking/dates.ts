// Calendar arithmetic on YYYY-MM-DD strings, always in UTC.
// A "day number" counts whole days since 1970-01-01, so nights are plain integers.

const DAY_MS = 86_400_000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Day number of a real calendar date written exactly as YYYY-MM-DD, otherwise null. */
export function parseDate(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = DATE_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  // setUTCFullYear (unlike Date.UTC) does not reinterpret years 0..99 as 19xx.
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  // Impossible dates such as 30 February roll over into the next month.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) return null;
  return date.getTime() / DAY_MS;
}

export function formatDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** Day number of the UTC date on which the instant `ms` falls. */
export function dayOfInstant(ms: number): number {
  return Math.floor(ms / DAY_MS);
}
