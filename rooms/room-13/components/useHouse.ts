"use client";

/** Keeps the page's copy of the booking book up to date. */
import { useCallback, useEffect, useRef, useState } from "react";
import { hotel, Refused, type Booking, type Night, type RoomInfo } from "@/lib/booking/client";
import { addDays, todayUtc } from "@/lib/room/dates";

export type House = {
  today: string;
  room: RoomInfo | null;
  bookings: Booking[];
  /** Every night from the start of this month, a year and more ahead. */
  nights: Night[];
  /** Set while the front desk cannot be reached. */
  trouble: string | null;
  refresh: () => Promise<void>;
};

export function useHouse(horizon: string, brisk: boolean): House {
  const [book, setBook] = useState<Pick<House, "today" | "room" | "bookings" | "nights">>(() => ({
    today: todayUtc(),
    room: null,
    bookings: [],
    nights: [],
  }));
  const [trouble, setTrouble] = useState<string | null>(null);
  const latest = useRef(0);
  const seen = useRef("");

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    const today = todayUtc();
    const from = `${today.slice(0, 8)}01`;
    const usual = addDays(today, 400);
    try {
      const [room, bookings, nights] = await Promise.all([
        hotel.room(),
        hotel.bookings(),
        hotel.availability(from, horizon > usual ? horizon : usual),
      ]);
      // an older answer must not overwrite a newer one
      if (request !== latest.current) return;
      const next = { today, room, bookings, nights };
      const text = JSON.stringify(next);
      if (text !== seen.current) {
        seen.current = text;
        setBook(next);
      }
      setTrouble(null);
    } catch (error) {
      if (request !== latest.current) return;
      setTrouble(error instanceof Refused ? error.message : "The booking book would not open.");
    }
  }, [horizon]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), brisk ? 4000 : 12000);
    const woken = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", woken);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", woken);
    };
  }, [refresh, brisk]);

  return { ...book, trouble, refresh };
}
