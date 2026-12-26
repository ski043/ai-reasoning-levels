const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function parseUtcDate(value: unknown): {
  dateStr: string;
  utcMs: number;
} | null {
  if (typeof value !== "string") return null;
  const match = DATE_RE.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const utcMs = Date.UTC(year, month - 1, day);
  const d = new Date(utcMs);

  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }

  return { dateStr: value, utcMs };
}

export function toUtcDateString(ms: number): string {
  const d = new Date(ms);
  const y = String(d.getUTCFullYear()).padStart(4, "0");
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function getTodayUtc(nowMs: number = Date.now()): string {
  return toUtcDateString(nowMs);
}

export function diffDaysUtc(fromDateStr: string, toDateStr: string): number {
  const from = parseUtcDate(fromDateStr);
  const to = parseUtcDate(toDateStr);
  if (!from || !to) {
    throw new Error("Invalid date passed to diffDaysUtc");
  }
  return Math.round((to.utcMs - from.utcMs) / MS_PER_DAY);
}

export function enumerateNights(fromDateStr: string, toDateStr: string): string[] {
  const from = parseUtcDate(fromDateStr);
  const to = parseUtcDate(toDateStr);
  if (!from || !to || from.utcMs > to.utcMs) {
    return [];
  }
  const count = Math.round((to.utcMs - from.utcMs) / MS_PER_DAY);
  const nights: string[] = [];
  for (let i = 0; i < count; i++) {
    nights.push(toUtcDateString(from.utcMs + i * MS_PER_DAY));
  }
  return nights;
}

export function addDaysUtc(dateStr: string, days: number): string {
  const parsed = parseUtcDate(dateStr);
  if (!parsed) throw new Error("Invalid date passed to addDaysUtc");
  return toUtcDateString(parsed.utcMs + days * MS_PER_DAY);
}
