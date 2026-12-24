/**
 * Nights are handled as whole days since 1970-01-01 (UTC), so counting them is
 * plain integer arithmetic and no local time zone or clock change can interfere.
 */
const DAY_MS = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The day number of a real `YYYY-MM-DD` calendar date, or null. */
export function parseDate(value: unknown): number | null {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  const day = Math.floor(ms / DAY_MS);
  // 2027-02-30 parses as 2 March, so check that it comes back unchanged.
  return formatDate(day) === value ? day : null;
}

export function formatDate(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** The UTC day a moment falls on. */
export function dayOf(ms: number): number {
  return Math.floor(ms / DAY_MS);
}
