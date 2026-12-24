/** The booking API as the browser sees it. */

export type Status = "held" | "confirmed" | "waiting" | "cancelled" | "expired";

export type Booking = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: Status;
  holdExpiresAt: string | null;
  refundAmount: number;
};

export type RoomInfo = { name: string; description: string; pricePerNight: number };
export type Night = { date: string; available: boolean };
export type Stay = { checkIn: string; checkOut: string };

/** The hotel said no, or could not be reached. `message` is fit to show a guest. */
export class Refused extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      cache: "no-store",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Refused("The front desk cannot be reached. Please try again.", 0);
  }
  const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
  if (!response.ok || data === null) {
    const reason = typeof data?.error === "string" ? data.error : `The front desk answered ${response.status}.`;
    throw new Refused(reason, response.status);
  }
  return data as T;
}

const one = (id: string) => `/api/bookings/${encodeURIComponent(id)}`;

export const hotel = {
  room: () => call<RoomInfo>("GET", "/api/room"),
  availability: (from: string, to: string) =>
    call<{ nights: Night[] }>("GET", `/api/availability?from=${from}&to=${to}`).then((r) => r.nights),
  bookings: () => call<{ bookings: Booking[] }>("GET", "/api/bookings").then((r) => r.bookings),
  create: (request: Stay & { guestName: string; hold?: boolean; waitlist?: boolean }) =>
    call<Booking>("POST", "/api/bookings", request),
  confirm: (id: string) => call<Booking>("POST", `${one(id)}/confirm`),
  move: (id: string, stay: Stay) => call<Booking>("PATCH", one(id), stay),
  cancel: (id: string) => call<Booking>("DELETE", one(id)),
};

/** What a confirmed stay would get back if cancelled today. */
export function refundIfCancelled(totalPrice: number, daysUntilCheckIn: number) {
  if (daysUntilCheckIn >= 7) return totalPrice;
  if (daysUntilCheckIn >= 2) return Math.floor(totalPrice / 2);
  return 0;
}
