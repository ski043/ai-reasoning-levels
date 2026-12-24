"use client";

import { useRef } from "react";
import { addDays, addMonths, daysBetween, longDate, monthGrid, monthName, today } from "./format";
import styles from "./register.module.css";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export interface Stay {
  checkIn: string | null;
  checkOut: string | null;
}

/** The longest stay the hotel accepts. */
export const MAX_NIGHTS = 30;

/** What a click on a night means: the first one is the arrival, a later one is the day to leave. */
export function pickNight(stay: Stay, date: string): { stay: Stay; note: string | null } {
  const { checkIn, checkOut } = stay;
  if (checkIn === null || checkOut !== null || date <= checkIn) return { stay: { checkIn: date, checkOut: null }, note: null };
  const nights = daysBetween(checkIn, date);
  if (nights > MAX_NIGHTS) return { stay, note: tooLong(nights) };
  return { stay: { checkIn, checkOut: date }, note: null };
}

export const tooLong = (nights: number) => `That is ${nights} nights. ${MAX_NIGHTS} is the most we can do.`;

interface Props {
  month: string;
  onMonth: (month: string) => void;
  stay: Stay;
  onPick: (date: string) => void;
  taken: ReadonlySet<string>;
  /** Nights of this browser's own stays. */
  own: ReadonlySet<string>;
  onPreview: (date: string | null) => void;
}

/** One month of nights, drawn like the matchbox drawers on the desk. First click: arrive. Second click: leave. */
export function Calendar({ month, onMonth, stay, onPick, taken, own, onPreview }: Props) {
  const grid = useRef<HTMLDivElement>(null);
  const first = today();
  const { checkIn, checkOut } = stay;
  const lastMonth = addMonths(first.slice(0, 7), 12);

  const move = (event: React.KeyboardEvent, date: string) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = addDays(date, step);
    if (next < first || next.slice(0, 7) > lastMonth) return;
    onMonth(next.slice(0, 7));
    requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>(`[data-date="${next}"]`)?.focus());
  };

  return (
    <div className={styles.calendar}>
      <div className={styles.monthRow}>
        <button type="button" className={styles.turn} onClick={() => onMonth(addMonths(month, -1))} disabled={month <= first.slice(0, 7)} aria-label="Previous month">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4 6.5 10l6 6" /></svg>
        </button>
        <h3 aria-live="polite">{monthName(month)}</h3>
        <button type="button" className={styles.turn} onClick={() => onMonth(addMonths(month, 1))} disabled={month >= lastMonth} aria-label="Next month">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m7.5 4 6 6-6 6" /></svg>
        </button>
      </div>
      <div className={styles.weekdays} aria-hidden="true">
        {WEEKDAYS.map((d) => <span key={d}>{d}</span>)}
      </div>
      <div className={styles.nights} ref={grid} role="group" aria-label={`Nights in ${monthName(month)}`} onMouseLeave={() => onPreview(null)}>
        {monthGrid(month).map((date) => {
          if (date.slice(0, 7) !== month) return <span key={date} className={styles.blank} />;
          const past = date < first;
          const isTaken = taken.has(date);
          const inStay = checkIn !== null && (date === checkIn || (checkOut !== null && date > checkIn && date < checkOut));
          const state = past ? "past" : own.has(date) ? "own" : isTaken ? "taken" : "free";
          const note = [inStay && "part of your stay", date === checkOut && "you leave", state === "own" ? "your booking" : isTaken ? "taken" : !past && "free"].filter(Boolean).join(", ");
          return (
            <button
              key={date}
              type="button"
              data-date={date}
              data-state={state}
              data-stay={inStay || undefined}
              data-leave={date === checkOut || undefined}
              className={styles.night}
              disabled={past}
              aria-pressed={inStay || date === checkOut}
              aria-label={`${longDate(date)}, ${note}`}
              onClick={() => onPick(date)}
              onKeyDown={(e) => move(e, date)}
              onMouseEnter={() => onPreview(date)}
              onFocus={() => onPreview(date)}
              onBlur={() => onPreview(null)}
            >
              {Number(date.slice(8))}
            </button>
          );
        })}
      </div>
      <ul className={styles.legend}>
        <li><i data-state="free" /> Free</li>
        <li><i data-state="taken" /> Taken</li>
        <li><i data-stay /> Your choice</li>
        <li><i data-state="own" /> Booked by you</li>
      </ul>
    </div>
  );
}
