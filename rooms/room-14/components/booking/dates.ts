/*
 * Date and money helpers. Dates are YYYY-MM-DD strings and all arithmetic is
 * done in UTC, so a guest's time zone can never shift a night.
 */
export type ISODate = string;

const DAY_MS = 86_400_000;

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

function toMs(date: ISODate): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function fromMs(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10);
}

/** "Today" as the hotel counts it: the date in UTC. */
export const todayUTC = (now: number = Date.now()): ISODate => fromMs(now);

export const addDays = (date: ISODate, n: number): ISODate => fromMs(toMs(date) + n * DAY_MS);

export const daysBetween = (from: ISODate, to: ISODate): number => Math.round((toMs(to) - toMs(from)) / DAY_MS);

/** The first day of the month that `date` falls in. */
export const monthOf = (date: ISODate): ISODate => `${date.slice(0, 7)}-01`;

export function addMonths(date: ISODate, n: number): ISODate {
  const [y, m] = date.split("-").map(Number);
  return fromMs(Date.UTC(y, m - 1 + n, 1));
}

/** 0 = Monday … 6 = Sunday */
export const weekday = (date: ISODate): number => (new Date(toMs(date)).getUTCDay() + 6) % 7;

/** Every night of a stay: checkIn up to, but not including, checkOut. */
export function nightsOf(checkIn: ISODate, checkOut: ISODate): ISODate[] {
  const count = Math.min(Math.max(daysBetween(checkIn, checkOut), 0), 62);
  return Array.from({ length: count }, (_, i) => addDays(checkIn, i));
}

function parts(date: ISODate) {
  const [y, m, d] = date.split("-").map(Number);
  return { y, m, d, month: MONTHS[m - 1] ?? "", wd: WEEKDAYS[weekday(date)] ?? "" };
}

/** "4 Mar" */
export function formatShort(date: ISODate): string {
  const p = parts(date);
  return `${p.d} ${p.month.slice(0, 3)}`;
}

/** "Thu 4 Mar 2027" */
export function formatDay(date: ISODate): string {
  const p = parts(date);
  return `${p.wd.slice(0, 3)} ${p.d} ${p.month.slice(0, 3)} ${p.y}`;
}

/** "Thursday 4 March 2027" */
export function formatLong(date: ISODate): string {
  const p = parts(date);
  return `${p.wd} ${p.d} ${p.month} ${p.y}`;
}

/** "March 2027" */
export function formatMonth(date: ISODate): string {
  const p = parts(date);
  return `${p.month} ${p.y}`;
}

/** "4 – 7 Mar 2027", "28 Mar – 2 Apr 2027", "30 Dec 2026 – 2 Jan 2027" */
export function formatRange(checkIn: ISODate, checkOut: ISODate): string {
  const a = parts(checkIn);
  const b = parts(checkOut);
  const end = `${b.d} ${b.month.slice(0, 3)} ${b.y}`;
  if (a.y !== b.y) return `${a.d} ${a.month.slice(0, 3)} ${a.y} – ${end}`;
  if (a.m !== b.m) return `${a.d} ${a.month.slice(0, 3)} – ${end}`;
  return `${a.d} – ${end}`;
}

const whole = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Money is a whole number of US cents. */
export const money = (cents: number): string => (cents % 100 === 0 ? whole : exact).format(cents / 100);

export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "3 Mar, 4 Mar and 2 more" */
export function listDates(dates: ISODate[], max = 3): string {
  const shown = dates.slice(0, max).map(formatShort);
  if (dates.length > max) return `${shown.join(", ")} and ${dates.length - max} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}` : (shown[0] ?? "");
}

/** What the guest would get back by cancelling today, following the hotel's rules. */
export function refundPreview(totalPrice: number, checkIn: ISODate, today: ISODate): { days: number; amount: number } {
  const days = daysBetween(today, checkIn);
  const amount = days >= 7 ? totalPrice : days >= 2 ? Math.floor(totalPrice / 2) : 0;
  return { days, amount };
}
