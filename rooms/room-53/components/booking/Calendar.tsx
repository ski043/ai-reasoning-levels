// One month of the ledger. Two clicks choose arrival and departure; arrows,
// Home/End and PageUp/PageDown move around it from the keyboard.

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { MAX_STAY_NIGHTS } from "../../lib/booking/room.ts";
import {
  dateParts,
  formatDay,
  longDate,
  monthStart,
  MONTHS,
  toDay,
  WEEKDAYS,
} from "./format.ts";
import { Icon } from "./ornaments.tsx";
import s from "./booking.module.css";

export type Range = { checkIn: string | null; checkOut: string | null };
export type Month = { year: number; month: number };

/** Weeks start on Monday, as in the hotel's book. */
const COLUMNS = [1, 2, 3, 4, 5, 6, 0].map((d) => WEEKDAYS[d]);

const cx = (...names: (string | false | null | undefined)[]) =>
  names.filter(Boolean).join(" ");

export function monthOf(date: string): Month {
  const { year, month } = dateParts(date);
  return { year, month };
}

export function Calendar({
  view,
  today,
  nights,
  selection,
  own,
  onPick,
  onView,
}: {
  view: Month;
  today: string;
  nights: ReadonlyMap<string, boolean>;
  selection: Range;
  /** While changing dates: the booking's present nights, which count as free. */
  own: { checkIn: string; checkOut: string } | null;
  onPick(date: string): void;
  onView(view: Month): void;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const wantFocus = useRef<string | null>(null);

  const first = monthStart(view.year, view.month);
  const length = monthStart(view.year, view.month + 1) - first;
  const lead = (dateParts(formatDay(first)).weekday + 6) % 7;
  const todayDay = toDay(today);
  const inDay = selection.checkIn ? toDay(selection.checkIn) : null;
  const outDay = selection.checkOut ? toDay(selection.checkOut) : null;
  const ownIn = own ? toDay(own.checkIn) : 0;
  const ownOut = own ? toDay(own.checkOut) : 0;

  const isOwn = (day: number) => day >= ownIn && day < ownOut;
  const isTaken = (day: number) => !isOwn(day) && nights.get(formatDay(day)) === false;

  // The band runs to the departure, or follows the pointer while it is chosen.
  let endDay = outDay;
  if (endDay === null && inDay !== null) {
    const h = hover ? toDay(hover) : 0;
    if (h > inDay && h - inDay <= MAX_STAY_NIGHTS) endDay = h;
  }
  let bandTaken = false;
  if (inDay !== null) {
    for (let d = inDay; d < (endDay ?? inDay); d++) bandTaken ||= isTaken(d);
  }

  const inView = (date: string | null) =>
    date !== null && toDay(date) >= first && toDay(date) < first + length && toDay(date) >= todayDay;
  const tabDate =
    [focus, selection.checkIn, own?.checkIn ?? null, today].find(inView) ??
    formatDay(Math.max(first, todayDay));

  useLayoutEffect(() => {
    if (!wantFocus.current) return;
    const button = buttons.current.get(wantFocus.current);
    if (button) {
      button.focus();
      wantFocus.current = null;
    }
  });

  const moveFocus = (event: KeyboardEvent, date: string) => {
    const day = toDay(date);
    const column = (dateParts(date).weekday + 6) % 7;
    const sameDayNextMonth = (step: number) => {
      const start = monthStart(view.year, view.month + step);
      const size = monthStart(view.year, view.month + step + 1) - start;
      return start + Math.min(dateParts(date).day, size) - 1;
    };
    const target = {
      ArrowLeft: () => day - 1,
      ArrowRight: () => day + 1,
      ArrowUp: () => day - 7,
      ArrowDown: () => day + 7,
      Home: () => day - column,
      End: () => day + 6 - column,
      PageUp: () => sameDayNextMonth(-1),
      PageDown: () => sameDayNextMonth(1),
    }[event.key];
    if (!target) return;
    event.preventDefault();
    const next = formatDay(Math.max(todayDay, target()));
    setFocus(next);
    setHover(next);
    wantFocus.current = next;
    const month = monthOf(next);
    if (month.month !== view.month || month.year !== view.year) onView(month);
  };

  const step = (by: number) => onView(monthOf(formatDay(monthStart(view.year, view.month + by))));

  // Five rows as a rule, six for the few months that need them.
  const weeks = Math.max(5, Math.ceil((lead + length) / 7));
  const cells: (number | null)[] = Array.from({ length: weeks * 7 }, (_, i) =>
    i >= lead && i < lead + length ? first + i - lead : null,
  );
  const title = `${MONTHS[view.month]} ${view.year}`;

  return (
    <div className={s.calendar}>
      <div className={s.monthBar}>
        <button
          type="button"
          className={s.knob}
          onClick={() => step(-1)}
          disabled={first <= todayDay}
          aria-label="Previous month"
        >
          <Icon name="left" />
        </button>
        <h3 className={s.monthName} aria-live="polite">
          {MONTHS[view.month]} <span>{view.year}</span>
        </h3>
        <button
          type="button"
          className={s.knob}
          onClick={() => step(1)}
          disabled={view.year >= dateParts(today).year + 10}
          aria-label="Next month"
        >
          <Icon name="right" />
        </button>
      </div>

      <div role="grid" aria-label={title} onPointerLeave={() => setHover(null)}>
        <div role="row" className={s.weekdays}>
          {COLUMNS.map((name) => (
            <span key={name} role="columnheader" aria-label={name}>
              {name.slice(0, 2)}
            </span>
          ))}
        </div>
        {Array.from({ length: weeks }, (_, week) => (
          <div role="row" className={s.week} key={week}>
            {cells.slice(week * 7, week * 7 + 7).map((day, column) => {
              if (day === null) {
                return <div role="gridcell" className={s.cell} key={column} />;
              }
              const date = formatDay(day);
              const past = day < todayDay;
              const taken = !past && isTaken(day);
              const yours = !past && isOwn(day);
              const arrival = day === inDay;
              const departure = day === outDay;
              const between = inDay !== null && endDay !== null && day >= inDay && day <= endDay && endDay > inDay;
              const unread = !past && !yours && !nights.has(date);
              const spoken = [
                longDate(date),
                date === today && "today",
                past ? "in the past" : taken ? "taken" : yours ? "one of your current nights" : unread ? "not yet checked" : "free",
                arrival && "chosen as arrival",
                departure && "chosen as departure",
              ]
                .filter(Boolean)
                .join(", ");
              return (
                <div
                  role="gridcell"
                  key={column}
                  aria-selected={arrival || departure || (between && outDay !== null)}
                  className={cx(
                    s.cell,
                    between && s.band,
                    between && day === inDay && s.bandStart,
                    between && day === endDay && s.bandEnd,
                    between && bandTaken && s.bandWait,
                    between && outDay === null && s.bandPreview,
                  )}
                >
                  <button
                    type="button"
                    ref={(node) => {
                      if (node) buttons.current.set(date, node);
                      else buttons.current.delete(date);
                    }}
                    className={cx(
                      s.day,
                      taken && s.taken,
                      yours && s.yours,
                      unread && s.unread,
                      date === today && s.today,
                      arrival && s.arrival,
                      departure && s.departure,
                    )}
                    data-date={date}
                    data-state={past ? "past" : taken ? "taken" : yours ? "yours" : "free"}
                    disabled={past}
                    tabIndex={date === tabDate ? 0 : -1}
                    aria-label={spoken}
                    title={taken ? "Taken" : yours ? "Your current night" : undefined}
                    onClick={() => {
                      setFocus(date);
                      onPick(date);
                    }}
                    onPointerEnter={() => setHover(date)}
                    onFocus={() => setFocus(date)}
                    onKeyDown={(e) => moveFocus(e, date)}
                  >
                    <span className={s.num}>{dateParts(date).day}</span>
                    {(arrival || departure) && (
                      <span className={s.tag} aria-hidden="true">
                        {arrival ? "in" : "out"}
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <ul className={s.legend} aria-label="Key">
        <li>
          <i className={s.keyFree}>7</i> free
        </li>
        <li>
          <i className={s.keyTaken}>7</i> taken
        </li>
        {own && (
          <li>
            <i className={s.keyYours}>7</i> yours now
          </li>
        )}
        <li>
          <i className={s.keyChosen}>7</i> your choice
        </li>
      </ul>
    </div>
  );
}
