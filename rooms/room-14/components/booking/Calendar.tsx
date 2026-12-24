import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { addDays, addMonths, daysBetween, formatLong, formatMonth, monthOf, weekday, WEEKDAYS } from "./dates";
import { MAX_NIGHTS, type Selection } from "./useLedger";
import styles from "./Ledger.module.css";

interface Props {
  month: string;
  today: string;
  selection: Selection;
  /** true = free, false = taken, missing = not heard yet */
  avail: Record<string, boolean>;
  /** Nights of the guest's own held and confirmed stays. */
  mine: ReadonlySet<string>;
  /** Nights the guest is waiting for. */
  awaited: ReadonlySet<string>;
  /** Nights of the stay being moved: they stay selectable. */
  moving: ReadonlySet<string>;
  onPick(date: string): void;
  onMonth(month: string): void;
}

export default function Calendar({ month, today, selection, avail, mine, awaited, moving, onPick, onMonth }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const moveFocus = useRef<string | null>(null);
  const { checkIn, checkOut } = selection;

  const lead = weekday(month);
  const length = daysBetween(month, addMonths(month, 1));
  const all = Array.from({ length: Math.ceil((lead + length) / 7) * 7 }, (_, i) =>
    i >= lead && i < lead + length ? addDays(month, i - lead) : null,
  );
  /* Weeks that are wholly behind us only push the buttons out of sight. */
  const ahead = all.filter((_, i) => all.slice(i - (i % 7), i - (i % 7) + 7).some((d) => d && d >= today));
  const cells = ahead.length ? ahead : all;

  const inMonth = (d: string | null): d is string => !!d && monthOf(d) === month && d >= today;
  const tabStop = [cursor, checkIn, today, month].find(inMonth) ?? null;

  const previewEnd =
    checkIn && !checkOut && hover && hover > checkIn && daysBetween(checkIn, hover) <= MAX_NIGHTS ? hover : null;
  const end = checkOut ?? previewEnd;

  /* While the departure is being chosen: the first taken night after arrival
     is still a day the guest can leave on. */
  const isTaken = (d: string) => avail[d] === false && !moving.has(d);
  let lastDay: string | null = null;
  if (checkIn && !checkOut && !isTaken(checkIn)) {
    for (let i = 1; i <= MAX_NIGHTS && !lastDay; i++) {
      const d = addDays(checkIn, i);
      if (avail[d] === undefined) break;
      if (isTaken(d)) lastDay = d;
    }
  }

  useEffect(() => {
    const date = moveFocus.current;
    if (!date) return;
    moveFocus.current = null;
    grid.current?.querySelector<HTMLButtonElement>(`[data-date="${date}"]`)?.focus();
  });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const from = (event.target as HTMLElement).dataset.date;
    if (!from) return;
    const step: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -weekday(from),
      End: 6 - weekday(from),
    };
    let to: string;
    if (event.key in step) to = addDays(from, step[event.key]);
    else if (event.key === "PageUp" || event.key === "PageDown") {
      const target = addMonths(from, event.key === "PageUp" ? -1 : 1);
      const day = Math.min(Number(from.slice(8)), daysBetween(target, addMonths(target, 1)));
      to = addDays(target, day - 1);
    } else return;
    event.preventDefault();
    if (to < today) to = today;
    moveFocus.current = to;
    setCursor(to);
    setHover(to);
    if (monthOf(to) !== month) onMonth(monthOf(to));
  };

  const atStart = month <= monthOf(today);

  return (
    <div className={styles.calendar}>
      <div className={styles.monthBar}>
        <button
          type="button"
          className={styles.turn}
          onClick={() => onMonth(addMonths(month, -1))}
          disabled={atStart}
          aria-label="Previous month"
          data-repeat
        >
          <Chevron back />
        </button>
        <h3 className={styles.monthName} aria-live="polite">
          {formatMonth(month)}
        </h3>
        <button
          type="button"
          className={styles.turn}
          onClick={() => onMonth(addMonths(month, 1))}
          aria-label="Next month"
          data-repeat
        >
          <Chevron />
        </button>
      </div>

      <div className={styles.weekdays} aria-hidden="true">
        {WEEKDAYS.map((d) => (
          <span key={d}>{d.slice(0, 2)}</span>
        ))}
      </div>

      <div
        key={month}
        ref={grid}
        className={styles.days}
        role="group"
        aria-label={`Nights in ${formatMonth(month)}. Use the arrow keys to move between days.`}
        onKeyDown={onKeyDown}
        onPointerLeave={() => setHover(null)}
      >
        {cells.map((date, i) => {
          if (!date) return <span key={i} className={styles.blank} />;
          const past = date < today;
          const known = avail[date];
          const taken = !past && isTaken(date);
          const isIn = date === checkIn;
          const isOut = date === checkOut;
          /* A taken night does not matter on the day one leaves. */
          const leave = taken && (isOut || date === lastDay);
          const far = !!checkIn && !checkOut && daysBetween(checkIn, date) > MAX_NIGHTS;
          const band =
            checkIn && end && date >= checkIn && date <= end
              ? date === checkIn
                ? "start"
                : date === end
                  ? "end"
                  : "mid"
              : undefined;
          const label = [
            formatLong(date),
            past
              ? "in the past"
              : known === undefined
                ? "checking"
                : !taken
                  ? "free"
                  : leave
                    ? "taken that night, but you can leave on this day"
                    : "taken, can be chosen for the waiting list",
            date === today ? "today" : "",
            mine.has(date) ? "your stay" : "",
            awaited.has(date) ? "you are on the waiting list" : "",
            isIn ? "chosen as check-in" : "",
            isOut ? "chosen as check-out" : "",
            far ? `more than ${MAX_NIGHTS} nights after your arrival` : "",
          ]
            .filter(Boolean)
            .join(", ");
          return (
            <button
              key={date}
              type="button"
              className={styles.day}
              data-date={date}
              data-taken={taken || undefined}
              data-leave={leave || undefined}
              data-far={far || undefined}
              data-mine={(!past && mine.has(date)) || undefined}
              data-unknown={(!past && known === undefined) || undefined}
              data-today={date === today || undefined}
              data-band={band}
              data-preview={(band && !checkOut) || undefined}
              data-edge={isIn ? "in" : isOut ? "out" : undefined}
              data-moving={(!past && moving.has(date)) || undefined}
              disabled={past}
              tabIndex={date === tabStop ? 0 : -1}
              aria-pressed={isIn || isOut || band === "mid"}
              aria-label={label}
              title={
                far
                  ? `A stay is at most ${MAX_NIGHTS} nights.`
                  : leave
                    ? "Taken that night, but you can leave on this day."
                    : taken
                      ? mine.has(date)
                        ? "Your stay."
                        : "Taken. You can still choose it and join the waiting list."
                      : undefined
              }
              onClick={() => {
                setCursor(date);
                onPick(date);
              }}
              onPointerEnter={() => setHover(date)}
            >
              <span className={styles.num}>{Number(date.slice(8))}</span>
              {isIn && <span className={styles.edgeLabel}>in</span>}
              {isOut && <span className={styles.edgeLabel}>out</span>}
              {!past && mine.has(date) && <span className={styles.mine} />}
              {!past && !mine.has(date) && awaited.has(date) && <span className={styles.awaited} />}
            </button>
          );
        })}
      </div>

      <ul className={styles.legend}>
        <li>
          <i data-key="free" /> Free
        </li>
        <li>
          <i data-key="taken" /> Taken (waiting list)
        </li>
        <li>
          <i data-key="mine" /> Your stay
        </li>
        {moving.size > 0 && (
          <li>
            <i data-key="moving" /> Being moved
          </li>
        )}
      </ul>
    </div>
  );
}

function Chevron({ back }: { back?: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path
        d={back ? "M9 2 4 7l5 5" : "M5 2l5 5-5 5"}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
