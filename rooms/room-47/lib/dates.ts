const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/**
 * Returns today's date in UTC as YYYY-MM-DD.
 */
export function getTodayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Parses a strict YYYY-MM-DD string representing a real calendar date.
 * Returns UTC midnight timestamp in milliseconds, or null if invalid.
 */
export function parseCalendarDate(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = DATE_RE.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

/**
 * Formats a UTC midnight timestamp as YYYY-MM-DD.
 */
export function formatUtcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Returns integer number of days between two valid YYYY-MM-DD dates (to - from).
 */
export function diffDays(fromDate: string, toDate: string): number {
  const fromMs = parseCalendarDate(fromDate);
  const toMs = parseCalendarDate(toDate);
  if (fromMs === null || toMs === null) {
    throw new Error("Invalid calendar date");
  }
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

/**
 * Lists every date string from `fromDate` up to, not including, `toDate`.
 */
export function enumerateNights(fromDate: string, toDate: string): string[] {
  const fromMs = parseCalendarDate(fromDate);
  const toMs = parseCalendarDate(toDate);
  if (fromMs === null || toMs === null || toMs < fromMs) return [];

  const count = Math.round((toMs - fromMs) / MS_PER_DAY);
  const nights: string[] = [];
  for (let i = 0; i < count; i++) {
    nights.push(formatUtcDate(fromMs + i * MS_PER_DAY));
  }
  return nights;
}

/**
 * Validates checkIn and checkOut for a booking or move request.
 * Returns { nights } on success or { error } on failure.
 */
export function validateStayDates(
  checkIn: unknown,
  checkOut: unknown,
  todayUtc: string
): { nights: number; checkIn: string; checkOut: string } | { error: string } {
  const checkInMs = parseCalendarDate(checkIn);
  if (checkInMs === null) {
    return { error: "checkIn must be a valid calendar date in YYYY-MM-DD format." };
  }
  const checkOutMs = parseCalendarDate(checkOut);
  if (checkOutMs === null) {
    return { error: "checkOut must be a valid calendar date in YYYY-MM-DD format." };
  }

  const todayMs = parseCalendarDate(todayUtc)!;
  if (checkInMs < todayMs) {
    return { error: "checkIn must be today (UTC) or later." };
  }

  const nights = Math.round((checkOutMs - checkInMs) / MS_PER_DAY);
  if (nights < 1) {
    return { error: "Stay must be at least 1 night (checkOut must be after checkIn)." };
  }
  if (nights > 30) {
    return { error: "Stay cannot exceed 30 nights." };
  }

  return { nights, checkIn: checkIn as string, checkOut: checkOut as string };
}
