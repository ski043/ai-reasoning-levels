/**
 * Dates travel as `YYYY-MM-DD` and are counted as whole UTC days since 1970-01-01,
 * so no local time zone or daylight-saving change can ever shift a night.
 */
export const MS_PER_DAY = 86_400_000;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The day number of a real calendar date, or `null` for anything else. */
export function parseDate(value: unknown): number | null {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00.000Z`);
  if (Number.isNaN(ms)) return null;
  const day = ms / MS_PER_DAY;
  // Date.parse may roll 2027-02-30 over into March; a real date survives the round trip.
  return formatDate(day) === value ? day : null;
}

export function formatDate(day: number): string {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
}

/** The UTC day that contains the given moment. */
export function dayOf(ms: number): number {
  return Math.floor(ms / MS_PER_DAY);
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  return (parseDate(checkOut) ?? 0) - (parseDate(checkIn) ?? 0);
}
