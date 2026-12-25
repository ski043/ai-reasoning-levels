// Calendar dates are handled as whole UTC day numbers, so there is no time zone
// or daylight saving arithmetic anywhere.

const DAY_MS = 86_400_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Day number for a real `YYYY-MM-DD` date, or null if it is not one. */
export function parseDay(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const m = DATE_RE.exec(value);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(0);
  // setUTCFullYear keeps years 0000-0099 as they are (Date.UTC would not).
  d.setUTCFullYear(year, month - 1, day);
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return Math.round(d.getTime() / DAY_MS);
}

export function formatDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** The UTC date that contains the instant `ms`. */
export function dayOfInstant(ms: number): number {
  return Math.floor(ms / DAY_MS);
}
