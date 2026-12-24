/* The guest's side of the booking API described in SPEC.md. */

export type BookingStatus = "held" | "confirmed" | "waiting" | "cancelled" | "expired";

export interface Booking {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: BookingStatus;
  holdExpiresAt: string | null;
  refundAmount: number;
}

export interface Room {
  name: string;
  description: string;
  pricePerNight: number;
}

export interface Night {
  date: string;
  available: boolean;
}

export interface Dates {
  checkIn: string;
  checkOut: string;
}

export interface NewBooking extends Dates {
  guestName: string;
  hold?: boolean;
  waitlist?: boolean;
}

export class ApiError extends Error {
  /** HTTP status, or 0 when no answer arrived at all. */
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** A stay that is still ahead of the guest, as opposed to one for the closed pages. */
export const isLive = ({ status, checkIn, checkOut }: Booking, today: string): boolean =>
  status === "held" || (status === "confirmed" && checkOut > today) || (status === "waiting" && checkIn >= today);

/** No answer, a server fault or a garbled reply: a change may have been made all the same. */
export const uncertain = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 0 || error.status >= 500 || error.status < 300);

const TIMEOUT_MS = 12_000;

/* The server decides what time it is; correct for a guest clock that is far off. */
let clockOffset = 0;
export const serverNow = (): number => Date.now() + clockOffset;

async function call(path: string, method = "GET", body?: unknown): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  let data: unknown = null;
  try {
    response = await fetch(path, {
      method,
      cache: "no-store",
      signal: controller.signal,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const stamp = Date.parse(response.headers.get("date") ?? "");
    if (!Number.isNaN(stamp)) clockOffset = Math.abs(stamp - Date.now()) > 5000 ? stamp - Date.now() : 0;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  } catch {
    throw new ApiError(0, "We couldn’t reach the front desk. Please check your connection and try again.");
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    const message = (data as { error?: unknown } | null)?.error;
    throw new ApiError(
      response.status,
      typeof message === "string" && message ? message : `The front desk could not do that (error ${response.status}).`,
    );
  }
  if (data === null || typeof data !== "object") throw unreadable(response.status);
  return data;
}

const unreadable = (status = 200) => new ApiError(status, "The front desk sent a reply we couldn’t read. Please try again.");

function asBooking(data: unknown): Booking {
  const b = data as Partial<Booking> | null;
  if (!b || typeof b.id !== "string" || typeof b.status !== "string" || typeof b.checkIn !== "string" || typeof b.checkOut !== "string") {
    throw unreadable();
  }
  return b as Booking;
}

const bookingPath = (id: string) => `/api/bookings/${encodeURIComponent(id)}`;

export const api = {
  async room(): Promise<Room> {
    const room = (await call("/api/room")) as Room;
    if (typeof room.name !== "string" || typeof room.pricePerNight !== "number") throw unreadable();
    return room;
  },
  async availability(from: string, to: string): Promise<Night[]> {
    const data = (await call(`/api/availability?from=${from}&to=${to}`)) as { nights?: unknown };
    if (!Array.isArray(data.nights)) throw unreadable();
    return data.nights as Night[];
  },
  async list(): Promise<Booking[]> {
    const data = (await call("/api/bookings")) as { bookings?: unknown };
    if (!Array.isArray(data.bookings)) throw unreadable();
    return data.bookings as Booking[];
  },
  get: async (id: string) => asBooking(await call(bookingPath(id))),
  create: async (request: NewBooking) => asBooking(await call("/api/bookings", "POST", request)),
  confirm: async (id: string) => asBooking(await call(`${bookingPath(id)}/confirm`, "POST")),
  change: async (id: string, dates: Dates) => asBooking(await call(bookingPath(id), "PATCH", dates)),
  cancel: async (id: string) => asBooking(await call(bookingPath(id), "DELETE")),
};
