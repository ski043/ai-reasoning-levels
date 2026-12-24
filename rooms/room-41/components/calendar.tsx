"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { fromDayNumber, toDayNumber } from "@/lib/booking/dates";
import { longDate, monthName } from "./format";

export interface Picked {
  checkIn: string;
  checkOut: string;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const monthOf = (date: string) => date.slice(0, 7);

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

function shiftDateByMonth(date: string, by: number): string {
  const month = shiftMonth(monthOf(date), by);
  const last = toDayNumber(`${shiftMonth(month, 1)}-01`) - toDayNumber(`${month}-01`);
  return `${month}-${String(Math.min(Number(date.slice(8)), last)).padStart(2, "0")}`;
}

/** One month of nights. Each square is the night that begins on that date. */
export function Calendar({ today, picked, onPick, isFree, isMine, month, onMonth }: {
  today: string;
  picked: Picked;
  onPick(date: string): void;
  isFree(date: string): boolean | undefined;
  isMine(date: string): boolean;
  month: string;
  onMonth(month: string): void;
}) {
  const [cursor, setCursor] = useState("");
  const grid = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const [hover, setHover] = useState("");

  const first = toDayNumber(`${month}-01`), total = toDayNumber(`${shiftMonth(month, 1)}-01`) - first;
  const lead = (first + 3) % 7; // 1 January 1970 was a Thursday.
  const days = Array.from({ length: total }, (_, i) => fromDayNumber(first + i));
  const active = monthOf(cursor) === month && cursor >= today ? cursor : monthOf(picked.checkIn) === month && picked.checkIn >= today ? picked.checkIn : (days.find((d) => d >= today) ?? "");

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-date="${active}"]`)?.focus();
  }, [active]);

  const key = (e: KeyboardEvent) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const day = toDayNumber(active), weekday = (day + 3) % 7;
    let next = "";
    if (e.key in step) next = fromDayNumber(day + step[e.key]);
    else if (e.key === "Home") next = fromDayNumber(day - weekday);
    else if (e.key === "End") next = fromDayNumber(day + 6 - weekday);
    else if (e.key === "PageUp") next = shiftDateByMonth(active, -1);
    else if (e.key === "PageDown") next = shiftDateByMonth(active, 1);
    if (!next) return;
    e.preventDefault();
    if (next < today) next = today;
    if (next === active) return;
    moved.current = true;
    setCursor(next);
    if (monthOf(next) !== month) onMonth(monthOf(next));
  };

  // While the guest is choosing the day they leave, show the stay growing under the pointer.
  const end = picked.checkOut || (picked.checkIn && hover > picked.checkIn ? hover : "");
  const cells = [...Array<string>(lead).fill(""), ...days];
  while (cells.length % 7) cells.push("");
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));

  return (
    <div className="calendar">
      <div className="calendar-head">
        <button type="button" className="turn" onClick={() => onMonth(shiftMonth(month, -1))} disabled={month <= monthOf(today)} aria-label="Previous month">
          <Arrow back />
        </button>
        <h3 aria-live="polite">{today && monthName(`${month}-01`)}</h3>
        <button type="button" className="turn" onClick={() => onMonth(shiftMonth(month, 1))} disabled={month >= "9998-12"} aria-label="Next month">
          <Arrow />
        </button>
      </div>
      <div ref={grid} role="grid" aria-label={today && monthName(`${month}-01`)} onKeyDown={key} onPointerLeave={() => setHover("")}>
        <div role="row" className="week weekdays">
          {WEEKDAYS.map((d) => <span role="columnheader" key={d}>{d}</span>)}
        </div>
        {weeks.map((week, w) => (
          <div role="row" className="week" key={w}>
            {week.map((date, i) => {
              if (!date) return <span role="gridcell" key={i} />;
              const past = date < today, free = isFree(date), mine = isMine(date);
              const start = date === picked.checkIn, stop = date === end;
              const inside = !!picked.checkIn && date > picked.checkIn && date < end;
              const state = past ? "past" : free === false ? "taken" : free ? "free" : "not known yet";
              return (
                <span role="gridcell" key={date} aria-selected={start || inside || (stop && !!picked.checkOut)}>
                  <button
                    type="button"
                    data-date={date}
                    data-state={state}
                    data-mine={mine || undefined}
                    data-part={start ? (end ? "start" : "only") : stop ? "end" : inside ? "inside" : undefined}
                    tabIndex={date === active ? 0 : -1}
                    disabled={past}
                    aria-label={`${longDate(date)}, ${mine ? "your stay" : state}${start ? ", check-in" : ""}${stop && picked.checkOut ? ", check-out" : ""}`}
                    aria-current={date === today ? "date" : undefined}
                    onClick={() => {
                      setCursor(date);
                      onPick(date);
                    }}
                    onPointerEnter={() => setHover(date)}
                  >
                    {Number(date.slice(8))}
                  </button>
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <ul className="legend">
        <li><i data-state="free" />Free</li>
        <li><i data-state="taken" />Taken</li>
        <li><i data-mine />Yours</li>
      </ul>
    </div>
  );
}

function Arrow({ back = false }: { back?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" style={back ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M9 5.5 15.5 12 9 18.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
