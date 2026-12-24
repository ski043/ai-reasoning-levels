/** Calendar helpers. All dates are YYYY-MM-DD strings interpreted in UTC. */
export const DAY_MS = 86_400_000;

export function toDayNumber(date: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const d = new Date(0);
  d.setUTCFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (d.toISOString().slice(0, 10) !== date) return null;
  return Math.round(d.getTime() / DAY_MS);
}

export function fromDayNumber(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export function todayAt(timeMs: number): string {
  return new Date(timeMs).toISOString().slice(0, 10);
}
