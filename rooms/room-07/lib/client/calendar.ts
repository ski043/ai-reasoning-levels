import { dayOf, formatDate, parseDate } from "../shared/dates.ts";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export type Month = { year: number; month: number };

export const monthOf = (date: string): Month => ({ year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) - 1 });
export const monthName = (m: Month) => MONTHS[m.month];
export const shift = (m: Month, by: number): Month => {
  const n = m.year * 12 + m.month + by;
  return { year: Math.floor(n / 12), month: n % 12 };
};
export const sameMonth = (a: Month, b: Month) => a.year === b.year && a.month === b.month;
export const monthsBetween = (a: Month, b: Month) => (b.year - a.year) * 12 + b.month - a.month;

const start = (m: Month) => dayOf(Date.UTC(m.year, m.month, 1));

export const monthStart = (m: Month) => formatDate(start(m));

/** First day after the month. */
export const monthEnd = (m: Month) => formatDate(start(shift(m, 1)));

/** Weeks of a month, Monday first. Days of other months are null. */
export function weeks(m: Month): (string | null)[][] {
  const first = start(m);
  const count = start(shift(m, 1)) - first;
  const lead = (new Date(Date.UTC(m.year, m.month, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: count }, (_, i) => formatDate(first + i))];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

export function addDays(date: string, by: number): string {
  return formatDate((parseDate(date) ?? 0) + by);
}

/** "Tue 2 March 2027" */
export function longDate(date: string, year = true): string {
  const day = parseDate(date);
  if (day === null) return date;
  const d = new Date(day * 86_400_000);
  return `${DAYS[d.getUTCDay()].slice(0, 3)} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year ? ` ${d.getUTCFullYear()}` : ""}`;
}

/** "2–6 March 2027", "30 March – 2 April 2027" */
export function span(checkIn: string, checkOut: string): string {
  const [a, b] = [monthOf(checkIn), monthOf(checkOut)];
  const [i, o] = [Number(checkIn.slice(8)), Number(checkOut.slice(8))];
  if (sameMonth(a, b)) return `${i}–${o} ${MONTHS[a.month]} ${a.year}`;
  return `${i} ${MONTHS[a.month]}${a.year === b.year ? "" : ` ${a.year}`} – ${o} ${MONTHS[b.month]} ${b.year}`;
}

export const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

/** Every night of a stay. */
export function nightsOf(checkIn: string, checkOut: string): string[] {
  const [a, b] = [parseDate(checkIn), parseDate(checkOut)];
  if (a === null || b === null || b <= a) return [];
  return Array.from({ length: Math.min(b - a, 400) }, (_, i) => formatDate(a + i));
}

export const daysUntil = (today: string, date: string) => (parseDate(date) ?? 0) - (parseDate(today) ?? 0);
