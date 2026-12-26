const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;

export function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) {
    return false;
  }
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function dateStringToUtcMs(dateStr: string): number {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  return Date.UTC(year, month - 1, day);
}

export function utcMsToDateString(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function getTodayUtc(nowMs: number = Date.now()): string {
  return utcMsToDateString(nowMs);
}

export function diffDays(fromDateStr: string, toDateStr: string): number {
  return Math.round(
    (dateStringToUtcMs(toDateStr) - dateStringToUtcMs(fromDateStr)) / MS_PER_DAY
  );
}

export function addDays(dateStr: string, days: number): string {
  return utcMsToDateString(dateStringToUtcMs(dateStr) + days * MS_PER_DAY);
}

export function enumerateNights(fromDateStr: string, toDateStr: string): string[] {
  const total = diffDays(fromDateStr, toDateStr);
  const dates: string[] = [];
  const startMs = dateStringToUtcMs(fromDateStr);
  for (let i = 0; i < total; i++) {
    dates.push(utcMsToDateString(startMs + i * MS_PER_DAY));
  }
  return dates;
}
