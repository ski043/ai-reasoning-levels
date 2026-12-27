/** Talks to the booking system. Every answer is either what was asked for or an error a guest can read. */
import type { Booking } from "@/lib/booking/desk";

export type { Booking };
export type Night = { date: string; available: boolean };
export type RoomFacts = { name: string; description: string; pricePerNight: number };

export class Refused extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function ask<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let answer: Response;
  try {
    answer = await fetch(`/api/${path}`, {
      method,
      cache: "no-store",
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Refused("The front desk does not answer. Please check your connection and try again.", 0);
  }
  const said = await answer.json().catch(() => null);
  if (!answer.ok) throw new Refused(said?.error ?? "Something went wrong at the front desk. Please try again.", answer.status);
  return said as T;
}

const place = (id: string) => `bookings/${encodeURIComponent(id)}`;

export const desk = {
  room: () => ask<RoomFacts>("room"),
  nights: async (from: string, to: string) => (await ask<{ nights: Night[] }>(`availability?from=${from}&to=${to}`)).nights,
  find: (id: string) => ask<Booking>(place(id)),
  book: (stay: { guestName: string; checkIn: string; checkOut: string; hold?: boolean; waitlist?: boolean }) => ask<Booking>("bookings", "POST", stay),
  confirm: (id: string) => ask<Booking>(`${place(id)}/confirm`, "POST"),
  move: (id: string, stay: { checkIn: string; checkOut: string }) => ask<Booking>(place(id), "PATCH", stay),
  cancel: (id: string) => ask<Booking>(place(id), "DELETE"),
};
