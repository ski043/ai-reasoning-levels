// The guest's side of the booking API. Guests send names and dates only; prices
// always come from the server.

import type { Booking, Night } from "../../lib/booking/store.ts";

export type { Booking, Night, Status } from "../../lib/booking/store.ts";

export type Room = {
  name: string;
  description: string;
  pricePerNight: number;
};

export class ApiError extends Error {
  /** HTTP status, or 0 when the server could not be reached at all. */
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const UNREACHABLE =
  "We couldn’t reach the front desk. Please check your connection and try again.";
const GARBLED =
  "Something went wrong at the front desk. Please try again in a moment.";
const TIMEOUT_MS = 15_000;

// Hold countdowns and "today" follow the hotel's clock, not the guest's, in case
// the two disagree. The Date header only has whole seconds, so small differences
// are ignored.
let clockSkew = 0;

export function serverNow(): number {
  return Date.now() + clockSkew;
}

function noteClock(header: string | null): void {
  const at = header ? Date.parse(header) : Number.NaN;
  if (!Number.isFinite(at)) return;
  const skew = at + 500 - Date.now();
  clockSkew = Math.abs(skew) > 3000 ? skew : 0;
}

/** In a sandboxed frame our requests must carry the page's key (see proxy.ts). */
export function apiUrl(path: string): string {
  if (window.origin !== "null") return path;
  const key = document.querySelector<HTMLMetaElement>('meta[name="room53-frame"]')?.content ?? "";
  return `${path}${path.includes("?") ? "&" : "?"}frame=${encodeURIComponent(key)}`;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(apiUrl(path), {
      method,
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    noteClock(response.headers.get("date"));
    const text = await response.text();
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  } catch {
    throw new ApiError(0, UNREACHABLE);
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    const message = (data as { error?: unknown } | null)?.error;
    throw new ApiError(
      response.status,
      typeof message === "string" && message ? message : GARBLED,
    );
  }
  if (typeof data !== "object" || data === null) {
    throw new ApiError(response.status, GARBLED);
  }
  return data as T;
}

const one = (id: string) => `/api/bookings/${encodeURIComponent(id)}`;

export const api = {
  room: () => call<Room>("GET", "/api/room"),
  availability: (from: string, to: string) =>
    call<{ nights: Night[] }>("GET", `/api/availability?from=${from}&to=${to}`).then(
      (r) => r.nights,
    ),
  get: (id: string) => call<Booking>("GET", one(id)),
  create: (body: {
    guestName: string;
    checkIn: string;
    checkOut: string;
    hold?: boolean;
    waitlist?: boolean;
  }) => call<Booking>("POST", "/api/bookings", body),
  confirm: (id: string) => call<Booking>("POST", `${one(id)}/confirm`),
  move: (id: string, checkIn: string, checkOut: string) =>
    call<Booking>("PATCH", one(id), { checkIn, checkOut }),
  cancel: (id: string) => call<Booking>("DELETE", one(id)),
};
