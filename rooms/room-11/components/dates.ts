const DAY = 86_400_000;

const at = (iso: string) => Date.parse(iso + "T00:00:00Z");
export const isDate = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(at(iso));
/** Today as the hotel counts it: the date in UTC. */
export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => new Date(at(iso) + n * DAY).toISOString().slice(0, 10);
export const nightsBetween = (a: string, b: string) => Math.round((at(b) - at(a)) / DAY);
export const pretty = (iso: string, year = false) =>
  new Date(at(iso)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
export const money = (cents: number) =>
  "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });

export function refundPreview(total: number, checkIn: string) {
  const days = nightsBetween(today(), checkIn);
  if (days >= 7) return { amount: total, why: "a full refund, with a week or more to spare" };
  if (days >= 2) return { amount: Math.floor(total / 2), why: "half, as check-in is 2 to 6 days away" };
  return { amount: 0, why: "no refund this close to check-in" };
}
