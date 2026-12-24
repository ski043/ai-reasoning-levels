import type { Booking } from "@/lib/bookings";

export type { Booking };
export type Night = { date: string; available: boolean };

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method, cache: "no-store", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error("The front desk cannot be reached. Please try again.");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? "Something went wrong. Please try again.");
  return json as T;
}

export const api = {
  nights: (from: string, to: string) => call<{ nights: Night[] }>("GET", `/api/availability?from=${from}&to=${to}`).then((r) => r.nights),
  bookings: () => call<{ bookings: Booking[] }>("GET", "/api/bookings").then((r) => r.bookings),
  create: (guestName: string, checkIn: string, checkOut: string, extra: { hold?: true; waitlist?: true }) => call<Booking>("POST", "/api/bookings", { guestName, checkIn, checkOut, ...extra }),
  confirm: (id: string) => call<Booking>("POST", `/api/bookings/${id}/confirm`),
  move: (id: string, checkIn: string, checkOut: string) => call<Booking>("PATCH", `/api/bookings/${id}`, { checkIn, checkOut }),
  cancel: (id: string) => call<Booking>("DELETE", `/api/bookings/${id}`),
};

export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);
export const countNights = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
export const money = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0 });
export const niceDate = (iso: string, long = false) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: long ? "long" : "short", year: long ? "numeric" : undefined });
