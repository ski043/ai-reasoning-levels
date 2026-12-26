const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const round = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export const money = (cents: number) => (cents % 100 ? dollars : round).format(cents / 100);

const utc = (date: string) => new Date(`${date}T00:00:00Z`);

export const shortDay = (date: string) => utc(date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** "Wed 10 to Sat 13 Feb", or with both months when the stay crosses into the next one. */
export function stayDates(from: string, to: string): string {
  const start = from.slice(0, 7) === to.slice(0, 7) ? utc(from).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" }) : shortDay(from);
  return `${start} to ${shortDay(to)}`;
}

export const longDay = (date: string) => utc(date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export const monthName = (date: string) => utc(date).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export const nightsText = (n: number) => `${n} ${n === 1 ? "night" : "nights"}`;

export function countdown(milliseconds: number): string {
  const s = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(s / 60);
  if (minutes >= 60) return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return `${minutes}:${String(s % 60).padStart(2, "0")}`;
}
