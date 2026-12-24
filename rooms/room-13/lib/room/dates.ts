/** Calendar helpers for the browser. The hotel keeps UTC time; dates are YYYY-MM-DD. */

const DAY = 86_400_000;

export const todayUtc = () => new Date().toISOString().slice(0, 10);
export const toDay = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY);
export const fromDay = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
export const addDays = (date: string, days: number) => fromDay(toDay(date) + days);
export const nightsBetween = (checkIn: string, checkOut: string) => toDay(checkOut) - toDay(checkIn);
/** 0 = Monday. */
export const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

const format = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options });
  return (date: string) => f.format(new Date(`${date}T00:00:00Z`));
};

export const dayMonth = format({ day: "numeric", month: "short" });
export const longDate = format({ weekday: "short", day: "numeric", month: "short", year: "numeric" });
export const monthName = format({ month: "long", year: "numeric" });
export const monthShort = format({ month: "short" });

export const dollars = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
