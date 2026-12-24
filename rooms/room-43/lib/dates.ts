const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function todayUTC(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Parses a strict YYYY-MM-DD string into UTC epoch milliseconds at 00:00:00.000Z.
 * Returns null if the format is wrong or the date is not a real calendar date
 * (e.g. 2027-02-29, 2027-04-31, 2027-13-01).
 */
export function parseDateUTC(value: unknown): number | null {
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

export function formatDateUTC(ms: number): string {
  const d = new Date(ms);
  const y = String(d.getUTCFullYear()).padStart(4, "0");
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function daysBetween(fromDate: string, toDate: string): number {
  const fromMs = parseDateUTC(fromDate);
  const toMs = parseDateUTC(toDate);
  if (fromMs === null || toMs === null) {
    throw new Error("Invalid date passed to daysBetween");
  }
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

export function eachNight(fromDate: string, toDate: string): string[] {
  const fromMs = parseDateUTC(fromDate);
  const toMs = parseDateUTC(toDate);
  if (fromMs === null || toMs === null || toMs <= fromMs) return [];
  const nights: string[] = [];
  for (let ms = fromMs; ms < toMs; ms += MS_PER_DAY) {
    nights.push(formatDateUTC(ms));
  }
  return nights;
}

export function rangesOverlap(
  aCheckIn: string,
  aCheckOut: string,
  bCheckIn: string,
  bCheckOut: string
): boolean {
  // Half-open intervals [checkIn, checkOut) overlap iff aCheckIn < bCheckOut && bCheckIn < aCheckOut.
  // Because YYYY-MM-DD is lexicographically ordered, string comparison is exact.
  return aCheckIn < bCheckOut && bCheckIn < aCheckOut;
}

export function validateStayDates(
  checkIn: unknown,
  checkOut: unknown,
  now: Date = new Date()
): { ok: true; checkIn: string; checkOut: string; nights: number } | { ok: false; error: string } {
  const inMs = parseDateUTC(checkIn);
  if (inMs === null) {
    return { ok: false, error: "checkIn must be a valid calendar date in YYYY-MM-DD format." };
  }
  const outMs = parseDateUTC(checkOut);
  if (outMs === null) {
    return { ok: false, error: "checkOut must be a valid calendar date in YYYY-MM-DD format." };
  }

  const inStr = checkIn as string;
  const outStr = checkOut as string;
  const today = todayUTC(now);

  if (inStr < today) {
    return { ok: false, error: "checkIn must be today or later (UTC)." };
  }

  const nights = Math.round((outMs - inMs) / MS_PER_DAY);
  if (nights < 1) {
    return { ok: false, error: "checkOut must be at least 1 night after checkIn." };
  }
  if (nights > 30) {
    return { ok: false, error: "A stay cannot exceed 30 nights." };
  }

  return { ok: true, checkIn: inStr, checkOut: outStr, nights };
}
