import type { Booking } from "@/lib/store";
export type { Booking };
export interface Night { date: string; available: boolean }
export interface RoomInfo { name: string; description: string; pricePerNight: number }

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
  } catch {
    throw new ApiError(0, "The front desk is not answering. Check that the hotel is running and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? "Something went wrong. Please try again.");
  return data as T;
}

const at = (id: string) => `/bookings/${encodeURIComponent(id)}`;
export const api = {
  room: () => call<RoomInfo>("GET", "/room"),
  nights: (from: string, to: string) => call<{ nights: Night[] }>("GET", `/availability?from=${from}&to=${to}`).then((r) => r.nights),
  book: (b: { guestName: string; checkIn: string; checkOut: string; hold?: boolean; waitlist?: boolean }) => call<Booking>("POST", "/bookings", b),
  get: (id: string) => call<Booking>("GET", at(id)),
  confirm: (id: string) => call<Booking>("POST", `${at(id)}/confirm`),
  move: (id: string, checkIn: string, checkOut: string) => call<Booking>("PATCH", at(id), { checkIn, checkOut }),
  cancel: (id: string) => call<Booking>("DELETE", at(id)),
};

const KEY = "low-tide-stays";
let memory: string[] = [];
/** References of stays made in this browser. Falls back to memory where storage is blocked. */
export const mine = {
  read(): string[] {
    try { const v = JSON.parse(localStorage.getItem(KEY) ?? "[]"); if (Array.isArray(v)) memory = v.filter((x) => typeof x === "string"); } catch { /* private window or iframe */ }
    return memory;
  },
  write(ids: string[]) {
    memory = ids;
    try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* kept in memory */ }
  },
};

export const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
export const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const long = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
