import { useEffect, useState } from "react";
import { DAY, dateKey, type Booking } from "@/lib/room";

export const formatPrice = (amount: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: amount % 100 ? 2 : 0,
  }).format(amount / 100);
const dayFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
export const showDate = (date: string) => dayFormat.format(new Date(date));
export const shift = (date: string, days: number) => dateKey(Date.parse(date) + days * DAY);
export const firstOf = (date: string) => date.slice(0, 7) + "-01";
export function monthAfter(first: string, months: number) {
  const date = new Date(first);
  date.setUTCMonth(date.getUTCMonth() + months);
  return dateKey(date.getTime());
}

export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch("/api/" + path, { cache: "no-store", ...options }).catch(() => {
    throw new RequestError(0, "Couldn’t reach the front desk. Please try again.");
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data)
    throw new RequestError(
      response.status,
      data?.error || "We couldn’t check that stay. Please try again.",
    );
  return data as T;
}

// Only remember booking references. A cross-origin embedding can deny access
// to storage, so the same controls also work with an in-memory collection.
const references = new Map<string, number>();
const keyPrefix = "aurelia.stay.";
export function remember(booking: Booking) {
  const time = Date.now();
  references.set(booking.id, time);
  try {
    localStorage.setItem(keyPrefix + booking.id, String(time));
  } catch {
    /* private browsing */
  }
}
function saved() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(keyPrefix)) {
        const id = key.slice(keyPrefix.length);
        if (/^[a-z0-9-]+$/i.test(id)) references.set(id, Number(localStorage.getItem(key)) || 0);
      }
    }
  } catch {
    /* Use the current page's references. */
  }
  return [...references].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

export function useStays(refresh: number, enabled: boolean) {
  const [stays, setStays] = useState<Booking[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    const { signal } = abort;
    let loading = false;
    async function load() {
      if (loading) return;
      loading = true;
      try {
        // Query just this browser's stays, in small batches. Other guests'
        // records never need to travel to the reservation sheet.
        const ids = saved();
        const data: Booking[] = [];
        for (let i = 0; i < ids.length && !signal.aborted; i += 4) {
          const batch = await Promise.all(
            ids.slice(i, i + 4).map(async (id) => {
              try {
                return await request<Booking>("bookings/" + id, { signal });
              } catch (e) {
                if (e instanceof RequestError && e.status === 404) return undefined;
                throw e;
              }
            }),
          );
          for (const item of batch) if (item) data.push(item);
        }
        if (!signal.aborted) {
          setStays(data);
          setError("");
        }
      } catch (e) {
        if (!signal.aborted) setError((e as Error).message);
      } finally {
        loading = false;
      }
    }
    void load();
    const interval = setInterval(load, 4500);
    window.addEventListener("focus", load);
    window.addEventListener("storage", load);
    return () => {
      abort.abort();
      clearInterval(interval);
      window.removeEventListener("focus", load);
      window.removeEventListener("storage", load);
    };
  }, [refresh, enabled]);
  return { stays, error };
}

export type Dates = { checkIn: string; checkOut: string };
type Night = { date: string; available: boolean };

export function useNights(
  from: string,
  to: string,
  selection: Dates | null,
  refresh: number,
  enabled: boolean,
) {
  const checkIn = selection?.checkIn ?? "",
    checkOut = selection?.checkOut ?? "";
  const queryKey = [from, to, checkIn, checkOut, refresh].join("/");
  const [answer, setAnswer] = useState<{ key: string; busy?: Set<string>; error?: string }>();
  useEffect(() => {
    if (!enabled) return;
    let active = true,
      loading = false;
    async function load() {
      if (loading) return;
      loading = true;
      const range = (start: string, end: string) =>
        request<{ nights: Night[] }>("availability?from=" + start + "&to=" + end);
      try {
        const queries = [range(from, to)];
        if (checkIn && (checkIn < from || checkOut > to)) queries.push(range(checkIn, checkOut));
        const result = await Promise.all(queries);
        if (!active) return;
        const occupied = new Set<string>();
        for (const { nights } of result)
          for (const night of nights) if (!night.available) occupied.add(night.date);
        setAnswer({ key: queryKey, busy: occupied });
      } catch (e) {
        if (active) setAnswer({ key: queryKey, error: (e as Error).message });
      } finally {
        loading = false;
      }
    }
    void load();
    const interval = setInterval(load, 4800);
    window.addEventListener("focus", load);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener("focus", load);
    };
  }, [from, to, checkIn, checkOut, queryKey, enabled]);
  return answer?.key === queryKey ? answer : undefined;
}
