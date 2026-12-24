"use client";

import { useEffect, useRef, useState } from "react";
import { addDays, type Month, longDate, monthName, monthOf, monthsBetween, sameMonth, shift, weeks } from "../lib/client/calendar.ts";

export type Range = { from: string | null; to: string | null };

type Props = {
  month: Month;
  today: string;
  /** Free or taken, by date. Nights nobody has asked for yet are missing. */
  nights: Record<string, boolean>;
  /** Nights of the guest's own stays. */
  own: Map<string, "confirmed" | "held">;
  /** Nights of the stay that is being moved. They count as free. */
  moving: Set<string> | null;
  range: Range;
  onMonth: (month: Month) => void;
  onPick: (date: string) => void;
};

/** How far ahead one can leaf, in months. */
const FAR = 120;
const DAYS = [["Mon", "Monday"], ["Tue", "Tuesday"], ["Wed", "Wednesday"], ["Thu", "Thursday"], ["Fri", "Friday"], ["Sat", "Saturday"], ["Sun", "Sunday"]];

function Arrow({ back = false, twice = false }: { back?: boolean; twice?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style={back ? { transform: "scaleX(-1)" } : undefined}>
      {(twice ? [5, 12] : [8.5]).map((x) => <path key={x} d={`M${x} 5.5 l6.5 6.5 l-6.5 6.5`} fill="none" stroke="currentColor" strokeWidth="1.6" />)}
    </svg>
  );
}

/** One month of nights. The first click is the day of arrival, the second one the day of departure. */
export function Calendar({ month, today, nights, own, moving, range, onMonth, onPick }: Props) {
  const [focus, setFocus] = useState(range.from ?? today);
  const [over, setOver] = useState<string | null>(null);
  const jump = useRef(false);
  const body = useRef<HTMLTableSectionElement>(null);
  const first = monthOf(today);
  const page = monthsBetween(first, month);
  const inMonth = sameMonth(monthOf(focus), month);
  // One day of the grid takes part in the tab order. It has to be on this page.
  const start = `${month.year}-${String(month.month + 1).padStart(2, "0")}-01`;
  const tabbed = inMonth ? focus : start < today ? today : start;

  useEffect(() => {
    if (!jump.current) return;
    jump.current = false;
    body.current?.querySelector<HTMLButtonElement>(`[data-date="${focus}"]`)?.focus();
  }, [focus, month]);

  const turn = (by: number) => {
    const n = Math.min(FAR, Math.max(0, page + by));
    if (n !== page) onMonth(shift(first, n));
  };
  const go = (date: string) => {
    const to = date < today ? today : date;
    const m = monthOf(to);
    if (monthsBetween(first, m) > FAR) return;
    jump.current = true;
    setFocus(to);
    if (!sameMonth(m, month)) onMonth(m);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const day = (new Date(`${tabbed}T00:00Z`).getUTCDay() + 6) % 7;
    const sameDay = (by: number) => {
      const m = shift(monthOf(tabbed), by);
      const last = new Date(Date.UTC(m.year, m.month + 1, 0)).getUTCDate();
      return `${String(m.year).padStart(4, "0")}-${String(m.month + 1).padStart(2, "0")}-${String(Math.min(last, Number(tabbed.slice(8)))).padStart(2, "0")}`;
    };
    const to = {
      ArrowLeft: () => addDays(tabbed, -1), ArrowRight: () => addDays(tabbed, 1), ArrowUp: () => addDays(tabbed, -7), ArrowDown: () => addDays(tabbed, 7),
      Home: () => addDays(tabbed, -day), End: () => addDays(tabbed, 6 - day), PageUp: () => sameDay(e.shiftKey ? -12 : -1), PageDown: () => sameDay(e.shiftKey ? 12 : 1),
    }[e.key];
    if (!to) return;
    e.preventDefault();
    go(to());
  };

  const until = range.to ?? (range.from && over && over > range.from ? over : null);
  return (
    <div className="calendar">
      <header>
        <button type="button" className="leaf-back" onClick={() => turn(-12)} disabled={page <= 0} aria-label="A year back"><Arrow back twice /></button>
        <button type="button" onClick={() => turn(-1)} disabled={page <= 0} aria-label="Previous month"><Arrow back /></button>
        <h3 aria-live="polite">{monthName(month)} <em>{month.year}</em></h3>
        <button type="button" onClick={() => turn(1)} disabled={page >= FAR} aria-label="Next month"><Arrow /></button>
        <button type="button" onClick={() => turn(12)} disabled={page >= FAR} aria-label="A year on"><Arrow twice /></button>
      </header>
      {/* A table that works as a grid of buttons, after the ARIA pattern for choosing dates. */}
      <table role="grid" aria-label={`Nights in ${monthName(month)} ${month.year}`} onKeyDown={onKey} onPointerLeave={() => setOver(null)}>
        <thead>
          <tr>{DAYS.map(([short, long]) => <th key={short} scope="col"><abbr title={long}>{short}</abbr></th>)}</tr>
        </thead>
        <tbody ref={body}>
          {weeks(month).map((week, w) => (
            <tr key={`${month.year}-${month.month}-${w}`}>
              {week.map((date, i) => {
                // Empty cells have nothing else to tell them apart.
                if (!date) return <td key={i} />;
                const past = date < today;
                const mine = own.get(date);
                const free = moving?.has(date) || nights[date];
                const state = past ? "past" : moving?.has(date) ? "moving" : mine ? mine : free === undefined ? "unknown" : free ? "free" : "taken";
                const isFrom = date === range.from;
                const isTo = date === until;
                const between = !!range.from && !!until && date > range.from && date < until;
                const words = [longDate(date), past ? "past" : state === "confirmed" ? "your stay" : state === "held" ? "held for you" : state === "moving" ? "your stay so far" : state === "taken" ? "taken" : state === "free" ? "free" : "", isFrom ? "arrival" : "", date === range.to ? "departure" : ""].filter(Boolean).join(", ");
                return (
                  <td key={date} aria-selected={isFrom || date === range.to || between} data-from={isFrom || undefined} data-to={isTo || undefined} data-between={between || undefined}>
                    <button
                      type="button"
                      data-date={date}
                      data-state={state}
                      data-today={date === today || undefined}
                      tabIndex={date === tabbed ? 0 : -1}
                      disabled={past}
                      aria-label={words}
                      aria-current={date === today ? "date" : undefined}
                      onClick={() => { setFocus(date); onPick(date); }}
                      onPointerEnter={() => setOver(date)}
                      onFocus={() => setOver(date)}
                    >
                      {Number(date.slice(8))}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
