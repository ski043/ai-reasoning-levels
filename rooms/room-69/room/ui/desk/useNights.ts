import { useCallback, useEffect, useState } from "react";
import { desk } from "../api";
import { addDays } from "../words";

export type Nights = ReadonlyMap<string, boolean>;

/** Which nights are free around a month such as "2027-01". Asks again every few seconds while somebody is looking. */
export function useNights(month: string, active: boolean) {
  const [nights, setNights] = useState<Nights>(new Map());
  const [problem, setProblem] = useState("");

  const refresh = useCallback(async () => {
    const first = `${month}-01`;
    try {
      // a stay that begins in this month can end in the next one
      const list = await desk.nights(addDays(first, -31), addDays(first, 75));
      setNights((known) => new Map([...known, ...list.map(({ date, available }) => [date, available] as const)]));
      setProblem("");
    } catch (error) {
      setProblem((error as Error).message);
    }
  }, [month]);

  useEffect(() => {
    if (!active) return;
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [active, refresh]);

  return { nights, problem, refresh };
}
