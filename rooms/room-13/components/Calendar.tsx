"use client";

/** A month of nights. Pick the night you arrive, then the morning you leave. */
import { useState } from "react";
import type { Night } from "@/lib/booking/client";
import { addDays, longDate, monthName, weekday } from "@/lib/room/dates";

export type Range = { checkIn: string | null; checkOut: string | null };

const firstOfMonth = (date: string) => `${date.slice(0, 8)}01`;
const shiftMonth = (month: string, by: number) => {
  const d = new Date(`${month}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by, 1);
  return d.toISOString().slice(0, 10);
};

export function Calendar({
  today,
  nights,
  own,
  value,
  onChange,
  onMonth,
}: {
  today: string;
  nights: Night[];
  /** Nights of stays made from this browser. */
  own: Set<string>;
  value: Range;
  onChange: (range: Range) => void;
  /** Told the last day on show, so that enough availability gets fetched. */
  onMonth: (until: string) => void;
}) {
  const [month, setMonth] = useState(() => firstOfMonth(value.checkIn ?? today));
  const taken = new Set(nights.filter((n) => !n.available).map((n) => n.date));
  const next = shiftMonth(month, 1);
  const days: (string | null)[] = Array.from({ length: weekday(month) }, () => null);
  for (let date = month; date < next; date = addDays(date, 1)) days.push(date);

  const turn = (by: number) => {
    const target = shiftMonth(month, by);
    setMonth(target);
    onMonth(addDays(shiftMonth(target, 1), 45));
  };

  const pick = (date: string) => {
    const { checkIn, checkOut } = value;
    if (checkIn && !checkOut && date > checkIn) onChange({ checkIn, checkOut: date });
    else onChange({ checkIn: date, checkOut: null });
  };

  return (
    <div className="calendar">
      <div className="calendar-head">
        <button type="button" onClick={() => turn(-1)} disabled={month <= today} aria-label="Previous month">
          ‹
        </button>
        <strong aria-live="polite">{monthName(month)}</strong>
        <button type="button" onClick={() => turn(1)} aria-label="Next month">
          ›
        </button>
      </div>
      <div className="calendar-grid" role="grid">
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
          <span key={d} className="calendar-weekday">
            {d}
          </span>
        ))}
        {days.map((date, i) => {
          if (!date) return <span key={`blank-${i}`} />;
          const { checkIn, checkOut } = value;
          const past = date < today;
          const booked = taken.has(date);
          const mine = own.has(date);
          const inside = checkIn !== null && checkOut !== null && date > checkIn && date < checkOut;
          const classes = [
            "night",
            booked && !past ? "taken" : "",
            mine ? "mine" : "",
            date === today ? "today" : "",
            date === checkIn ? "from" : "",
            date === checkOut ? "to" : "",
            inside ? "inside" : "",
          ]
            .filter(Boolean)
            .join(" ");
          const state = past ? "past" : mine ? "yours" : booked ? "taken" : "free";
          return (
            <button
              key={date}
              type="button"
              className={classes}
              disabled={past}
              onClick={() => pick(date)}
              aria-pressed={date === checkIn || date === checkOut}
              aria-label={`${longDate(date)}, ${state}`}
              data-date={date}
            >
              {Number(date.slice(8))}
            </button>
          );
        })}
      </div>
      <p className="calendar-key">
        <span className="key free" /> free
        <span className="key taken" /> taken
        <span className="key mine" /> yours
      </p>
    </div>
  );
}
