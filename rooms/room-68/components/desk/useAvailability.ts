"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, eachDay } from "@/lib/booking/dates";
import type { Night } from "@/lib/booking/types";
import { desk, today } from "./client";

export interface Availability {
  /** Undefined until the front desk has answered. */
  isFree: (night: string) => boolean | undefined;
  load: (from: string, to: string) => void;
  refresh: () => Promise<void>;
  /** The next five weeks, for the board on the wall. */
  board: Night[];
}

const BOARD = 35;
const EVERY = 12_000;

/** Which nights are free. Asks again regularly, because other guests book too. */
export function useAvailability(): Availability {
  const [known, setKnown] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [first, setFirst] = useState<string | null>(null);
  const wanted = useRef<{ from: string; to: string } | null>(null);

  const refresh = useCallback(async () => {
    const start = today();
    const from = start;
    const to = [addDays(start, BOARD), wanted.current?.to ?? ""].sort().at(-1)!;
    try {
      const nights = await desk.nights(from, to);
      setKnown(new Map(nights.map((n) => [n.date, n.available])));
      setFirst(start);
    } catch {
      // Keep showing what we knew; the next round will try again.
    }
  }, []);

  const load = useCallback((from: string, to: string) => {
    if (wanted.current && wanted.current.to >= to) return;
    wanted.current = { from, to };
    void refresh();
  }, [refresh]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, EVERY);
    return () => clearInterval(timer);
  }, [refresh]);

  return useMemo(() => ({
    isFree: (night: string) => known.get(night),
    load, refresh,
    board: first ? eachDay(first, addDays(first, BOARD)).map((date) => ({ date, available: known.get(date) ?? false })) : [],
  }), [known, load, refresh, first]);
}
