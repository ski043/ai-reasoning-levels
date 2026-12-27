/**
 * Two months, one below the other, without the weeks that are over. A night lies between two days, so it is drawn as
 * a bar from the middle of one day to the middle of the next: where one guest leaves, another can arrive.
 */
import { useEffect, useRef, useState } from "react";
import { addDays, daysBetween, longDate, monthName, today } from "../words";
import css from "./Calendar.module.css";
import type { Nights } from "./useNights";

export type Stretch = { from: string | null; to: string | null };
type Props = {
  month: string;
  onMonth: (month: string) => void;
  chosen: Stretch;
  onChoose: (chosen: Stretch) => void;
  nights: Nights;
  /** A stay whose own nights do not stand in its way. */
  own?: { checkIn: string; checkOut: string };
  /** The dates of that stay are being changed. */
  changing?: boolean;
};

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const nextMonth = (month: string) => addDays(`${month}-28`, 4).slice(0, 7);
const monthBefore = (month: string) => addDays(`${month}-01`, -1).slice(0, 7);
const within = (night: string, from: string | null, to: string | null) => from !== null && to !== null && night >= from && night < to;

/** The weeks of a month from Monday to Sunday, with gaps for days of other months. */
function weeksOf(month: string, now: string) {
  const first = `${month}-01`;
  const gap = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7, count = daysBetween(first, `${nextMonth(month)}-01`);
  return Array.from({ length: Math.ceil((gap + count) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => {
      const k = week * 7 + day - gap;
      return k >= 0 && k < count ? addDays(first, k) : null;
    }),
  ).filter((week) => week.some((date) => date && date >= now));
}

export function Calendar({ month, onMonth, chosen: { from, to }, onChoose, nights, own, changing = false }: Props) {
  const now = today(), months = [month, nextMonth(month)];
  const [over, setOver] = useState<string | null>(null);
  const [spot, setSpot] = useState(from ?? now); // the day the keyboard is on
  const moved = useRef(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    box.current?.querySelector<HTMLButtonElement>(`[data-date="${spot}"]`)?.focus();
  }, [spot, month]);

  const reachable = months.includes(spot.slice(0, 7)) ? spot : now > `${month}-01` ? now : `${month}-01`;
  const end = to ?? (from && over && over > from ? over : null);
  const mine = (night: string) => own !== undefined && within(night, own.checkIn, own.checkOut);
  const taken = (night: string) => nights.get(night) === false && !mine(night);
  const kind = (night: string) => {
    const picked = within(night, from, end);
    if (taken(night)) return picked ? "clash" : "taken";
    return picked ? "chosen" : mine(night) ? "own" : undefined;
  };
  const says = (date: string) => {
    const state = nights.get(date) === undefined ? "" : taken(date) ? "The night is taken." : mine(date) ? "Your night." : "The night is free.";
    return `${state}${date === from ? " You arrive." : ""}${date === to ? " You leave." : ""}`;
  };

  const choose = (date: string) => {
    setSpot(date);
    onChoose(!from || to || date <= from ? { from: date, to: null } : { from, to: date });
  };
  const steer = (event: React.KeyboardEvent) => {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, PageUp: -28, PageDown: 28 };
    const step = steps[event.key];
    if (!step || !(event.target as HTMLElement).dataset.date) return;
    event.preventDefault();
    const goal = addDays(reachable, step), date = goal < now ? now : goal, wanted = date.slice(0, 7);
    moved.current = true;
    setSpot(date);
    if (!months.includes(wanted)) onMonth(wanted < month ? wanted : monthBefore(wanted));
  };

  return (
    <div ref={box} className={css.calendar} onKeyDown={steer} onPointerLeave={() => setOver(null)}>
      {months.map((one, k) => (
        <div key={one}>
          <div className={css.head}>
            {k === 0 && <button type="button" aria-label="Earlier" disabled={month <= now.slice(0, 7)} onClick={() => onMonth(monthBefore(month))}><Arrow back /></button>}
            <h3>{monthName(`${one}-01`)}</h3>
            {k === 0 && <button type="button" aria-label="Later" onClick={() => onMonth(nextMonth(month))}><Arrow /></button>}
          </div>
          <table>
            <thead className={k ? css.unseen : undefined}>
              <tr>{WEEKDAYS.map((name) => <th key={name} scope="col" abbr={name}>{name.slice(0, 2)}</th>)}</tr>
            </thead>
            <tbody>
              {weeksOf(one, now).map((week) => (
                <tr key={week.find(Boolean)}>
                  {week.map((date, day) => {
                    if (!date) return <td key={day} />;
                    const past = date < now, night = addDays(date, -1);
                    const role = date === from ? "arrival" : date === end ? "departure" : undefined;
                    return (
                      <td key={day}>
                        <button
                          type="button"
                          data-date={date}
                          data-role={role}
                          data-today={date === now || undefined}
                          disabled={past}
                          tabIndex={date === reachable ? 0 : -1}
                          aria-pressed={role !== undefined || within(date, from, end)}
                          aria-label={past ? longDate(date) : `${longDate(date)}. ${says(date)}`}
                          onClick={() => choose(date)}
                          onPointerEnter={() => setOver(date)}
                        >
                          {!past && night >= now && <Bar side="before" kind={kind(night)} />}
                          {!past && <Bar side="after" kind={kind(date)} />}
                          <span>{Number(date.slice(8))}</span>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <p className={css.legend}>
        <span><i data-kind="taken" /> taken</span>
        {changing && <span><i data-kind="own" /> your stay now</span>}
        <span><i data-kind="chosen" /> {changing ? "your new dates" : "your stay"}</span>
      </p>
    </div>
  );
}

function Bar({ side, kind }: { side: "before" | "after"; kind?: string }) {
  return kind ? <i className={css.bar} data-side={side} data-kind={kind} /> : null;
}

function Arrow({ back = false }) {
  return <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d={back ? "M12.5 4 6.5 10l6 6" : "M7.5 4l6 6-6 6"} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
