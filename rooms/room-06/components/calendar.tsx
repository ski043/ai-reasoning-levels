"use client";
import { addDays, dateAt } from "@/lib/booking/dates";
import { longDay, monthName } from "@/lib/booking/client";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const firstOfMonth = (date: string) => `${date.slice(0, 7)}-01`;
export const nextMonth = (month: string) => firstOfMonth(addDays(month, 31));
const monthBefore = (month: string) => firstOfMonth(addDays(month, -1));

type Props = {
  month: string;
  onMonth: (month: string) => void;
  checkIn: string | null;
  checkOut: string | null;
  /** True or false once the hotel has answered for a night. */
  free: (night: string) => boolean | undefined;
  onPick: (date: string) => void;
};

/** One month, as a page of the book. Taken nights are struck out in red. */
export function Calendar({ month, onMonth, checkIn, checkOut, free, onPick }: Props) {
  const today = dateAt(Date.now()), end = nextMonth(month);
  const lead = (new Date(`${month}T00:00:00Z`).getUTCDay() + 6) % 7;
  const days: string[] = [];
  for (let d = month; d < end; d = addDays(d, 1)) days.push(d);

  return (
    <div className="calendar">
      <div className="month">
        <button type="button" className="turn" onClick={() => onMonth(monthBefore(month))} disabled={month <= firstOfMonth(today)} aria-label="Earlier month">‹</button>
        <h3 aria-live="polite">{monthName(month)}</h3>
        <button type="button" className="turn" onClick={() => onMonth(end)} aria-label="Later month">›</button>
      </div>
      <div className="weekdays" aria-hidden="true">{WEEKDAYS.map((d) => <span key={d}>{d}</span>)}</div>
      <div className="days">
        {days.map((date, i) => {
          const past = date < today, state = free(date), chosen = !!checkIn && !!checkOut && date >= checkIn && date < checkOut;
          const role = date === checkIn ? "arrive" : date === checkOut ? "leave" : undefined;
          const says = [longDay(date), past ? "in the past" : state === undefined ? "" : state ? "free" : "taken", role === "arrive" ? "you arrive" : role === "leave" ? "you leave" : chosen ? "in your stay" : ""];
          return (
            <button
              key={date}
              type="button"
              className="day"
              style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
              data-taken={!past && state === false ? "" : undefined}
              data-chosen={chosen ? "" : undefined}
              data-role={role}
              disabled={past}
              aria-pressed={chosen || role === "leave"}
              aria-label={says.filter(Boolean).join(", ")}
              onClick={() => onPick(date)}
            >
              {Number(date.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}
