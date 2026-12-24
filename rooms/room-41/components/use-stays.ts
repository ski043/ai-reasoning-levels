"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { daysBetween, fromDayNumber, nightsBetween, toDayNumber, utcDate } from "@/lib/booking/dates";
import type { Booking, Night, Stay } from "@/lib/booking/types";

const STORE = "lantern-room.stays";
const REFERENCE = /^LR(-[0-9A-Z]{5}){3}$/;
const STATUSES = new Set<unknown>(["held", "confirmed", "waiting", "cancelled", "expired"]);

export class DeskError extends Error {
  /** 0 when the desk could not be reached at all. */
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Difference between the hotel's clock and this computer's, so countdowns are honest. */
let skew = 0;

async function ask<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  const sent = Date.now();
  try {
    response = await fetch(path, {
      method,
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new DeskError(0, "The hotel did not answer. Check the connection and try again.");
  }
  const date = Date.parse(response.headers.get("Date") ?? "");
  // The header is cut to whole seconds, so only believe a real difference.
  if (Number.isFinite(date)) {
    const off = date + 500 - (sent + Date.now()) / 2;
    skew = Math.abs(off) > 1500 ? off : 0;
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = data && typeof data === "object" && "error" in data ? String(data.error) : "The hotel could not do that just now. Please try again.";
    throw new DeskError(response.status, message);
  }
  return data as T;
}

const path = (id: string, action = "") => `/api/bookings/${encodeURIComponent(id)}${action}`;

async function askBooking(path: string, method = "GET", body?: unknown): Promise<Booking> {
  const data = await ask<Partial<Booking> | null>(path, method, body);
  if (typeof data?.id === "string" && STATUSES.has(data.status)) return data as Booking;
  throw new DeskError(502, "The hotel gave an answer that makes no sense. Please try again.");
}

/** Send a change. If the answer is lost, look whether the change was made before calling it a failure. */
async function change(id: string, done: (b: Booking) => boolean, action: string, method: string, body?: unknown): Promise<Booking> {
  try {
    return await askBooking(path(id, action), method, body);
  } catch (error) {
    if (!(error instanceof DeskError) || error.status !== 0) throw error;
    const now = await askBooking(path(id)).catch(() => null);
    if (now && done(now)) return now;
    throw error;
  }
}

/** References kept in this browser. Every open tab shares the list. */
function remembered(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return []; // Private windows and some frames have no storage.
  }
}

function remember(ids: string[]) {
  try {
    localStorage.setItem(STORE, JSON.stringify(ids));
  } catch {
    // The stays still live in the hotel's book; the guest can look them up by reference.
  }
}

export interface News {
  tone: "good" | "bad";
  text: string;
}

export interface Desk {
  /** The guest's own stays, newest first. */
  stays: Booking[];
  /** Nights the hotel has told us about: true when free. */
  nights: ReadonlyMap<string, boolean>;
  register: Night[] | null;
  /** The hotel's clock. */
  now: number;
  today: string;
  /** Set when the hotel cannot be reached. */
  offline: boolean;
  /** How many remembered stays the hotel has not told us about yet. */
  missing: number;
  /** An action of the guest is on its way to the hotel. */
  busy: boolean;
  /** The last thing that happened to a stay while the guest was not acting on it. */
  news: News | null;
  book(name: string, stay: Stay, how: "book" | "hold" | "wait"): Promise<Booking>;
  confirm(id: string): Promise<Booking>;
  move(id: string, stay: Stay): Promise<Booking>;
  /** Cancels only what the guest was asked about: a stay that has changed since is left alone. */
  cancel(asked: Booking): Promise<Booking>;
  find(id: string): Promise<Booking>;
  forget(id: string): void;
  /** Make sure the nights up to this date are known. */
  reach(date: string): void;
}

export function useStays(open: boolean, onNews: (text: string) => void): Desk {
  const [now, setNow] = useState(0);
  const [stays, setStays] = useState<Booking[]>([]);
  const [register, setRegister] = useState<Night[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [until, setUntil] = useState(400);
  const [news, setNews] = useState<News | null>(null);
  const [missing, setMissing] = useState(0);
  const [busy, setBusy] = useState(false);
  const ids = useRef<string[]>([]);
  const known = useRef(new Map<string, Booking>());
  /** Looks at the hotel's book are numbered, so an old answer never replaces a newer one. */
  const looks = useRef({ last: 0, shown: 0 });
  const announce = useRef<(news: News) => void>(() => {});
  useEffect(() => {
    announce.current = (next) => {
      setNews(next);
      onNews(next.text);
    };
  });
  const today = now ? utcDate(now) : "";

  const show = useCallback(() => {
    const list = ids.current.map((id) => known.current.get(id)).filter((b) => b !== undefined);
    setStays(list);
    setMissing(ids.current.length - list.length);
  }, []);

  const rewrite = useCallback((edit: (ids: string[]) => string[]) => {
    // Another tab may have added a stay a moment ago.
    ids.current = edit([...new Set([...remembered(), ...ids.current])]);
    remember(ids.current);
  }, []);

  const keep = useCallback((booking: Booking) => {
    looks.current.shown = ++looks.current.last;
    known.current.set(booking.id, booking);
    if (!ids.current.includes(booking.id)) rewrite((all) => [booking.id, ...all.filter((id) => id !== booking.id)]);
    show();
    return booking;
  }, [rewrite, show]);

  const refresh = useCallback(async () => {
    const look = ++looks.current.last;
    const from = utcDate(Date.now() + skew);
    setNow(Date.now() + skew);
    try {
      const [{ nights }, ...found] = await Promise.all([
        ask<{ nights: Night[] }>(`/api/availability?from=${from}&to=${fromDayNumber(toDayNumber(from) + until)}`),
        ...ids.current.map((id) => askBooking(path(id)).catch((error: unknown) => {
          // Only forget a stay when the hotel says it does not exist.
          if (error instanceof DeskError && error.status === 404) return id;
          throw error;
        })),
      ]);
      setOffline(false);
      if (look > looks.current.shown) {
        looks.current.shown = look;
        const gone = found.filter((b) => typeof b === "string");
        if (gone.length) rewrite((all) => all.filter((id) => !gone.includes(id)));
        for (const next of found) {
          if (typeof next === "string") continue;
          const before = known.current.get(next.id);
          known.current.set(next.id, next);
          if (before?.status === "waiting" && next.status === "confirmed") announce.current({ tone: "good", text: "A night came free. Your place on the waiting list is now a booking." });
          if (before?.status === "held" && next.status === "expired") {
            const free = new Map(nights.map((n) => [n.date, n.available]));
            const all = nightsBetween(next.checkIn, next.checkOut).every((n) => free.get(n));
            announce.current({ tone: "bad", text: all ? "Your hold ran out, and the nights are free again." : "Your hold ran out." });
          }
        }
        setRegister(nights);
        show();
      }
    } catch {
      setOffline(true);
    }
    setNow(Date.now() + skew);
  }, [until, rewrite, show]);

  const urgent = stays.some((s) => s.status === "held" || s.status === "waiting");
  useEffect(() => {
    if (!ids.current.length) ids.current = remembered();
    const first = setTimeout(() => {
      show();
      void refresh();
    }, 0);
    const every = setInterval(() => {
      if (!document.hidden) void refresh();
    }, open ? 6_000 : urgent ? 12_000 : 45_000);
    const back = () => {
      if (!document.hidden) void refresh();
    };
    const elsewhere = (e: StorageEvent) => {
      if (e.key !== STORE && e.key !== null) return;
      ids.current = remembered();
      show();
      void refresh();
    };
    document.addEventListener("visibilitychange", back);
    addEventListener("storage", elsewhere);
    return () => {
      clearTimeout(first);
      clearInterval(every);
      document.removeEventListener("visibilitychange", back);
      removeEventListener("storage", elsewhere);
    };
  }, [refresh, show, open, urgent]);

  // The countdown, and a look at the book the moment a hold should be over.
  const nextExpiry = Math.min(...stays.filter((s) => s.status === "held" && s.holdExpiresAt).map((s) => Date.parse(s.holdExpiresAt!)));
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return;
    const tick = setInterval(() => setNow(Date.now() + skew), 500);
    const over = setTimeout(refresh, Math.min(Math.max(0, nextExpiry - Date.now() - skew) + 250, 2 ** 31 - 1));
    return () => {
      clearInterval(tick);
      clearTimeout(over);
    };
  }, [nextExpiry, refresh]);

  const nights = useMemo(() => new Map(register?.map((n) => [n.date, n.available])), [register]);

  const act = useCallback(async (work: () => Promise<Booking>) => {
    setBusy(true);
    try {
      return keep(await work());
    } finally {
      setBusy(false);
      setNow(Date.now() + skew);
      void refresh();
    }
  }, [keep, refresh]);

  return {
    stays,
    nights,
    register,
    now,
    today,
    offline,
    missing,
    busy,
    news,
    book: useCallback((guestName, stay, how) => act(async () => {
      const seen = new Set(ids.current);
      try {
        return await askBooking("/api/bookings", "POST", { guestName, ...stay, hold: how === "hold", waitlist: how === "wait" });
      } catch (error) {
        if (!(error instanceof DeskError) || error.status !== 0) throw error;
        // The answer was lost, but the booking may not be: look for it before the guest tries twice.
        const all = await ask<{ bookings: Booking[] }>("/api/bookings").catch(() => null);
        const mine = all?.bookings.findLast((b) => b.guestName === guestName.trim() && b.checkIn === stay.checkIn && b.checkOut === stay.checkOut && b.status !== "cancelled" && b.status !== "expired" && !seen.has(b.id));
        if (mine) return mine;
        throw error;
      }
    }), [act]),
    confirm: useCallback((id) => act(() => change(id, (b) => b.status === "confirmed", "/confirm", "POST")), [act]),
    move: useCallback((id, stay) => act(() => change(id, (b) => b.status === "confirmed" && b.checkIn === stay.checkIn && b.checkOut === stay.checkOut, "", "PATCH", stay)), [act]),
    cancel: useCallback((asked) => act(async () => {
      const current = await askBooking(path(asked.id));
      if (current.status !== asked.status) {
        keep(current);
        throw new DeskError(409, "This stay has just changed, so nothing was cancelled. Look at it again before you decide.");
      }
      return change(asked.id, (b) => b.status === "cancelled", "", "DELETE");
    }), [act, keep]),
    find: useCallback((id) => act(async () => {
      const reference = id.trim().toUpperCase();
      if (!REFERENCE.test(reference)) throw new DeskError(400, "A reference looks like LR-XXXXX-XXXXX-XXXXX.");
      return askBooking(path(reference));
    }), [act]),
    forget: useCallback((id) => {
      rewrite((all) => all.filter((x) => x !== id));
      show();
    }, [rewrite, show]),
    reach: useCallback((date) => {
      const need = daysBetween(utcDate(Date.now() + skew), date) + 45;
      setUntil((u) => (need > u ? Math.min(need + 370, 36_000) : u));
    }, []),
  };
}
