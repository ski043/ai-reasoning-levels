"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Booking, Night, RoomInfo } from "@/lib/booking/types";
import { DeskError, desk } from "./api";
import { addDays, addMonths, today } from "./format";

const STORAGE = "room-51-stays";

/** Remembers which stays were made in this browser. In a private window or a locked-down iframe it forgets, and that is fine. */
function readMine(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(STORAGE) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export interface Desk {
  room: RoomInfo | null;
  bookings: Booking[];
  mine: ReadonlySet<string>;
  /** Taken nights from today to about a year ahead. */
  taken: ReadonlySet<string>;
  nights: Night[];
  problem: string | null;
  refresh: () => Promise<void>;
  remember: (id: string) => void;
}

/** Keeps the page in step with the booking system: polls it, and asks again exactly when a hold runs out. */
export function useDesk(busy: boolean, onGoodNews: (booking: Booking) => void): Desk {
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [nights, setNights] = useState<Night[]>([]);
  const [mine, setMine] = useState<ReadonlySet<string>>(() => new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const seen = useRef(new Map<string, Booking["status"]>());
  const latest = useRef(0);
  const goodNews = useRef(onGoodNews);
  const mineRef = useRef(mine);
  useEffect(() => {
    goodNews.current = onGoodNews;
    mineRef.current = mine;
  });

  useEffect(() => setMine(new Set(readMine())), []);

  const remember = useCallback((id: string) => {
    setMine((old) => {
      const next = new Set(old).add(id);
      try {
        localStorage.setItem(STORAGE, JSON.stringify([...next]));
      } catch {}
      return next;
    });
  }, []);

  const refresh = useCallback(async () => {
    const ticket = ++latest.current;
    const from = today();
    try {
      const [info, all, free] = await Promise.all([desk.room(), desk.bookings(), desk.nights(from, addDays(`${addMonths(from.slice(0, 7), 13)}-01`, 40))]);
      if (ticket !== latest.current) return;
      for (const b of all) {
        if (mineRef.current.has(b.id) && seen.current.get(b.id) === "waiting" && b.status === "confirmed") goodNews.current(b);
        seen.current.set(b.id, b.status);
      }
      setRoom(info);
      setBookings(all);
      setNights(free);
      setProblem(null);
    } catch (error) {
      if (ticket === latest.current) setProblem(error instanceof DeskError ? error.message : "The front desk is not answering.");
    }
  }, []);

  const nextExpiry = useMemo(() => bookings.reduce((soonest, b) => (b.holdExpiresAt ? Math.min(soonest, Date.parse(b.holdExpiresAt)) : soonest), Infinity), [bookings]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => document.visibilityState === "visible" && void refresh(), busy ? 4000 : 20_000);
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [busy, refresh]);

  useEffect(() => {
    if (nextExpiry === Infinity) return;
    const wait = nextExpiry - Date.now();
    if (wait > 2 ** 31 - 1) return;
    const timer = setTimeout(() => void refresh(), Math.max(250, wait + 60));
    return () => clearTimeout(timer);
  }, [nextExpiry, refresh]);

  const taken = useMemo(() => new Set(nights.filter((n) => !n.available).map((n) => n.date)), [nights]);
  return { room, bookings, mine, taken, nights, problem, refresh, remember };
}
