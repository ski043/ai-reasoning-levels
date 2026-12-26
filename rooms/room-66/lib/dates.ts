export const DAY_MS = 86_400_000;

/** Days since 1970-01-01 for a real `YYYY-MM-DD` calendar date, otherwise null. */
export function parseDay(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const ms = Date.parse(`${value}T00:00:00.000Z`);
  // The round trip rejects dates such as 2027-02-30.
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value) return null;
  return ms / DAY_MS;
}

export const formatDay = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** The UTC day a moment falls on. */
export const dayOf = (ms: number) => Math.floor(ms / DAY_MS);
