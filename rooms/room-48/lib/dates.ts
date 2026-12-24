const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function todayUtcFromMs(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function isValidCalendarDate(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const match = DATE_RE.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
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

export function dateToUtcMs(dateStr: string): number {
  const match = DATE_RE.exec(dateStr);
  if (!match) {
    throw new Error(`Invalid date string: ${dateStr}`);
  }
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function diffDays(fromDate: string, toDate: string): number {
  return Math.round((dateToUtcMs(toDate) - dateToUtcMs(fromDate)) / MS_PER_DAY);
}

export function addDays(dateStr: string, days: number): string {
  return new Date(dateToUtcMs(dateStr) + days * MS_PER_DAY).toISOString().slice(0, 10);
}

export function listNights(fromDate: string, toDate: string): string[] {
  const count = diffDays(fromDate, toDate);
  if (count <= 0) {
    return [];
  }
  const nights: string[] = [];
  const startMs = dateToUtcMs(fromDate);
  for (let i = 0; i < count; i++) {
    nights.push(new Date(startMs + i * MS_PER_DAY).toISOString().slice(0, 10));
  }
  return nights;
}

export function validateStayDates(
  checkIn: unknown,
  checkOut: unknown,
  todayUtc: string,
): { ok: true; checkIn: string; checkOut: string; nights: number } | { ok: false; error: string } {
  if (!isValidCalendarDate(checkIn)) {
    return { ok: false, error: "checkIn must be a valid calendar date in YYYY-MM-DD format." };
  }
  if (!isValidCalendarDate(checkOut)) {
    return { ok: false, error: "checkOut must be a valid calendar date in YYYY-MM-DD format." };
  }
  if (checkIn < todayUtc) {
    return { ok: false, error: `checkIn (${checkIn}) must be today (${todayUtc}) or later.` };
  }
  const nights = diffDays(checkIn, checkOut);
  if (nights < 1) {
    return { ok: false, error: "checkOut must be at least 1 night after checkIn." };
  }
  if (nights > 30) {
    return { ok: false, error: "Stay cannot exceed 30 nights." };
  }
  return { ok: true, checkIn, checkOut, nights };
}
