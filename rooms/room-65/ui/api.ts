import type { Booking } from "@/lib/bookings";

export type { Booking };
export type Night = { date: string; available: boolean };
export type RoomInfo = { name: string; description: string; pricePerNight: number };

const DAY = 86_400_000;

export const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10);
export const nightsBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const today = () => new Date().toISOString().slice(0, 10);
export const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0 });
export const shortDate = (date: string) =>
  new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("The front desk is not answering. Check the connection and try again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? "The front desk could not do that. Please try again.");
  return data as T;
}

export const api = {
  room: () => request<RoomInfo>("GET", "/room"),
  nights: (from: string, to: string) =>
    request<{ nights: Night[] }>("GET", `/availability?from=${from}&to=${to}`).then((r) => r.nights),
  bookings: () => request<{ bookings: Booking[] }>("GET", "/bookings").then((r) => r.bookings),
  create: (body: { guestName: string; checkIn: string; checkOut: string; hold?: boolean; waitlist?: boolean }) =>
    request<Booking>("POST", "/bookings", body),
  confirm: (id: string) => request<Booking>("POST", `/bookings/${encodeURIComponent(id)}/confirm`),
  move: (id: string, checkIn: string, checkOut: string) =>
    request<Booking>("PATCH", `/bookings/${encodeURIComponent(id)}`, { checkIn, checkOut }),
  cancel: (id: string) => request<Booking>("DELETE", `/bookings/${encodeURIComponent(id)}`),
};
