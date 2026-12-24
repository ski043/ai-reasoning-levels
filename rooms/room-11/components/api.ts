import type { Booking } from "@/lib/booking/service";

export type { Booking };

export interface RoomInfo {
  name: string;
  description: string;
  pricePerNight: number;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("The hotel can't be reached just now. Please try again.", 0);
  }
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok || data === null) throw new ApiError(data?.error ?? "Something went wrong. Please try again.", res.status);
  return data as T;
}

const one = (id: string) => `/api/bookings/${encodeURIComponent(id)}`;

export const api = {
  room: () => request<RoomInfo>("GET", "/api/room"),
  availability: (from: string, to: string) =>
    request<{ nights: { date: string; available: boolean }[] }>("GET", `/api/availability?from=${from}&to=${to}`),
  bookings: () => request<{ bookings: Booking[] }>("GET", "/api/bookings"),
  create: (body: { guestName: string; checkIn: string; checkOut: string; hold?: boolean; waitlist?: boolean }) =>
    request<Booking>("POST", "/api/bookings", body),
  confirm: (id: string) => request<Booking>("POST", `${one(id)}/confirm`),
  move: (id: string, checkIn: string, checkOut: string) => request<Booking>("PATCH", one(id), { checkIn, checkOut }),
  cancel: (id: string) => request<Booking>("DELETE", one(id)),
};
