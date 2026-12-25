// The browser's side of the booking API (see SPEC.md).

import type { Booking } from "@/engine/engine";

export interface RoomInfo {
  name: string;
  description: string;
  pricePerNight: number;
}

export interface Night {
  date: string;
  available: boolean;
}

export class ApiFailure extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiFailure(0, "The front desk can't be reached just now. Please try again.");
  }
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || data === null) {
    throw new ApiFailure(response.status, data?.error ?? "Something went wrong at the front desk.");
  }
  return data;
}

export const api = {
  room: () => call<RoomInfo>("/api/room"),
  availability: (from: string, to: string) =>
    call<{ nights: Night[] }>(`/api/availability?from=${from}&to=${to}`).then((d) => d.nights),
  bookings: () => call<{ bookings: Booking[] }>("/api/bookings").then((d) => d.bookings),
  booking: (id: string) => call<Booking>(`/api/bookings/${encodeURIComponent(id)}`),
  create: (body: { guestName: string; checkIn: string; checkOut: string; hold?: boolean; waitlist?: boolean }) =>
    call<Booking>("/api/bookings", "POST", body),
  confirm: (id: string) => call<Booking>(`/api/bookings/${encodeURIComponent(id)}/confirm`, "POST"),
  move: (id: string, checkIn: string, checkOut: string) =>
    call<Booking>(`/api/bookings/${encodeURIComponent(id)}`, "PATCH", { checkIn, checkOut }),
  cancel: (id: string) => call<Booking>(`/api/bookings/${encodeURIComponent(id)}`, "DELETE"),
};

// ── small date and money helpers, all in UTC like the server ──

export const todayUtc = () => new Date().toISOString().slice(0, 10);

const DAY = 86_400_000;
export const toDay = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY);
export const fromDay = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
export const addDays = (date: string, n: number) => fromDay(toDay(date) + n);

export const money = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

export const niceDate = (date: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );

/** What a cancellation would pay back, by the hotel's rules. */
export function refundFor(totalPrice: number, checkIn: string, today: string): number {
  const days = toDay(checkIn) - toDay(today);
  if (days >= 7) return totalPrice;
  if (days >= 2) return Math.floor(totalPrice / 2);
  return 0;
}
