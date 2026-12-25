// Dates are UTC `YYYY-MM-DD` strings throughout. All arithmetic is done on whole
// UTC day numbers, and all wording is built by hand, so the guest's time zone
// never gets a chance to shift a date.

import { dayOfInstant, formatDay, parseDay } from "../../lib/booking/dates.ts";

export { dayOfInstant, formatDay };

const DAY_MS = 86_400_000;

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** Sunday first, as `getUTCDay` counts. */
export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export function toDay(date: string): number {
  return parseDay(date) ?? 0;
}

export function addDays(date: string, days: number): string {
  return formatDay(toDay(date) + days);
}

export function dateParts(date: string) {
  const d = new Date(toDay(date) * DAY_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth(),
    day: d.getUTCDate(),
    weekday: d.getUTCDay(),
  };
}

/** Day number of the first of a month (month is 0-based and may overflow). */
export function monthStart(year: number, month: number): number {
  const d = new Date(0);
  d.setUTCFullYear(year, month, 1);
  return Math.round(d.getTime() / DAY_MS);
}

/** "Thu 24 Dec" */
export function shortDate(date: string): string {
  const p = dateParts(date);
  return `${WEEKDAYS[p.weekday].slice(0, 3)} ${p.day} ${MONTHS[p.month].slice(0, 3)}`;
}

/** "24 Dec" */
export function dayMonth(date: string): string {
  const p = dateParts(date);
  return `${p.day} ${MONTHS[p.month].slice(0, 3)}`;
}

/** "Thursday 24 December 2026" */
export function longDate(date: string): string {
  const p = dateParts(date);
  return `${WEEKDAYS[p.weekday]} ${p.day} ${MONTHS[p.month]} ${p.year}`;
}

export function money(cents: number): string {
  const whole = cents % 100 === 0;
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  return toDay(checkOut) - toDay(checkIn);
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** What cancelling a confirmed booking today would pay back (rules in SPEC.md). */
export function refundQuote(checkIn: string, total: number, today: string) {
  const days = toDay(checkIn) - toDay(today);
  const amount = days >= 7 ? total : days >= 2 ? Math.floor(total / 2) : 0;
  return { days, amount };
}

/** "9:58", or "1:02:03" for long holds. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const two = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** Tidies a typed reference: "xmas abcd 2345" becomes "XMAS-ABCD-2345". */
export function normaliseReference(typed: string): string {
  const trimmed = typed.trim();
  const bare = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (bare.length === 12 && bare.startsWith("XMAS")) {
    return `XMAS-${bare.slice(4, 8)}-${bare.slice(8)}`;
  }
  if (bare.length === 8 && !bare.startsWith("XMAS")) {
    return `XMAS-${bare.slice(0, 4)}-${bare.slice(4)}`;
  }
  return trimmed;
}
