/** The room's own booking API, as the guest register uses it. */
import { parseDay, formatDay } from "@/lib/dates";
import type { Booking, Night } from "@/lib/types";

export interface Room {
  name: string;
  description: string;
  pricePerNight: number;
}

export class Refused extends Error {}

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
    throw new Refused(
      method === "GET"
        ? "The porter can't be reached just now."
        : "The porter can't be reached. Check “Your stays” before trying again.",
    );
  }
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !data) throw new Refused(data?.error ?? "Something went wrong at the desk. Please try again.");
  return data;
}

export const getRoom = () => call<Room>("/api/room");
export const getNights = async (from: string, to: string) =>
  (await call<{ nights: Night[] }>(`/api/availability?from=${from}&to=${to}`)).nights;
export const getBookings = async () => (await call<{ bookings: Booking[] }>("/api/bookings")).bookings;
export const getBooking = (id: string) => call<Booking>(`/api/bookings/${encodeURIComponent(id)}`);
export const createBooking = (body: {
  guestName: string;
  checkIn: string;
  checkOut: string;
  hold?: boolean;
  waitlist?: boolean;
}) => call<Booking>("/api/bookings", "POST", body);
export const confirmBooking = (id: string) => call<Booking>(`/api/bookings/${encodeURIComponent(id)}/confirm`, "POST");
export const moveBooking = (id: string, checkIn: string, checkOut: string) =>
  call<Booking>(`/api/bookings/${encodeURIComponent(id)}`, "PATCH", { checkIn, checkOut });
export const cancelBooking = (id: string) => call<Booking>(`/api/bookings/${encodeURIComponent(id)}`, "DELETE");

/** Today in UTC, the way the booking system counts it. */
export const todayUtc = () => new Date().toISOString().slice(0, 10);
export const addDays = (date: string, days: number) => formatDay((parseDay(date) ?? 0) + days);
export const daysBetween = (from: string, to: string) => (parseDay(to) ?? NaN) - (parseDay(from) ?? NaN);

const DATE = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const showDate = (date: string) => DATE.format(new Date(`${date}T00:00:00Z`));
export const showMoney = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Private windows and sandboxed frames may forbid storage; the room copes. */
export const remember = {
  read(key: string): string | null {
    try {
      return window.localStorage.getItem(`suite12.${key}`);
    } catch {
      return null;
    }
  },
  write(key: string, value: string) {
    try {
      window.localStorage.setItem(`suite12.${key}`, value);
    } catch {
      // nothing to do: references are also shown on screen
    }
  },
};
