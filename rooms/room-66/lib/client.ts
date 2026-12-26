import type { Booking } from "./bookings";

export type { Booking };
export interface Night {
  date: string;
  available: boolean;
}

export class RequestError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new RequestError(0, "The front desk is not answering. Check your connection and try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new RequestError(res.status, data?.error ?? "Something went wrong at the front desk. Please try again.");
  return data as T;
}

const id = (b: string) => `/bookings/${encodeURIComponent(b)}`;
export const api = {
  availability: (from: string, to: string) =>
    call<{ nights: Night[] }>("GET", `/availability?from=${from}&to=${to}`).then((r) => r.nights),
  bookings: () => call<{ bookings: Booking[] }>("GET", "/bookings").then((r) => r.bookings),
  booking: (b: string) => call<Booking>("GET", id(b)),
  book: (b: { guestName: string; checkIn: string; checkOut: string; hold?: boolean; waitlist?: boolean }) =>
    call<Booking>("POST", "/bookings", b),
  confirm: (b: string) => call<Booking>("POST", `${id(b)}/confirm`),
  move: (b: string, checkIn: string, checkOut: string) => call<Booking>("PATCH", id(b), { checkIn, checkOut }),
  cancel: (b: string) => call<Booking>("DELETE", id(b)),
};

// ------------------------------------------------------------------- dates

export const DAY = 86_400_000;
export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
export const nightsBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const nice = (d: string, o: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
export const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0 });

// ----------------------------------------------- stays made in this browser

const KEY = "small-hours-stays";
let memory: string[] = []; // storage can be blocked inside an iframe

export function savedStays(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (Array.isArray(v)) memory = [...new Set([...v.filter((x) => typeof x === "string"), ...memory])];
  } catch {
    // keep what we have in memory
  }
  return memory;
}
export function saveStay(b: string) {
  memory = [...new Set([...savedStays(), b])];
  try {
    localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // remembered until the page is closed
  }
}
