import type { Booking, Night, RoomInfo } from "@/lib/booking/types";
import { shortDate } from "./format";

/** An answer from the front desk that the guest should read. */
export class DeskError extends Error {
  /** Somebody else has one of the nights. */
  readonly taken: boolean;
  constructor(message: string, status = 0) {
    super(message.replace(/\d{4}-\d\d-\d\d/g, shortDate));
    this.taken = status === 409;
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new DeskError("The front desk is not answering. Please check your connection and try again.");
  }
  const json = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || json === null) throw new DeskError(json?.error ?? "Something went wrong at the front desk. Please try again.", response.status);
  return json;
}

const at = (id: string) => `/bookings/${encodeURIComponent(id)}`;

export const desk = {
  room: () => call<RoomInfo>("GET", "/room"),
  nights: async (from: string, to: string) => (await call<{ nights: Night[] }>("GET", `/availability?from=${from}&to=${to}`)).nights,
  bookings: async () => (await call<{ bookings: Booking[] }>("GET", "/bookings")).bookings,
  book: (request: { guestName: string; checkIn: string; checkOut: string; hold?: boolean; waitlist?: boolean }) => call<Booking>("POST", "/bookings", request),
  confirm: (id: string) => call<Booking>("POST", `${at(id)}/confirm`),
  move: (id: string, checkIn: string, checkOut: string) => call<Booking>("PATCH", at(id), { checkIn, checkOut }),
  cancel: (id: string) => call<Booking>("DELETE", at(id)),
};
