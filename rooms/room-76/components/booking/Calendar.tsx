'use client';
// A two-month diary. Every future day can be chosen (a taken night may still be a
// departure, or the start of a waiting-list request); what is taken is inked in.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { addDays, addMonths, dayOfMonth, daysBetween, longDate, monthOf, MONTHS, WEEKDAYS, weekday, yearOf } from './format';
import { MAX_NIGHTS, type Selection } from './picking';

export interface OwnStay {
  from: string;
  to: string;
}

/** A night is taken when the server says so and it is not one of the guest's own. */
export function isTaken(date: string, nights: Record<string, boolean>, own?: OwnStay | null): boolean {
  if (own && date >= own.from && date < own.to) return false;
  return nights[date] === false;
}

interface Props {
  month: string;
  count: number;
  today: string;
  nights: Record<string, boolean>;
  own?: OwnStay | null;
  selection: Selection;
  onPick(date: string): void;
  onMonth(month: string): void;
}

export default function Calendar({ month, count, today, nights, own, selection, onPick, onMonth }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const wantFocus = useRef(false);
  const root = useRef<HTMLDivElement>(null);

  const { checkIn, checkOut, stage } = selection;
  const months = Array.from({ length: count }, (_, i) => addMonths(month, i));
  const end = addMonths(month, count);
  const visible = (date: string) => date >= month && date < end;

  const preview =
    stage === 'depart' && checkIn && hover && hover > checkIn && daysBetween(checkIn, hover) <= MAX_NIGHTS ? hover : null;
  const rangeEnd = preview ?? checkOut;

  // While choosing a departure, the first taken night is the latest day one may leave.
  let latest: string | null = null;
  if (stage === 'depart' && checkIn && !isTaken(checkIn, nights, own)) {
    for (let i = 1; i <= MAX_NIGHTS && !latest; i++) {
      const date = addDays(checkIn, i);
      if (isTaken(date, nights, own)) latest = date;
    }
  }

  // Exactly one day is in the tab order; arrows move from there.
  const tabbable =
    [cursor, checkIn, today].find((d): d is string => !!d && d >= today && visible(d)) ?? (month > today ? month : today);

  useEffect(() => {
    if (!wantFocus.current || !cursor) return;
    const button = root.current?.querySelector<HTMLButtonElement>(`[data-date="${cursor}"]`);
    if (button) {
      button.focus();
      wantFocus.current = false;
    }
  }, [cursor, month]);

  const onKeyDown = (event: KeyboardEvent) => {
    const at = (event.target as HTMLElement).dataset.date;
    if (!at) return;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    let next: string;
    if (step) next = addDays(at, step);
    else if (event.key === 'Home') next = addDays(at, -weekday(at));
    else if (event.key === 'End') next = addDays(at, 6 - weekday(at));
    else if (event.key === 'PageUp' || event.key === 'PageDown') {
      const target = addMonths(monthOf(at), event.key === 'PageUp' ? -1 : 1);
      const length = daysBetween(target, addMonths(target, 1));
      next = addDays(target, Math.min(dayOfMonth(at), length) - 1);
    } else return;
    event.preventDefault();
    if (next < today) next = today;
    if (next < month) onMonth(monthOf(next));
    else if (next >= end) onMonth(addMonths(monthOf(next), 1 - count));
    wantFocus.current = true;
    setCursor(next);
    setHover(next);
  };

  const day = (date: string) => {
    const past = date < today;
    const taken = !past && isTaken(date, nights, own);
    const mine = !!own && date >= own.from && date < own.to;
    const start = date === checkIn;
    const finish = date === rangeEnd;
    const inside = !!checkIn && !!rangeEnd && date > checkIn && date < rangeEnd;
    const beyond = stage === 'depart' && !!checkIn && daysBetween(checkIn, date) > MAX_NIGHTS;
    // A taken night inside the stay (not the departure morning) is a clash.
    const clash = taken && (start || inside);
    const names = [
      'nl-day',
      past && 'nl-day--past',
      taken && 'nl-day--taken',
      !past && nights[date] === undefined && !mine && 'nl-day--loading',
      start && 'nl-day--in',
      finish && 'nl-day--out',
      inside && 'nl-day--range',
      clash && 'nl-day--clash',
      preview && (finish || inside) && 'nl-day--preview',
      mine && !past && 'nl-day--own',
      date === latest && !finish && 'nl-day--latest',
      beyond && 'nl-day--beyond',
      date === today && 'nl-day--today',
      date.slice(5) === '12-31' && 'nl-day--nye',
    ]
      .filter(Boolean)
      .join(' ');

    const status = past ? 'past' : mine ? 'one of your current nights' : taken ? 'taken' : nights[date] === undefined ? '' : 'free';
    const chosen = start ? ', your arrival' : finish ? ', your departure' : inside ? ', in your stay' : '';
    const extra = date === latest ? ', latest possible departure' : date.slice(5) === '12-31' ? ', New Year’s Eve' : '';

    return (
      <div key={date} role="gridcell" className="nl-cell" aria-selected={start || finish || inside}>
        <button
          type="button"
          className={names}
          data-date={date}
          data-taken={taken || undefined}
          disabled={past}
          tabIndex={date === tabbable ? 0 : -1}
          aria-label={`${longDate(date)}${status ? `, ${status}` : ''}${chosen}${extra}`}
          title={date === latest ? 'Latest departure: someone else arrives this day' : date.slice(5) === '12-31' ? 'New Year’s Eve' : undefined}
          onClick={() => {
            setCursor(date);
            setHover(null);
            onPick(date);
          }}
          onPointerEnter={() => setHover(date)}
          onFocus={() => setCursor(date)}
        >
          <span className="nl-day-num">{dayOfMonth(date)}</span>
          {(start || finish) && <span className="nl-day-tag">{start ? 'in' : 'out'}</span>}
        </button>
      </div>
    );
  };

  return (
    <div
      ref={root}
      className="nl-cal"
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
      onKeyDownCapture={onKeyDown}
      onPointerLeave={() => setHover(null)}
    >
      <button
        type="button"
        className="nl-turn nl-turn--back"
        aria-label="Earlier months"
        aria-disabled={month <= monthOf(today)}
        onClick={() => month > monthOf(today) && onMonth(addMonths(month, -1))}
      >
        ‹
      </button>
      <button type="button" className="nl-turn nl-turn--on" aria-label="Later months" onClick={() => onMonth(addMonths(month, 1))}>
        ›
      </button>

      {months.map((first) => {
        const lead = weekday(first);
        const length = daysBetween(first, addMonths(first, 1));
        const title = `${MONTHS[Number(first.slice(5, 7)) - 1]} ${yearOf(first)}`;
        return (
          <div key={first} className="nl-month" role="grid" aria-label={title}>
            <div className="nl-month-title" aria-hidden>
              {MONTHS[Number(first.slice(5, 7)) - 1]} <em>{yearOf(first)}</em>
            </div>
            <div className="nl-week nl-week--head" role="row">
              {WEEKDAYS.map((name) => (
                <span key={name} role="columnheader" aria-label={name}>{name.slice(0, 2)}</span>
              ))}
            </div>
            {/* Always six rows, so the page never jumps between months. */}
            {Array.from({ length: 6 }, (_, row) => (
              <div key={row} className="nl-week" role="row">
                {Array.from({ length: 7 }, (_, column) => {
                  const n = row * 7 + column - lead;
                  return n >= 0 && n < length ? (
                    day(addDays(first, n))
                  ) : (
                    <div key={`blank${column}`} role="gridcell" className="nl-cell" />
                  );
                })}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

export function Legend({ own = false }: { own?: boolean }) {
  return (
    <ul className="nl-legend" aria-label="Calendar key">
      <li><i className="nl-key nl-key--free" />Free</li>
      <li><i className="nl-key nl-key--taken" />Taken</li>
      <li><i className="nl-key nl-key--chosen" />Your choice</li>
      {own ? (
        <li><i className="nl-key nl-key--own" />Your nights now</li>
      ) : (
        <li><i className="nl-key nl-key--nye">✦</i>New Year’s Eve</li>
      )}
    </ul>
  );
}

/**
 * For the page holding the diary. The dock under it grows as a stay is filled in (a
 * clash, an error); when that shrinks the page, scroll so the chosen nights stay in view.
 */
export function useChoiceInView() {
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const view = page.current;
    if (!view) return;
    const observer = new ResizeObserver(() => {
      const days = [...view.querySelectorAll('.nl-day--in, .nl-day--out')].map((day) => day.getBoundingClientRect());
      if (!days.length) return;
      const box = view.getBoundingClientRect();
      const top = Math.min(...days.map((day) => day.top));
      const bottom = Math.max(...days.map((day) => day.bottom));
      // The line under the diary ("Start over") too, but only while the date slips above
      // it (or, on a page without them, the first night) stay in view.
      const hint = view.querySelector('.nl-hint')?.getBoundingClientRect().bottom ?? bottom;
      const head = view.querySelector('.nl-fields')?.getBoundingClientRect().top ?? top;
      const by = Math.max(bottom - box.bottom, Math.min(hint - box.bottom, head - box.top));
      if (by > 0) view.scrollTop += Math.ceil(by);
    });
    observer.observe(view);
    return () => observer.disconnect();
  }, []);
  return page;
}

/** The two slips above the diary; pressing one chooses which date the next click sets. */
export function DateFields({ selection, onStage }: { selection: Selection; onStage(stage: Selection['stage']): void }) {
  const { checkIn, checkOut, stage } = selection;
  const nextIsArrival = stage !== 'depart';
  const field = (label: string, value: string | null, active: boolean, choose: () => void, key: string) => (
    <button type="button" className="nl-field" data-field={key} aria-pressed={active} onClick={choose}>
      <span className="nl-label">{label}</span>
      <span className={value ? 'nl-field-date' : 'nl-field-date nl-field-date--empty'}>
        {value ? `${WEEKDAYS[weekday(value)].slice(0, 3)} ${dayOfMonth(value)} ${MONTHS[Number(value.slice(5, 7)) - 1].slice(0, 3)} ${yearOf(value)}` : 'Choose a day'}
      </span>
    </button>
  );
  return (
    <div className="nl-fields">
      {field('Arrival', checkIn, nextIsArrival && (!checkIn || !checkOut || stage === 'arrive'), () => onStage(checkOut ? 'arrive' : 'start'), 'in')}
      <span className="nl-fields-arrow" aria-hidden />
      {field('Departure', checkOut, stage === 'depart', () => onStage(checkIn ? 'depart' : 'start'), 'out')}
    </div>
  );
}
