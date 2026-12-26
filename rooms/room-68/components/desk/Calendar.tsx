"use client";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { addDays, daysBetween, eachDay } from "@/lib/booking/dates";
import { longDay, monthName } from "./format";
import type { Availability } from "./useAvailability";

export interface Range {
  checkIn: string | null;
  checkOut: string | null;
}

interface Props {
  range: Range;
  onChange: (range: Range) => void;
  availability: Availability;
  today: string;
  /** Nights the guest already has, when a stay is being moved. */
  own?: { checkIn: string; checkOut: string };
}

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const LONGEST = 30;

const firstOf = (date: string) => `${date.slice(0, 7)}-01`;
const shiftMonth = (month: string, by: number) => firstOf(addDays(month, by > 0 ? 31 : -1));

export function Calendar({ range, onChange, availability, today, own }: Props) {
  const start = [range.checkIn ?? own?.checkIn ?? today, today].sort()[1];
  const [month, setMonth] = useState(() => firstOf(start));
  const [over, setOver] = useState<string | null>(null);
  const [cursor, setCursor] = useState(start);
  const grid = useRef<HTMLDivElement>(null);
  const move = useRef(false);
  const next = shiftMonth(month, 1);
  const { load } = availability;

  useEffect(() => {
    load(month, addDays(next, 31));
  }, [load, month, next]);

  useEffect(() => {
    if (!move.current) return;
    move.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-date="${cursor}"]`)?.focus();
  }, [cursor, month]);

  const days = useMemo(() => eachDay(month, next), [month, next]);
  const blanks = (new Date(`${month}T00:00:00Z`).getUTCDay() + 6) % 7;
  const choosingEnd = range.checkIn !== null && range.checkOut === null;
  const end = range.checkOut ?? (choosingEnd && over && over > range.checkIn! && daysBetween(range.checkIn!, over) <= LONGEST ? over : null);

  const pick = (date: string) => {
    setCursor(date);
    if (choosingEnd && date > range.checkIn! && daysBetween(range.checkIn!, date) <= LONGEST) onChange({ checkIn: range.checkIn, checkOut: date });
    else onChange({ checkIn: date, checkOut: null });
  };

  const go = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!step) return;
    event.preventDefault();
    const target = addDays(cursor, step);
    if (target < today) return;
    move.current = true;
    setCursor(target);
    setOver(target);
    if (firstOf(target) !== month) setMonth(firstOf(target));
  };

  const focusable = days.includes(cursor) ? cursor : (days.find((d) => d >= today) ?? days[0]);

  return (
    <div className="calendar">
      <div className="calendar-head">
        <button type="button" className="turn" onClick={() => setMonth(shiftMonth(month, -1))} disabled={month <= firstOf(today)} aria-label="Previous month">
          <Arrow back />
        </button>
        <h3 aria-live="polite">{monthName(month)}</h3>
        <button type="button" className="turn" onClick={() => setMonth(next)} aria-label="Next month">
          <Arrow />
        </button>
      </div>
      <div className="week" aria-hidden="true">
        {WEEKDAYS.map((d) => <span key={d}>{d}</span>)}
      </div>
      <div className="days" ref={grid} role="group" aria-label={`Days in ${monthName(month)}`} onKeyDown={go} onMouseLeave={() => setOver(null)}>
        {Array.from({ length: blanks }, (_, i) => <span key={i} />)}
        {days.map((date) => {
          const past = date < today;
          const known = availability.isFree(date);
          const yours = own !== undefined && date >= own.checkIn && date < own.checkOut;
          const taken = known === false && !yours;
          const isStart = date === range.checkIn;
          const isEnd = date === end;
          const inside = range.checkIn !== null && end !== null && date > range.checkIn && date < end;
          const state = past ? "past" : yours ? "your night now" : known === undefined ? "checking" : taken ? "taken" : "free";
          const names = ["day", past && "past", taken && "taken", yours && "yours", isStart && "start", isEnd && "end", inside && "inside", isStart && !end && "alone"].filter(Boolean).join(" ");
          return (
            <button
              key={date} type="button" data-date={date} className={names} disabled={past} tabIndex={date === focusable ? 0 : -1}
              aria-pressed={isStart || isEnd || inside} aria-label={`${longDay(date)}, ${state}${isStart ? ", check-in" : ""}${isEnd ? ", check-out" : ""}`}
              onClick={() => pick(date)} onMouseEnter={() => setOver(date)} onFocus={() => setOver(date)}
            >
              <span>{Number(date.slice(8))}</span>
            </button>
          );
        })}
      </div>
      <p className="legend">
        <span className="mark free" /> Free night <span className="mark taken" /> Taken{own && <><span className="mark yours" /> Yours now</>}
      </p>
    </div>
  );
}

function Arrow({ back = false }: { back?: boolean }) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" style={back ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M7 4l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
