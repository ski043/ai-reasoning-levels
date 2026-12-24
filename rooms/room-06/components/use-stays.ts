"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { hotel, Refused, type Booking } from "@/lib/booking/client";

const KEY = "the-drowned-light:stays";

// Storage can be switched off, or blocked inside an iframe. Then the list lasts as long as the page.
function read(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}
function write(ids: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {}
}

/** The stays this browser made or looked up, newest first, kept in step with the hotel. */
export function useStays(onServed: (stay: Booking) => void) {
  const [stays, setStays] = useState<Booking[]>([]);
  const ids = useRef<string[]>([]), last = useRef(new Map<string, Booking>()), served = useRef(onServed);
  useEffect(() => { served.current = onServed; });

  const show = useCallback(() => setStays(ids.current.flatMap((id) => last.current.get(id) ?? [])), []);

  const put = useCallback((stay: Booking) => {
    if (!ids.current.includes(stay.id)) ids.current = [stay.id, ...ids.current];
    last.current.set(stay.id, stay);
    write(ids.current);
    show();
  }, [show]);

  const forget = useCallback((id: string) => {
    ids.current = ids.current.filter((other) => other !== id);
    last.current.delete(id);
    write(ids.current);
    show();
  }, [show]);

  const refresh = useCallback(async () => {
    await Promise.all(ids.current.map(async (id) => {
      try {
        const now = await hotel.find(id), before = last.current.get(id);
        if (!ids.current.includes(id)) return;
        last.current.set(id, now);
        if (before?.status === "waiting" && now.status === "confirmed") served.current(now);
      } catch (error) {
        if (error instanceof Refused && error.status === 404) ids.current = ids.current.filter((other) => other !== id);
      }
    }));
    show();
  }, [show]);

  useEffect(() => {
    ids.current = read();
    void refresh();
  }, [refresh]);

  return { stays, put, forget, refresh };
}
