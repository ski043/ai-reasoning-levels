export type Booking = { id: string; guestName: string; checkIn: string; checkOut: string; totalPrice: number; status: "held" | "confirmed" | "waiting" | "cancelled" | "expired"; holdExpiresAt: string | null; refundAmount: number };
export type Room = { name: string; description: string; pricePerNight: number };
const DAY = 864e5;
const ms = (d: string) => Date.parse(d + "T00:00:00Z");
export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => new Date(ms(d) + n * DAY).toISOString().slice(0, 10);
export const nightsBetween = (a: string, b: string) => Math.round((ms(b) - ms(a)) / DAY);
export const prettyDate = (d: string) => new Date(ms(d)).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });
export const money = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: c % 100 ? 2 : 0 });
export async function getJson<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  let r: Response; try { r = await fetch(url, { method, cache: "no-store", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined }); } catch { throw new Error("The front desk is not answering. Please try again."); }
  const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error ?? "Something went wrong. Please try again."); return j as T;
}
export const loadNights = async (from: string, to: string) => (await getJson<{ nights: { date: string; available: boolean }[] }>(`/api/availability?from=${from}&to=${to}`)).nights;
/** The numbers of the stays made in this browser. Bookings themselves live in the database. */
const KEY = "drowned-light-stays"; let memory: string[] = [];
export const myIds = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"); if (Array.isArray(v)) memory = v; } catch {} return memory; };
export const remember = (id: string) => { memory = [id, ...myIds().filter((x) => x !== id)]; try { localStorage.setItem(KEY, JSON.stringify(memory)); } catch {} };
