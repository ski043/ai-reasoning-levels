const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/**
 * Parses a strict YYYY-MM-DD real calendar date into UTC midnight epoch ms.
 * Returns null for malformed strings or nonexistent calendar dates (e.g. 2027-02-29).
 */
export function parseUtcDate(value: unknown): number | null {
  if (typeof value !== "string") {
    return null;
  }
  const match = DATE_RE.exec(value);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const ms = Date.UTC(year, month - 1, day);
  const dt = new Date(ms);

  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }

  return ms;
}

export function toUtcDateString(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function getTodayUtc(nowMs: number = Date.now()): string {
  return toUtcDateString(nowMs);
}

export function diffDays(fromDate: string, toDate: string): number {
  const fromMs = parseUtcDate(fromDate);
  const toMs = parseUtcDate(toDate);
  if (fromMs === null || toMs === null) {
    throw new Error("Invalid date passed to diffDays");
  }
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

export function enumerateNights(fromDate: string, toDate: string): string[] {
  const fromMs = parseUtcDate(fromDate);
  const toMs = parseUtcDate(toDate);
  if (fromMs === null || toMs === null) {
    throw new Error("Invalid date passed to enumerateNights");
  }
  const nights: string[] = [];
  for (let ms = fromMs; ms < toMs; ms += MS_PER_DAY) {
    nights.push(toUtcDateString(ms));
  }
  return nights;
}
