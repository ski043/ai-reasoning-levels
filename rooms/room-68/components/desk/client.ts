import type { Booking, Night, RoomInfo } from "@/lib/booking/types";

/** The hotel's own clock, as far as we can tell from its answers. */
let ahead = 0;
export const hotelNow = () => Date.now() + ahead;
export const today = () => new Date(hotelNow()).toISOString().slice(0, 10);

export class DeskError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method, cache: "no-store", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new DeskError(0, "The front desk does not answer. Please try again.");
  }
  const date = Date.parse(response.headers.get("date") ?? "");
  // The header has whole seconds only, so ignore small differences.
  if (!Number.isNaN(date)) ahead = Math.abs(date + 500 - Date.now()) > 2000 ? date + 500 - Date.now() : 0;
  const answer = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !answer) throw new DeskError(response.status, answer?.error ?? "Something went wrong at the front desk. Please try again.");
  return answer;
}

export interface Request {
  guestName: string;
  checkIn: string;
  checkOut: string;
  hold?: boolean;
  waitlist?: boolean;
}

const of = (id: string) => `/api/bookings/${encodeURIComponent(id)}`;

export const desk = {
  room: () => call<RoomInfo>("/api/room"),
  nights: (from: string, to: string) => call<{ nights: Night[] }>(`/api/availability?from=${from}&to=${to}`).then((r) => r.nights),
  book: (request: Request) => call<Booking>("/api/bookings", "POST", request),
  find: (id: string) => call<Booking>(of(id)),
  confirm: (id: string) => call<Booking>(`${of(id)}/confirm`, "POST"),
  move: (id: string, checkIn: string, checkOut: string) => call<Booking>(of(id), "PATCH", { checkIn, checkOut }),
  cancel: (id: string) => call<Booking>(of(id), "DELETE"),
};

const KEY = "room-68-stays";

/** Which stays belong to this visitor. Some browsers forbid storage inside a frame; then we forget. */
export const mine = {
  read(): string[] {
    try {
      const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  },
  write(ids: string[]): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(ids));
    } catch {
      // Nothing to be done.
    }
  },
};
