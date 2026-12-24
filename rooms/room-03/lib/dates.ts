const DAY = 86_400_000;

/** Parses a strict YYYY-MM-DD calendar date into a UTC day number, or null. */
export function dayNumber(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00.000Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value) return null;
  return ms / DAY;
}
export const dayString = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
export const dayOf = (ms: number) => Math.floor(ms / DAY);
