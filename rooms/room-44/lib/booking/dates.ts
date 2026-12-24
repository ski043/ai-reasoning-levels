const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function getTodayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const match = DATE_REGEX.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

export function parseUtcDateMs(dateStr: string): number {
  const match = DATE_REGEX.exec(dateStr);
  if (!match) {
    throw new Error(`Invalid date string: ${dateStr}`);
  }
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function diffDays(fromDate: string, toDate: string): number {
  return Math.round((parseUtcDateMs(toDate) - parseUtcDateMs(fromDate)) / MS_PER_DAY);
}

export function addDays(dateStr: string, days: number): string {
  const ms = parseUtcDateMs(dateStr) + days * MS_PER_DAY;
  return new Date(ms).toISOString().slice(0, 10);
}

export function enumerateDates(fromDate: string, toDate: string): string[] {
  const total = diffDays(fromDate, toDate);
  const dates: string[] = [];
  for (let i = 0; i < total; i++) {
    dates.push(addDays(fromDate, i));
  }
  return dates;
}
