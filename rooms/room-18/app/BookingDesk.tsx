"use client";

import { useCallback, useEffect, useState } from "react";
import { type Booking, type Night, DAY, dateString, days, refund, room } from "@/lib/room";
import { Icon } from "./icons";

const money = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0 }).format(
    cents / 100,
  );
const label = (date: string, year = false) =>
  new Date(date).toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    year: year ? "numeric" : undefined,
    timeZone: "UTC",
  });
const today = () => dateString(Date.now());
const monthOf = (date: string) => date.slice(0, 7) + "-01";
function nextMonth(date: string, n: number) {
  const t = new Date(date);
  t.setUTCMonth(t.getUTCMonth() + n, 1);
  return dateString(+t);
}
const key = "manta-suite.stays";
function loadSaved(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "[]");
    if (Array.isArray(saved)) return saved.filter((x) => typeof x === "string");
  } catch {}
  return [];
}
async function call<T>(path: string, method = "GET", input?: object): Promise<T> {
  const response = await fetch("/api/" + path, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: input ? JSON.stringify(input) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Could not complete your request.");
  return data;
}
type View = "new" | "list" | "detail" | "edit" | "cancel";
const titles = {
  new: "Book a stay",
  list: "My stays",
  detail: "Stay details",
  edit: "Change dates",
  cancel: "Cancel this stay?",
};
const badges = {
  confirmed: "Confirmed",
  cancelled: "Cancelled",
  held: "On hold",
  waiting: "On waiting list",
  expired: "Expired",
};

function Calendar({
  start,
  end,
  choose,
  existing,
  change,
  refresh,
}: {
  start: string;
  end: string;
  choose: (a: string, b: string) => void;
  existing?: Booking;
  change: (busy: boolean | null) => void;
  refresh: number;
}) {
  const current = today();
  const [month, setMonth] = useState(monthOf(start || current));
  const [range, setRange] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState(false);
  const from = start && start < month ? start : month;
  const to = end && end > nextMonth(month, 1) ? end : nextMonth(month, 1);
  const count = days(month, nextMonth(month, 1));
  const pad = new Date(month).getUTCDay();

  useEffect(() => {
    let active = true;
    async function sync() {
      try {
        const { nights } = await call<{ nights: Night[] }>(`availability?from=${from}&to=${to}`);
        if (!active) return;
        const result: Record<string, boolean> = {};
        for (const n of nights)
          result[n.date] =
            n.available || !!(existing && n.date >= existing.checkIn && n.date < existing.checkOut);
        setRange(result);
        setFailed(false);
      } catch {
        if (active) setFailed(true);
      }
    }
    sync();
    const timer = setInterval(sync, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [from, to, existing, refresh]);

  useEffect(() => {
    if (!start || !end || failed) {
      change(null);
      return;
    }
    let taken = false;
    for (let i = 0; i < days(start, end); i++) {
      const date = dateString(Date.parse(start) + i * DAY);
      if (range[date] === undefined) {
        change(null);
        return;
      }
      if (!range[date]) taken = true;
    }
    change(taken);
  }, [range, start, end, failed, change]);

  return (
    <div className="calendar">
      <div className="month">
        <button
          type="button"
          aria-label="Previous month"
          disabled={month <= monthOf(current)}
          onClick={() => setMonth(nextMonth(month, -1))}
        >
          <Icon name="prev" size={16} />
        </button>
        <strong>
          {new Date(month).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}
        </strong>
        <button type="button" aria-label="Next month" onClick={() => setMonth(nextMonth(month, 1))}>
          <Icon name="next" size={16} />
        </button>
      </div>
      <div className="grid">
        {"SMTWTFS".split("").map((d, i) => (
          <span key={i}>{d}</span>
        ))}
        {Array.from({ length: pad }, (_, i) => (
          <span key={i} />
        ))}
        {Array.from({ length: count }, (_, i) => {
          const date = dateString(Date.parse(month) + i * DAY);
          const past = date < current,
            taken = range[date] === false;
          const canEnd = start && !end && date > start;
          const endpoint = date === start || date === end;
          return (
            <button
              type="button"
              key={date}
              disabled={past}
              aria-label={date + (past ? ", past" : taken ? ", occupied" : ", available")}
              aria-pressed={endpoint}
              title={taken ? "Night occupied · Available for check-out or waiting list" : label(date, true)}
              className={[
                taken && !past ? "taken" : "",
                endpoint ? "chosen" : "",
                date > start && date < end ? "between" : "",
                date === current ? "today" : "",
              ].join(" ")}
              onClick={() => (canEnd ? choose(start, date) : choose(date, ""))}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <div className="legend">
        <span>
          <i />
          Available
        </span>
        <span>
          <i />
          Occupied night
        </span>
        <span>
          <i />
          Your dates
        </span>
      </div>
      {failed && <div role="alert">Couldn’t load availability. Retrying…</div>}
    </div>
  );
}

export function BookingDesk() {
  const [view, setView] = useState<View>("new");
  const [start, setStart] = useState(""),
    [end, setEnd] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<boolean | null>(null);
  const [now, setNow] = useState(Date.now());
  const [records, setRecords] = useState<Booking[]>([]);
  const [saved, setSaved] = useState(loadSaved);
  const [selected, setSelected] = useState("");
  const [lookup, setLookup] = useState("");
  const [working, setWorking] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const record = records.find((b) => b.id === selected);
  const nights = start && end ? days(start, end) : 0;
  const editing = view === "edit",
    calendar = view === "new" || editing;
  const invalid = nights > 30;
  const waiting = busy && !editing;
  const left = record?.holdExpiresAt
    ? Math.max(0, Math.ceil((Date.parse(record.holdExpiresAt) - now) / 1000))
    : 0;
  const update = useCallback((booking: Booking) => {
    setRecords((old) => [booking, ...old.filter((b) => b.id !== booking.id)]);
  }, []);

  useEffect(() => {
    if (!saved.length || working || view === "new") return;
    let active = true;
    let reading = false;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    async function sync() {
      if (reading) return;
      reading = true;
      try {
        if (view === "list") {
          const ids = new Set(saved);
          const list = await call<{ bookings: Booking[] }>("bookings");
          if (active) setRecords(list.bookings.filter((b) => ids.has(b.id)).reverse());
        } else if (selected) {
          const b = await call<Booking>("bookings/" + selected);
          if (active) update(b);
        }
        if (active) setError((old) => (old.startsWith("Couldn’t refresh") ? "" : old));
      } catch {
        if (active) setError("Couldn’t refresh your stays. We’ll retry shortly.");
      } finally {
        reading = false;
      }
    }
    sync();
    const poll = setInterval(sync, view === "list" || view === "detail" ? 2400 : 10000);
    return () => {
      active = false;
      clearInterval(timer);
      clearInterval(poll);
    };
  }, [saved, view, selected, working, refresh, update]);
  useEffect(() => {
    if (record?.status === "held" && !left) setRefresh((r) => r + 1);
  }, [record?.status, left]);
  useEffect(() => {
    document.querySelector("dialog")?.scrollTo(0, 0);
  }, [view, selected]);

  function choose(a: string, b: string) {
    setStart(a);
    setEnd(b);
    setBusy(null);
    setError("");
  }
  function open(target: View, id?: string) {
    setError("");
    setMessage("");
    setCopied(false);
    if (target === "new") {
      choose("", "");
      setName("");
    }
    if (target === "edit" && record) choose(record.checkIn, record.checkOut);
    if (id) setSelected(id);
    setView(target);
  }
  async function submit(action: "hold" | "book" | "wait" | "change" | "cancel" | "confirm" | "find") {
    if (working) return;
    setWorking(true);
    setError("");
    setMessage("");
    try {
      let b: Booking;
      const item = "bookings/" + selected;
      const dates = { checkIn: start, checkOut: end };
      if (action === "find") {
        if (!/^[0-9a-f-]{36}$/i.test(lookup.trim()))
          throw new Error("Enter the complete booking ID shown in your stay details.");
        b = await call<Booking>("bookings/" + lookup.trim().toLowerCase());
      } else if (action === "change") b = await call<Booking>(item, "PATCH", dates);
      else if (action === "cancel") b = await call<Booking>(item, "DELETE");
      else if (action === "confirm") b = await call<Booking>(item + "/confirm", "POST");
      else
        b = await call<Booking>("bookings", "POST", {
          guestName: name,
          ...dates,
          hold: action === "hold",
          waitlist: action === "wait",
        });
      update(b);
      setNow(Date.now());
      const ids = Array.from(new Set([b.id, ...loadSaved(), ...saved]));
      setSaved(ids);
      try {
        localStorage.setItem(key, JSON.stringify(ids));
      } catch {}
      open("detail", b.id);
      setLookup("");
      if (action === "change") setMessage("Your dates have been updated.");
      if (action === "book" || action === "confirm" || (action === "wait" && b.status === "confirmed"))
        setMessage("Your stay is confirmed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t complete your request. Please try again.");
      setRefresh((r) => r + 1);
    } finally {
      setWorking(false);
    }
  }
  const disabled = working || !nights || invalid || busy === null || (editing ? busy : !name.trim());
  const alerts = (
    <>
      {error && <div role="alert">{error}</div>}
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
    </>
  );
  return (
    <div className="desk">
      <div className="eyebrow">
        The Manta Suite <i /> 18
      </div>
      <h2>{titles[view]}</h2>
      {(view === "new" || view === "list") && (
        <div className="tabs">
          <button disabled={working} aria-pressed={view === "new"} onClick={() => open("new")}>
            New stay
          </button>
          <button disabled={working} aria-pressed={view === "list"} onClick={() => open("list")}>
            My stays
          </button>
        </div>
      )}
      {calendar ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!disabled) submit(editing ? "change" : waiting ? "wait" : "book");
          }}
        >
          <div className="dates">
            <button type="button" className={!start ? "pending" : ""} onClick={() => choose("", "")}>
              <small>Check-in</small>
              {start ? label(start, true) : "Select date"}
            </button>
            <Icon name="arrow" size={18} />
            <button
              type="button"
              className={start && !end ? "pending" : ""}
              onClick={() => choose(start, "")}
            >
              <small>Check-out</small>
              {end ? label(end, true) : "Select date"}
            </button>
          </div>
          <Calendar
            start={start}
            end={end}
            choose={choose}
            existing={editing ? record : undefined}
            change={setBusy}
            refresh={refresh}
          />
          {!editing && (
            <label>
              Guest name
              <input
                required
                value={name}
                autoComplete="name"
                placeholder="Full name"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          {invalid ? (
            <div role="alert">Choose a stay of 1 to 30 nights.</div>
          ) : (
            busy && (
              <p className="notice">
                {editing
                  ? "Some nights are occupied. Choose other dates to move your stay."
                  : "Some nights are occupied. Join the waiting list to book automatically when all nights open up."}
              </p>
            )
          )}
          <div className="total">
            <span>
              {money(room.pricePerNight)}{" "}
              {nights ? `× ${nights} night${nights === 1 ? "" : "s"}` : "per night"}
            </span>
            <strong>{nights ? money(nights * room.pricePerNight) : "USD"}</strong>
          </div>
          {alerts}
          <div className="actions">
            {editing ? (
              <button type="button" disabled={working} onClick={() => open("detail")}>
                Back
              </button>
            ) : (
              !waiting && (
                <button type="button" disabled={!!disabled} onClick={() => submit("hold")}>
                  Hold dates
                </button>
              )
            )}
            <button type="submit" className="primary" disabled={!!disabled}>
              {working ? "Saving…" : editing ? "Save changes" : waiting ? "Join waiting list" : "Book now"}
            </button>
          </div>
        </form>
      ) : view === "list" ? (
        <>
          <form
            className="lookup"
            onSubmit={(e) => {
              e.preventDefault();
              submit("find");
            }}
          >
            <input
              aria-label="Booking ID"
              value={lookup}
              placeholder="Enter a booking ID"
              onChange={(e) => setLookup(e.target.value)}
              required
            />
            <button className="primary" disabled={working || !lookup.trim()}>
              Find
            </button>
          </form>
          {alerts}
          {records.length === 0 && <p>No stays saved on this device. Enter a booking ID to find a stay.</p>}
          {records.map((b) => (
            <button key={b.id} className="stay" onClick={() => open("detail", b.id)}>
              <span>
                <b>{b.guestName}</b>
                <br />
                {label(b.checkIn)} – {label(b.checkOut, true)}
              </span>
              <span className={"badge " + b.status}>{badges[b.status]}</span>
              <Icon name="next" size={16} />
            </button>
          ))}
        </>
      ) : (
        record && (
          <>
            <div className="summary">
              <div className="summary-name">
                <h3>{record.guestName}</h3>
                <span className={"badge " + record.status}>{badges[record.status]}</span>
              </div>
              <p>
                {label(record.checkIn, true)} – {label(record.checkOut, true)}
              </p>
              <div className="total">
                {days(record.checkIn, record.checkOut)}{" "}
                {days(record.checkIn, record.checkOut) === 1 ? "night" : "nights"} · USD
                <strong>{money(record.totalPrice)}</strong>
              </div>
              <small>Booking ID</small>
              <button
                className="id"
                title="Copy booking ID"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(record.id);
                    setCopied(true);
                  } catch {
                    setError("Select and copy the booking ID to save it.");
                  }
                }}
              >
                {record.id}
                <Icon name={copied ? "check" : "copy"} size={15} />
              </button>
            </div>
            {alerts}
            {view === "cancel" ? (
              <>
                <p>
                  {record.status === "confirmed"
                    ? `Cancelling now returns ${money(refund(record, today()))}. You receive a full refund at least 7 days before check-in, half with 2–6 days left, and no refund with less than 2 days left.`
                    : record.status === "waiting"
                      ? "You’ll give up your place on the waiting list."
                      : "Your held nights will be released."}
                </p>
                <div className="actions">
                  <button disabled={working} onClick={() => open("detail")}>
                    Go back
                  </button>
                  <button className="danger" disabled={working} onClick={() => submit("cancel")}>
                    Confirm cancellation
                  </button>
                </div>
              </>
            ) : (
              <>
                {record.status === "cancelled" && <p>Refund amount · {money(record.refundAmount)}</p>}
                {record.status === "held" && (
                  <p aria-live="off">
                    Time to confirm ·{" "}
                    <b>
                      {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
                    </b>
                  </p>
                )}
                {record.status === "waiting" && (
                  <p>
                    You’ll be confirmed automatically when all your nights are free. Check your status here at
                    any time.
                  </p>
                )}
                {record.status === "expired" && (
                  <p>This hold has ended. Choose a new stay to check availability.</p>
                )}
                {record.status === "confirmed" && (
                  <p>Save your booking ID to manage this stay from another device.</p>
                )}
                <div className="actions">
                  {["held", "waiting", "confirmed"].includes(record.status) && (
                    <button onClick={() => open("cancel")} disabled={working}>
                      Cancel{" "}
                      {record.status === "held" ? "hold" : record.status === "waiting" ? "request" : "stay"}
                    </button>
                  )}
                  {record.status === "confirmed" && (
                    <button className="primary" onClick={() => open("edit")}>
                      Change dates
                    </button>
                  )}
                  {record.status === "held" && (
                    <button className="primary" onClick={() => submit("confirm")} disabled={working || !left}>
                      Confirm stay
                    </button>
                  )}
                </div>
                <div className="links">
                  <button onClick={() => open("list")}>My stays</button>
                  <button onClick={() => open("new")}>New stay</button>
                </div>
              </>
            )}
          </>
        )
      )}
    </div>
  );
}
