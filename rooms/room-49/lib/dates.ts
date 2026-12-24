const MS_PER_DAY = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface ParsedDate {
  date: string;
  dayNum: number;
}

/**
 * Strictly validates a YYYY-MM-DD real calendar date and returns its UTC day index.
 */
export function parseDateString(value: unknown): ParsedDate | null {
  if (typeof value !== "string" || !DATE_RE.test(value)) {
    return null;
  }
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const utcMs = Date.UTC(year, month - 1, day);
  const dt = new Date(utcMs);

  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }

  return {
    date: value,
    dayNum: Math.floor(utcMs / MS_PER_DAY),
  };
}

export function dayNumToDateString(dayNum: number): string {
  return new Date(dayNum * MS_PER_DAY).toISOString().slice(0, 10);
}

export function getTodayUtc(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function getTodayUtcDayNum(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / MS_PER_DAY);
}
