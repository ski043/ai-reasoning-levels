import { useEffect, useState } from "react";
import { DAY, dayOf, isoDate, MAX_NIGHTS, type Booking, type Night } from "@/lib/stays";
import { asDay, dateLabel, money, plural, readable, search, service } from "./requests";
import { Icon } from "../icons";

type SubmitMode = "hold" | "book" | "wait" | "move";
type Props = {
  today: number;
  price: number;
  stay?: Booking;
  pending: string;
  error: string;
  version: number;
  retry: () => void;
  clear: () => void;
  cancel: () => void;
  submit: (action: SubmitMode, start: number, end: number, name: string) => void;
};
function firstOfMonth(day: number, shift = 0) {
  const d = new Date(day * DAY);
  return dayOf(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + shift, 1));
}

export default function Calendar({
  today,
  price,
  stay,
  pending,
  error,
  version,
  retry,
  clear,
  cancel,
  submit,
}: Props) {
  const [start, setStart] = useState<number | null>(stay ? asDay(stay.checkIn) : null);
  const [end, setEnd] = useState<number | null>(stay ? asDay(stay.checkOut) : null);
  const [endpoint, setEndpoint] = useState<"in" | "out" | "done">(stay ? "done" : "in");
  const [month, setMonth] = useState(() => firstOfMonth(Math.max(start ?? today, today)));
  const [preview, setPreview] = useState<number | null>(null);
  const [guest, setGuest] = useState(stay?.guestName || "");
  const [message, setMessage] = useState("");
  const [calendar, setCalendar] = useState<{ key: string; taken: Set<number> }>();
  const [loadError, setLoadError] = useState("");
  const monday = (new Date(month * DAY).getUTCDay() + 6) % 7;
  const first = month - monday;
  const next = firstOfMonth(month, 1);
  const cells = Math.ceil((next - first) / 7) * 7;
  const from = Math.min(first, start ?? first);
  const to = Math.max(first + cells, end ?? first + cells);
  const path = search(from, to);
  const key = path + "#" + version;
  const ready = calendar?.key === key && !loadError;
  useEffect(() => {
    const controller = new AbortController();
    let running = false;
    const update = async () => {
      if (running || document.hidden) return;
      running = true;
      try {
        const data = await service<{ nights: Night[] }>(path, "GET", undefined, controller.signal);
        if (controller.signal.aborted) return;
        const booked = data.nights.filter((n) => !n.available).map((n) => asDay(n.date));
        setCalendar({ key, taken: new Set(booked) });
        setLoadError("");
      } catch (reason) {
        if (!controller.signal.aborted) setLoadError(readable(reason));
      } finally {
        running = false;
      }
    };
    void update();
    const poll = setInterval(update, 6000);
    document.addEventListener("visibilitychange", update);
    return () => {
      controller.abort();
      clearInterval(poll);
      document.removeEventListener("visibilitychange", update);
    };
  }, [path, key]);
  const occupied = (day: number) => {
    if (stay && day >= asDay(stay.checkIn) && day < asDay(stay.checkOut)) return false;
    return calendar?.taken.has(day) ?? false;
  };
  const anyTaken = (a: number, b: number) => {
    for (let day = a; day < b; day++) if (occupied(day)) return true;
    return false;
  };
  const complete = start !== null && end !== null;
  const count = complete ? end - start : 0;
  const booked = ready && complete && anyTaken(start, end);
  const past = start !== null && start < today;
  const unchanged = stay && complete && start === asDay(stay.checkIn) && end === asDay(stay.checkOut);
  const valid = ready && complete && !past && (!stay || (!booked && !unchanged)) && !pending;
  const visibleEnd =
    endpoint === "out" &&
    start !== null &&
    preview !== null &&
    preview > start &&
    preview - start <= MAX_NIGHTS
      ? preview
      : end;
  function resetMessages() {
    setMessage("");
    clear();
  }
  function choose(day: number) {
    resetMessages();
    if (endpoint !== "out" || start === null || day <= start) {
      setStart(day);
      setEnd(null);
      setEndpoint("out");
    } else if (day - start > MAX_NIGHTS) {
      setMessage("Choose up to " + MAX_NIGHTS + " nights, or select a new check-in date.");
      return;
    } else {
      setEnd(day);
      setEndpoint("done");
    }
    setPreview(null);
    if (day < month || day >= next) setMonth(firstOfMonth(day));
  }
  function pick(which: "in" | "out") {
    const day = which === "in" ? start : end;
    setEndpoint(start !== null ? which : "in");
    if (day !== null) setMonth(firstOfMonth(Math.max(day, today)));
    resetMessages();
  }
  function send(action: SubmitMode) {
    if (!valid) return;
    if (!guest.trim()) {
      setMessage("Enter a guest name for this stay.");
      return;
    }
    submit(action, start, end, guest.trim());
  }
  const notice = message || error || loadError || (past ? "Choose a check-in date of today or later." : "");
  return (
    <form
      className="stay-form"
      onSubmit={(e) => {
        e.preventDefault();
        send(stay ? "move" : booked ? "wait" : "book");
      }}
    >
      <div className="fare">
        {stay ? <h3>Change dates</h3> : <h3>The Northstar</h3>}
        <span>
          <b>{money(price)}</b> / night
        </span>
      </div>
      <div className="range">
        <button type="button" onClick={() => pick("in")} aria-pressed={endpoint === "in"}>
          <small>Check-in</small>
          <span className={start === null ? "empty" : ""}>
            {start === null ? "Select date" : dateLabel(start)}
          </span>
        </button>
        <Icon name="next" size={16} />
        <button type="button" onClick={() => pick("out")} aria-pressed={endpoint === "out"}>
          <small>Check-out</small>
          <span className={end === null ? "empty" : ""}>
            {end === null ? "Select date" : dateLabel(end)}
          </span>
        </button>
      </div>
      <div className="picker">
        <div className="month-bar">
          <button
            type="button"
            className="step-month"
            onClick={() => setMonth(firstOfMonth(month, -1))}
            aria-label="Previous month"
            disabled={month <= firstOfMonth(today)}
          >
            <Icon name="left" size={17} />
          </button>
          <strong aria-live="polite">{dateLabel(month, "month")}</strong>
          <button
            type="button"
            className="step-month"
            onClick={() => setMonth(next)}
            aria-label="Next month"
          >
            <Icon name="right" size={17} />
          </button>
        </div>
        <div
          className="days"
          onPointerLeave={() => setPreview(null)}
          aria-label="Nightly availability"
          aria-busy={!ready}
        >
          {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
            <div key={d} className="weekday">
              {d}
            </div>
          ))}
          {Array.from({ length: cells }, (_, i) => {
            const day = first + i;
            const adjacent = day < month || day >= next;
            const taken = ready && occupied(day);
            const selected = day === start || day === end;
            const middle = start !== null && visibleEnd !== null && day >= start && day <= visibleEnd;
            const entry = middle && day === start,
              exit = middle && day === visibleEnd;
            const text = day < today ? "past" : !ready ? "checking" : taken ? "unavailable" : "available";
            const tokens = [
              "night",
              taken ? "taken" : "",
              adjacent ? "neighbor" : "",
              middle ? "included" : "",
              entry ? "arrive" : "",
              exit ? "depart" : "",
              selected ? "chosen" : "",
              day === today ? "today" : "",
            ];
            return (
              <button
                type="button"
                key={day}
                className={tokens.join(" ")}
                disabled={day < today || !!pending}
                aria-label={dateLabel(day, "full") + ", " + text}
                aria-pressed={selected}
                data-date={isoDate(day)}
                onClick={() => choose(day)}
                onPointerEnter={() => setPreview(day)}
              >
                <span>{new Date(day * DAY).getUTCDate()}</span>
              </button>
            );
          })}
        </div>
        <div className="calendar-key">
          <span>
            <i /> Available
          </span>
          <span>
            <i /> Unavailable
          </span>
          <button type="button" onClick={() => setMonth(firstOfMonth(today))}>
            Today
          </button>
        </div>
      </div>
      <div className="stay-details">
        {!stay && (
          <label className="guest">
            <span>Guest name</span>
            <input
              value={guest}
              autoComplete="name"
              name="guestName"
              placeholder="Full name"
              required
              disabled={!!pending}
              onChange={(e) => {
                setGuest(e.target.value);
                resetMessages();
              }}
            />
          </label>
        )}
        {notice && (
          <p className="issue" role="alert">
            {notice}
            {loadError && (
              <button type="button" onClick={retry}>
                Retry
              </button>
            )}
          </p>
        )}
        {complete && (
          <div className="total">
            <span>
              {plural(count)} × {money(price)}
            </span>
            <strong>
              {money(count * price)} <small>USD</small>
            </strong>
          </div>
        )}
        {booked && (
          <p className="wait-info">
            {stay
              ? "Some nights are unavailable. Your current booking is unchanged."
              : "Some nights are taken. Join the list to book automatically as soon as all nights are available."}
          </p>
        )}
        <div className="actions">
          {stay ? (
            <button type="button" className="outline" disabled={!!pending} onClick={cancel}>
              Keep dates
            </button>
          ) : (
            !booked && (
              <button type="button" className="outline" disabled={!valid} onClick={() => send("hold")}>
                <Icon name="time" size={17} />
                {pending === "hold" ? "Holding…" : "Hold room"}
              </button>
            )
          )}
          <button className="primary" disabled={!valid} type="submit">
            {pending && pending !== "hold"
              ? "Saving…"
              : stay
                ? "Save dates"
                : booked
                  ? "Join waiting list"
                  : "Book now"}{" "}
            <Icon name="next" size={17} />
          </button>
        </div>
        {!complete && !notice && (
          <p className="fine">Select unavailable nights to join the waiting list.</p>
        )}
        {complete && !booked && !notice && (
          <p className="fine">Full refund 7+ days before check-in, half at 2–6 days, none later.</p>
        )}
      </div>
    </form>
  );
}
