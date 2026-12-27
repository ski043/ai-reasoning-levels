/** The page's side of the booking API, and the stays this browser remembers. */
export type Status = "held" | "confirmed" | "waiting" | "cancelled" | "expired";

export interface Booking {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: Status;
  holdExpiresAt: string | null;
  refundAmount: number;
}

export interface RoomInfo {
  name: string;
  description: string;
  pricePerNight: number;
}

export interface Night {
  date: string;
  available: boolean;
}

export class ApiFailure extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiFailure("The front desk did not answer. Please check the connection and try again.", 0);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new ApiFailure(data?.error ?? "The front desk could not do that just now.", response.status);
  }
  return data as T;
}

const DAY = 86_400_000;

/** "Today" is today's date in UTC, as the hotel counts it. */
export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
export const nightsBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

export const money = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

export const niceDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

/** What cancelling a confirmed stay would give back today. */
export function refundPreview(totalPrice: number, checkIn: string) {
  const days = nightsBetween(today(), checkIn);
  return days >= 7 ? totalPrice : days >= 2 ? Math.floor(totalPrice / 2) : 0;
}

const KEY = "room74.stays";
let memory: string[] = [];

/** Booking references this browser has seen. Storage may be blocked inside a frame. */
export function rememberedIds(): string[] {
  try {
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    if (Array.isArray(stored)) memory = [...new Set([...memory, ...stored.filter((x) => typeof x === "string")])];
  } catch {
    // keep what is held in memory
  }
  return memory;
}

function store(ids: string[]) {
  memory = ids;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    // remembered until the page is closed
  }
}

export const rememberId = (id: string) => store([...rememberedIds().filter((x) => x !== id), id]);
export const forgetId = (id: string) => store(rememberedIds().filter((x) => x !== id));
