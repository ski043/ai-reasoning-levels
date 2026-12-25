import { DAY, dayOf, isoDate, type Booking } from "@/lib/stays";

export const money = (cents: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);

export function dateLabel(day: number, style: "full" | "month" | "short" | "weekday" = "short") {
  const format: Intl.DateTimeFormatOptions =
    style === "full"
      ? { dateStyle: "long" }
      : style === "month"
        ? { month: "long", year: "numeric" }
        : style === "weekday"
          ? { month: "short", day: "numeric", weekday: "short" }
          : { month: "short", day: "numeric", year: "numeric" };
  return new Date(day * DAY).toLocaleDateString("en-US", { timeZone: "UTC", ...format });
}
export const asDay = (value: string) => dayOf(Date.parse(value + "T00:00:00Z"));
export const duration = (stay: Booking) => asDay(stay.checkOut) - asDay(stay.checkIn);
export const plural = (n: number) => n + " night" + (n === 1 ? "" : "s");
export const reference = (id: string) => "/bookings/" + encodeURIComponent(id);
export const search = (first: number, end: number) =>
  "/availability?from=" + isoDate(first) + "&to=" + isoDate(end);

export class RequestError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function service<T>(
  path: string,
  method = "GET",
  payload?: object,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch("/api" + path, {
    method,
    signal,
    cache: "no-store",
    ...(payload ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) } : {}),
  });
  const data = await response.json();
  if (!response.ok) throw new RequestError(response.status, data.error);
  return data;
}
export function readable(error: unknown) {
  return error instanceof RequestError ? error.message : "Unable to reach reservations. Please try again.";
}

// Keep references only. A reference can also be entered on a different browser,
// or in a hotel iframe where storage is disabled by the browser.
const storageKey = "northstar-stays-40";
let session: string[] = [];
export function remembered() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || "[]");
    if (Array.isArray(stored))
      session = [
        ...new Set([...session, ...stored.filter((id) => typeof id === "string" && id.length > 0)]),
      ];
  } catch {
    /* In-memory references still work for this visit. */
  }
  return session;
}
export function remember(id: string) {
  session = [id, ...remembered().filter((item) => item !== id)];
  try {
    localStorage.setItem(storageKey, JSON.stringify(session));
  } catch {
    /* Storage may be unavailable inside an iframe. */
  }
  return session;
}
