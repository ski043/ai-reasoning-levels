/** Dates and money, the way they are written in the register. Dates have no time zone: they are read as UTC. */
import { addDays, daysBetween } from "@/lib/booking/dates";

export { addDays, daysBetween };

const as = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options });
  return (date: string) => format.format(new Date(`${date}T00:00:00Z`));
};
export const longDate = as({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const shortDate = as({ weekday: "short", day: "numeric", month: "short", year: "numeric" });
export const dayAndMonth = as({ day: "numeric", month: "short" });
export const monthName = as({ month: "long", year: "numeric" });

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const money = (cents: number) => dollars.format(cents / 100);

export const today = () => new Date().toISOString().slice(0, 10);
export const nights = (count: number) => (count === 1 ? "1 night" : `${count} nights`);
export const clock = (time: string) => new Date(time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** What a guest gets back who cancels a confirmed stay today; the hotel works it out the same way. */
export function refund({ checkIn, totalPrice }: { checkIn: string; totalPrice: number }) {
  const days = daysBetween(today(), checkIn);
  return days >= 7 ? totalPrice : days >= 2 ? Math.floor(totalPrice / 2) : 0;
}

/** Joins nights to readable stretches: "2, 3 and 7 Mar". */
export function listDates(dates: string[]) {
  const words = dates.map(dayAndMonth);
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}
