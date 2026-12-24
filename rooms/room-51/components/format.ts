import { daysBetween, isRealDate, utcDate } from "@/lib/booking/dates";

const DAY = 86_400_000;
const at = (date: string) => new Date(`${date}T00:00:00Z`);
const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options });
const LONG = format({ weekday: "short", day: "numeric", month: "long", year: "numeric" });
const SHORT = format({ day: "numeric", month: "short" });
const MONTH = format({ month: "long", year: "numeric" });

/** The hotel counts days in UTC, wherever the guest is. */
export const today = () => utcDate(Date.now());
export const addDays = (date: string, days: number) => utcDate(at(date).getTime() + days * DAY);
export const longDate = (date: string) => LONG.format(at(date));
export const shortDate = (date: string) => SHORT.format(at(date));
export const monthName = (month: string) => MONTH.format(at(`${month}-01`));
export const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const nightsText = (n: number) => `${n} ${n === 1 ? "night" : "nights"}`;
export const stayText = (checkIn: string, checkOut: string) => `${shortDate(checkIn)} to ${shortDate(checkOut)}`;

export function addMonths(month: string, count: number): string {
  const d = at(`${month}-01`);
  d.setUTCMonth(d.getUTCMonth() + count);
  return d.toISOString().slice(0, 7);
}

/** The weeks of a month, Monday first, including the days that fill the first and last week. */
export function monthGrid(month: string): string[] {
  const first = `${month}-01`;
  const start = addDays(first, -((at(first).getUTCDay() + 6) % 7));
  const cells = Math.ceil((daysBetween(start, `${addMonths(month, 1)}-01`) as number) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => addDays(start, i));
}

export { daysBetween, isRealDate };

export const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`;
