import type { Booking, BookingStatus } from "./store";

export type { Booking, BookingStatus };
export type Night = { date: string; available: boolean };
export type RoomDetails = { name: string; description: string; pricePerNight: number };
export type Stay = { checkIn: string; checkOut: string };

/** A refusal from the hotel, in words a guest can read. `status` is 0 when it could not be reached. */
export class Refused extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      cache: "no-store",
      ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Refused(0, "The hotel cannot be reached just now. Try again in a moment.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Refused(response.status, data?.error ?? "Something went wrong. Try again.");
  return data as T;
}

const one = (id: string) => `/api/bookings/${encodeURIComponent(id)}`;

export const hotel = {
  room: () => call<RoomDetails>("GET", "/api/room"),
  nights: (from: string, to: string) =>
    call<{ nights: Night[] }>("GET", `/api/availability?from=${from}&to=${to}`).then((r) => r.nights),
  find: (id: string) => call<Booking>("GET", one(id)),
  book: (guestName: string, stay: Stay) => call<Booking>("POST", "/api/bookings", { guestName, ...stay }),
  hold: (guestName: string, stay: Stay) => call<Booking>("POST", "/api/bookings", { guestName, ...stay, hold: true }),
  wait: (guestName: string, stay: Stay) => call<Booking>("POST", "/api/bookings", { guestName, ...stay, waitlist: true }),
  confirm: (id: string) => call<Booking>("POST", `${one(id)}/confirm`),
  move: (id: string, stay: Stay) => call<Booking>("PATCH", one(id), stay),
  cancel: (id: string) => call<Booking>("DELETE", one(id)),
};

export const money = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

const day = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
export const longDay = (date: string) => day(date, { weekday: "long", day: "numeric", month: "long" });
export const shortDay = (date: string) => day(date, { weekday: "short", day: "numeric", month: "short" });
export const monthName = (date: string) => day(date, { month: "long", year: "numeric" });
