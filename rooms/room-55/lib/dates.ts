const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function utcDateString(ms: number = Date.now()): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function parseUtcDateMs(dateStr: unknown): number | null {
  if (typeof dateStr !== "string") return null;
  const match = DATE_RE.exec(dateStr);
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

export function daysBetween(fromStr: string, toStr: string): number {
  const fromMs = parseUtcDateMs(fromStr);
  const toMs = parseUtcDateMs(toStr);
  if (fromMs === null || toMs === null) {
    throw new Error("Invalid date passed to daysBetween");
  }
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

export function addDays(dateStr: string, days: number): string {
  const ms = parseUtcDateMs(dateStr);
  if (ms === null) {
    throw new Error("Invalid date passed to addDays");
  }
  return new Date(ms + days * MS_PER_DAY).toISOString().slice(0, 10);
}

export function enumerateNights(fromStr: string, toStr: string): string[] {
  const count = daysBetween(fromStr, toStr);
  const nights: string[] = [];
  for (let i = 0; i < count; i++) {
    nights.push(addDays(fromStr, i));
  }
  return nights;
}
