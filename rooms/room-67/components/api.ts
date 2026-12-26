import type { Booking, Night } from "@/lib/types";

/** An error whose message is meant for the guest. */
export class DeskError extends Error {}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new DeskError("The front desk cannot be reached. Please try again in a moment.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new DeskError(data?.error ?? "Something went wrong at the front desk. Please try again.");
  return data as T;
}

const at = (id: string) => `/bookings/${encodeURIComponent(id)}`;

export const desk = {
  room: () => call<{ name: string; description: string; pricePerNight: number }>("GET", "/room"),
  nights: (from: string, to: string) => call<{ nights: Night[] }>("GET", `/availability?from=${from}&to=${to}`).then((r) => r.nights),
  get: (id: string) => call<Booking>("GET", at(id)),
  create: (b: { guestName: string; checkIn: string; checkOut: string; hold?: boolean; waitlist?: boolean }) => call<Booking>("POST", "/bookings", b),
  confirm: (id: string) => call<Booking>("POST", `${at(id)}/confirm`),
  move: (id: string, checkIn: string, checkOut: string) => call<Booking>("PATCH", at(id), { checkIn, checkOut }),
  cancel: (id: string) => call<Booking>("DELETE", at(id)),
};

const KEY = "keepsake-stays";
let fallback: string[] = [];

/** References of stays made in this browser. Storage can be blocked inside an iframe, so memory is the backup. */
export const remembered = {
  read(): string[] {
    try {
      const ids = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      return Array.isArray(ids) ? ids.filter((i) => typeof i === "string") : [];
    } catch {
      return fallback;
    }
  },
  write(ids: string[]) {
    fallback = ids;
    try {
      localStorage.setItem(KEY, JSON.stringify(ids));
    } catch {}
  },
};
