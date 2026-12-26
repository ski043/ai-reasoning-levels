import { useEffect, useRef, useState } from "react";
import { DAY, addDays, isoDay, nightCount, type Booking, type Night } from "@/lib/contracts";
import { Icon } from "./icons";
import { api } from "./client";

const weekdays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const fullFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});
const shortFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "short",
  month: "short",
  day: "numeric",
});
const monthFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
const latest = "9999-12-31";
export const monthOf = (date: string) => date.slice(0, 7) + "-01";
export const brief = (date: string) => shortFormat.format(new Date(date));
function changeMonth(first: string, offset: number) {
  const d = new Date(first);
  d.setUTCMonth(d.getUTCMonth() + offset);
  return isoDay(d.getTime());
}

type Props = {
  today: string;
  arrival: string;
  departure: string;
  move: Booking | null;
  update: (start: string, end: string) => void;
  onCheck: (value: boolean | null) => void;
  revision: number;
  disabled: boolean;
};

export function Calendar({ today, arrival, departure, move, update, onCheck, revision, disabled }: Props) {
  const [month, setMonth] = useState(() => monthOf(arrival || today));
  const [choose, setChoose] = useState<"in" | "out">(arrival && !departure ? "out" : "in");
  const [hover, setHover] = useState("");
  const [warn, setWarn] = useState("");
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [failure, setFailure] = useState(false);
  const [jump, setJump] = useState(false);
  const [focus, setFocus] = useState("");
  const grid = useRef<HTMLDivElement>(null);
  const first = addDays(month, -new Date(month).getUTCDay());
  const finalMonth = month === monthOf(latest);
  const next = finalMonth ? latest : changeMonth(month, 1);
  const cells = finalMonth ? nightCount(first, latest) + 1 : Math.ceil(nightCount(first, next) / 7) * 7;
  const end = finalMonth ? latest : addDays(first, cells);
  const monthTitle = monthFormat.format(new Date(month));
  const heading = arrival && departure ? "Your dates" : arrival ? "Choose check-out" : "Choose check-in";
  useEffect(() => {
    let stopped = false;
    const ctrl = new AbortController();
    async function refresh() {
      try {
        const periods = [[first, end]];
        if (arrival && departure && (arrival < first || departure > end)) periods.push([arrival, departure]);
        const result = await Promise.all(
          periods.map(([from, to]) =>
            api<{ nights: Night[] }>("/api/availability?from=" + from + "&to=" + to, { signal: ctrl.signal })
          )
        );
        if (stopped) return;
        const dates: Record<string, boolean> = {};
        for (const { nights } of result)
          for (const night of nights) {
            const own = move && night.date >= move.checkIn && night.date < move.checkOut;
            dates[night.date] = !own && !night.available;
          }
        setBusy(dates);
        setFailure(false);
        if (arrival && departure) {
          const count = nightCount(arrival, departure);
          onCheck(Array.from({ length: count }, (_, i) => addDays(arrival, i)).some((d) => dates[d]));
        } else onCheck(null);
      } catch {
        if (!stopped) {
          setFailure(true);
          onCheck(null);
        }
      }
    }
    refresh();
    const refreshTimer = window.setInterval(refresh, 5000);
    window.addEventListener("focus", refresh);
    return () => {
      stopped = true;
      ctrl.abort();
      clearInterval(refreshTimer);
      window.removeEventListener("focus", refresh);
    };
  }, [first, end, arrival, departure, move, revision, retry, onCheck]);

  useEffect(() => {
    if (!focus) return;
    grid.current?.querySelector<HTMLButtonElement>('[data-day="' + focus + '"]')?.focus();
  }, [focus]);

  function selected(day: string) {
    if (disabled || day < today) return;
    setWarn("");
    setHover("");
    if (choose === "out" && arrival && day > arrival) {
      if (nightCount(arrival, day) > 30) {
        setWarn("The longest stay is 30 nights. Choose an earlier check-out.");
        return;
      }
      update(arrival, day);
      setChoose("in");
    } else {
      update(day, "");
      setChoose("out");
    }
    if (monthOf(day) !== month) setMonth(monthOf(day));
  }
  function reset() {
    setHover("");
    setWarn("");
    setChoose("in");
    update("", "");
  }
  const cursor = choose === "out" && hover > arrival && nightCount(arrival, hover) <= 30 ? hover : departure;
  const visibleFocus =
    focus >= first && focus < end && focus >= today
      ? focus
      : arrival >= first && arrival < end
        ? arrival
        : today > first && today < end
          ? today
          : month;
  function go(day: string) {
    const dest = day.startsWith("+") ? latest : day < today ? today : day;
    setFocus(dest);
    if (dest < first || dest >= end) setMonth(monthOf(dest));
  }
  return (
    <section className="date-section" aria-label="Availability calendar">
      <div className="date-fields">
        <button
          type="button"
          className={choose === "in" && !departure ? "chosen" : ""}
          disabled={disabled}
          onClick={() => {
            setChoose("in");
            if (arrival) setMonth(monthOf(arrival));
            setJump(false);
          }}
        >
          <small>Check-in</small>
          {arrival ? brief(arrival) : "Add date"}
        </button>
        <Icon name="arrow" size={17} />
        <button
          type="button"
          className={choose === "out" ? "chosen" : ""}
          disabled={disabled}
          onClick={() => {
            setChoose(arrival ? "out" : "in");
            if (departure) setMonth(monthOf(departure));
            setJump(false);
          }}
        >
          <small>Check-out</small>
          {departure ? brief(departure) : "Add date"}
        </button>
      </div>
      <div className="cal-month">
        <button
          type="button"
          aria-label="Previous month"
          disabled={month <= monthOf(today)}
          onClick={() => setMonth(changeMonth(month, -1))}
        >
          <Icon name="back" size={17} />
        </button>
        {jump ? (
          <input
            autoFocus
            type="month"
            min={today.slice(0, 7)}
            max="9999-12"
            aria-label="Choose month"
            value={month.slice(0, 7)}
            onBlur={() => setJump(false)}
            onChange={(e) => {
              if (/^\d{4}-\d{2}$/.test(e.target.value) && e.target.value >= today.slice(0, 7))
                setMonth(e.target.value + "-01");
            }}
          />
        ) : (
          <button
            type="button"
            className="month-jump"
            onClick={() => setJump(true)}
            aria-label={"Jump to month, " + monthTitle}
          >
            {monthTitle}
            <Icon name="down" size={13} />
          </button>
        )}
        <button type="button" aria-label="Next month" disabled={finalMonth} onClick={() => setMonth(next)}>
          <Icon name="next" size={17} />
        </button>
      </div>
      <div className="days" ref={grid} onMouseLeave={() => setHover("")}>
        {weekdays.map((day) => (
          <span className="weekday" key={day}>
            {day}
          </span>
        ))}
        {Array.from({ length: cells }, (_, i) => {
          const date = isoDay(Date.parse(first) + i * DAY);
          const start = arrival === date,
            last = cursor === date;
          const inRange = !!arrival && date > arrival && date < cursor;
          const past = date < today;
          const active = start || date === departure;
          const full = busy[date];
          return (
            <button
              key={date}
              type="button"
              data-day={date}
              disabled={disabled || past || (date === latest && choose === "in")}
              tabIndex={date === visibleFocus ? 0 : -1}
              aria-label={
                fullFormat.format(new Date(date)) +
                (past ? ", past" : full ? ", taken, waiting list available" : date in busy ? ", available" : "")
              }
              aria-pressed={active}
              aria-current={date === today ? "date" : undefined}
              className={[
                "day",
                date === today ? "today" : "",
                month !== monthOf(date) ? "other" : "",
                start ? "start" : "",
                last ? "finish" : "",
                inRange ? "during" : "",
                cursor && arrival && date === arrival ? "from" : "",
                full ? "taken" : "",
                active ? "active" : "",
                last && !departure ? "preview" : "",
              ].join(" ")}
              onMouseEnter={() => setHover(date)}
              onFocus={() => setFocus(date)}
              onKeyDown={(e) => {
                const amount = (
                  { ArrowLeft: -1, ArrowRight: 1, ArrowDown: 7, ArrowUp: -7 } as Record<string, number>
                )[e.key];
                if (amount) {
                  e.preventDefault();
                  go(addDays(date, amount));
                }
              }}
              onClick={() => selected(date)}
            >
              <span>{Number(date.slice(-2))}</span>
            </button>
          );
        })}
      </div>
      <div className="legend">
        <span className="taken-key" />
        Taken · waitlist available
        {arrival ? (
          <button type="button" className="under" disabled={disabled} onClick={reset}>
            Clear dates
          </button>
        ) : (
          <span className="select-hint">{heading}</span>
        )}
      </div>
      {warn && (
        <p className="feedback" role="alert">
          {warn}
        </p>
      )}
      {failure && (
        <p className="feedback" role="alert">
          Couldn’t refresh availability.{" "}
          <button type="button" className="under" onClick={() => setRetry(retry + 1)}>
            Retry
          </button>
        </p>
      )}
    </section>
  );
}
