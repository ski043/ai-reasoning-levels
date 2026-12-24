import { useState } from "react";
import { DAY, dateKey, nightsBetween } from "@/lib/room";
import { Icon } from "./icons";
import { type Dates, firstOf, monthAfter, shift, showDate } from "./stays";

const formatter = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

export function monthRange(month: string) {
  const from = shift(month, -new Date(month).getUTCDay());
  const days =
    month === "9999-12-01"
      ? nightsBetween(from, "9999-12-31") + 1
      : nightsBetween(from, monthAfter(month, 1));
  const size = days > 35 ? 42 : 35;
  const last = month === "9999-12-01";
  return { from, to: last ? "9999-12-31" : shift(from, size), size: last ? days : size };
}

export function Calendar({
  dates,
  month,
  today,
  select,
  changeMonth,
  taken,
  loading,
}: {
  dates: Dates;
  month: string;
  today: string;
  select: (range: Dates) => void;
  changeMonth: (month: string) => void;
  taken: (day: string) => boolean;
  loading: boolean;
}) {
  const { checkIn, checkOut } = dates;
  const [hover, setHover] = useState("");
  const { from, size } = monthRange(month);
  const choosingEnd = !!checkIn && !checkOut;
  const tentative =
    choosingEnd && hover > checkIn && nightsBetween(checkIn, hover) <= 30 ? hover : checkOut;

  function pick(day: string) {
    setHover("");
    if (choosingEnd && day > checkIn) select({ checkIn, checkOut: day });
    else select({ checkIn: day, checkOut: "" });
    if (firstOf(day) !== month) changeMonth(firstOf(day));
  }
  function typed(field: keyof Dates, value: string) {
    const next = { ...dates, [field]: value };
    if (field === "checkIn" && value >= next.checkOut) next.checkOut = "";
    select(next);
    if (value && value >= today && value <= "9999-12-31" && value.length === 10)
      changeMonth(firstOf(value));
  }
  return (
    <div className="calendar">
      <div className="date-pair">
        <label className={!checkIn ? "current-field" : ""}>
          Check-in
          <input
            aria-label="Check-in"
            type="date"
            min={today}
            max="9999-12-30"
            value={checkIn}
            onChange={(e) => typed("checkIn", e.target.value)}
          />
        </label>
        <label className={choosingEnd ? "current-field" : ""}>
          Check-out
          <input
            aria-label="Check-out"
            type="date"
            min={
              checkIn && checkIn >= today && checkIn < "9999-12-31" ? shift(checkIn, 1) : shift(today, 1)
            }
            max="9999-12-31"
            value={checkOut}
            onChange={(e) => typed("checkOut", e.target.value)}
          />
        </label>
      </div>
      <div className="month-line">
        <h3>{formatter.format(new Date(month))}</h3>
        <div>
          {(checkIn || checkOut) && (
            <button type="button" className="clear" onClick={() => select({ checkIn: "", checkOut: "" })}>
              Clear
            </button>
          )}
          <button
            className="round"
            type="button"
            aria-label="Previous month"
            disabled={month <= firstOf(today)}
            onClick={() => changeMonth(monthAfter(month, -1))}
          >
            <Icon name="left" size={15} />
          </button>
          <button
            className="round"
            type="button"
            aria-label="Next month"
            disabled={month >= "9999-12-01"}
            onClick={() => changeMonth(monthAfter(month, 1))}
          >
            <Icon name="right" size={15} />
          </button>
        </div>
      </div>
      <div className="weekdays" aria-hidden="true">
        {"SMTWTFS".split("").map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <div
        className="days"
        role="group"
        aria-label="Choose dates"
        aria-busy={loading}
        onPointerLeave={() => setHover("")}
      >
        {Array.from({ length: size }, (_, i) => {
          const date = dateKey(Date.parse(from) + i * DAY);
          const past = date < today,
            busy = !past && taken(date);
          const start = date === checkIn,
            end = date === checkOut;
          const between = !!(checkIn && tentative && date > checkIn && date < tentative);
          const selected = start || end;
          const style = [
            firstOf(date) !== month && "adjacent",
            date === today && "today",
            busy && "taken",
            selected && "endpoint",
            between && "between",
            start && tentative && "start",
            end && checkIn && "end",
            !checkOut && tentative === date && "candidate",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <button
              key={date}
              className={style}
              type="button"
              disabled={past || (date === "9999-12-31" && !choosingEnd)}
              aria-pressed={selected}
              data-day={date}
              aria-label={[
                showDate(date),
                start ? "check-in" : end ? "check-out" : "",
                busy ? "night taken" : past || loading ? "" : "available",
              ]
                .filter(Boolean)
                .join(", ")}
              onClick={() => pick(date)}
              onPointerEnter={() => setHover(date)}
            >
              <span>{Number(date.slice(-2))}</span>
            </button>
          );
        })}
      </div>
      <div className="legend">
        <span>
          <i className="free-dot" />
          Available
        </span>
        <span>
          <i className="taken-dot" />
          Taken · waitlist
        </span>
        <span>UTC</span>
      </div>
    </div>
  );
}
