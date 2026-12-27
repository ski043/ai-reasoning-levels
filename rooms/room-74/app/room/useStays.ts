"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiFailure, forgetId, rememberedIds, rememberId, niceDate, type Booking } from "./api";

/** The guest's own stays, kept fresh, with a word when one changes by itself. */
export function useStays(onNews: (text: string, good: boolean) => void) {
  const [stays, setStays] = useState<Booking[]>([]);
  const seen = useRef(new Map<string, string>());
  const news = useRef(onNews);
  news.current = onNews;

  const note = useCallback((booking: Booking) => {
    const before = seen.current.get(booking.id);
    seen.current.set(booking.id, booking.status);
    if (before === "waiting" && booking.status === "confirmed") {
      news.current(`Wonderful news: your waiting-list stay from ${niceDate(booking.checkIn)} is now confirmed.`, true);
    } else if (before === "held" && booking.status === "expired") {
      news.current(`Your hold for ${niceDate(booking.checkIn)} has run out.`, false);
    }
  }, []);

  const refresh = useCallback(async () => {
    const results = await Promise.all(
      rememberedIds().map(async (id) => {
        try {
          return await api<Booking>(`/api/bookings/${encodeURIComponent(id)}`);
        } catch (error) {
          if (error instanceof ApiFailure && error.status === 404) forgetId(id);
          return null;
        }
      }),
    );
    const found = results.filter((b): b is Booking => b !== null);
    found.forEach(note);
    // newest first
    setStays((previous) => {
      const failed = previous.filter((p) => rememberedIds().includes(p.id) && !found.some((f) => f.id === p.id));
      const all = [...found, ...failed];
      const order = rememberedIds();
      return all.sort((a, b) => order.indexOf(b.id) - order.indexOf(a.id));
    });
  }, [note]);

  /** Take in a booking the server has just sent us. */
  const keep = useCallback(
    (booking: Booking) => {
      if (!rememberedIds().includes(booking.id)) rememberId(booking.id);
      note(booking);
      setStays((previous) =>
        previous.some((p) => p.id === booking.id)
          ? previous.map((p) => (p.id === booking.id ? booking : p))
          : [booking, ...previous],
      );
    },
    [note],
  );

  const forget = useCallback((id: string) => {
    forgetId(id);
    setStays((previous) => previous.filter((p) => p.id !== id));
  }, []);

  const active = stays.some((s) => s.status === "waiting" || s.status === "held");
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(refresh, active ? 4000 : 20000);
    return () => window.clearInterval(timer);
  }, [refresh, active]);

  return { stays, refresh, keep, forget };
}

export type Stays = ReturnType<typeof useStays>;
