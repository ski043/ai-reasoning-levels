// Calendar dates are handled as whole day numbers (days since 1970-01-01, UTC).

const DAY_MS = 86_400_000;

/** Returns the day number for a real `YYYY-MM-DD` date, or null. */
export function parseDay(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(0);
  // setUTCFullYear, unlike Date.UTC, does not turn year 27 into 1927.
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

/** The UTC day that the instant `ms` falls on. */
export function dayOfInstant(ms: number): number {
  return Math.floor(ms / DAY_MS);
}
