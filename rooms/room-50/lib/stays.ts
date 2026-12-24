import { dayOf, formatDate, parseDate } from "./booking/dates.ts";
import type { Booking } from "./booking/store.ts";

/** What the page knows about bookings: the same API as everybody else uses. */

export type Stay = Booking;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const LINE_DOWN = "The line to the front desk is down. Please try again in a moment.";

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, { method, cache: "no-store", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, LINE_DOWN);
  }
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(r.status, data?.error ?? "The front desk did not understand that. Please try again.");
  if (!data) throw new ApiError(0, LINE_DOWN); // the answer broke off half way
  return data as T;
}

const at = (id: string) => `/api/bookings/${encodeURIComponent(id)}`;
export const api = {
  nights: (from: number, to: number) => call<{ nights: { date: string; available: boolean }[] }>("GET", `/api/availability?from=${formatDate(from)}&to=${formatDate(to)}`).then((x) => x.nights),
  book: (guestName: string, checkIn: string, checkOut: string, how: "book" | "hold" | "wait") =>
    call<Stay>("POST", "/api/bookings", { guestName, checkIn, checkOut, ...(how === "hold" ? { hold: true } : how === "wait" ? { waitlist: true } : {}) }),
  get: (id: string) => call<Stay>("GET", at(id)),
  confirm: (id: string) => call<Stay>("POST", `${at(id)}/confirm`),
  move: (id: string, checkIn: string, checkOut: string) => call<Stay>("PATCH", at(id), { checkIn, checkOut }),
  cancel: (id: string) => call<Stay>("DELETE", at(id)),
};

// ------------------------------------------------------------------ dates

export const today = () => dayOf(Date.now());
export const day = (date: string) => parseDate(date)!;
/** Weeks start on a Monday; day 0 was a Thursday. */
export const monday = (d: number) => d - ((((d + 3) % 7) + 7) % 7);

const words = (o: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" });
  return (d: number) => f.format(d * 86_400_000);
};
export const shortDate = words({ weekday: "short", day: "numeric", month: "short" });
export const plainDate = words({ day: "numeric", month: "short" });
export const longDate = words({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const monthYear = words({ month: "short", year: "numeric" });

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const money = (cents: number) => dollars.format(cents / 100);
export const nightsOf = (s: Stay) => day(s.checkOut) - day(s.checkIn);
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What a confirmed guest gets back when they cancel now. The server has the last word. */
export function refundNow(s: Stay) {
  const left = day(s.checkIn) - today();
  return left >= 7 ? s.totalPrice : left >= 2 ? Math.floor(s.totalPrice / 2) : 0;
}

// ----------------------------------------------------- what this browser keeps

const KEY = "deep-midwinter";
type Kept = { stays: string[]; name: string; star: boolean };

/** Inside somebody else's page a browser may refuse to keep anything. Then we simply forget. */
export function kept(): Kept {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { stays: Array.isArray(k.stays) ? k.stays.filter((x: unknown) => typeof x === "string") : [], name: typeof k.name === "string" ? k.name : "", star: !!k.star };
  } catch {
    return { stays: [], name: "", star: false };
  }
}

export function keep(change: Partial<Kept>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...kept(), ...change }));
  } catch {
    // nothing to be done
  }
}
