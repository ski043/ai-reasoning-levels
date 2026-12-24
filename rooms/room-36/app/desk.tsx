"use client";

import { useEffect, useRef, useState } from "react";
import { day, dateAt, nightsBetween, room, type Booking } from "./hotel";
import { Icon } from "./icons";

const money = (cents: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
const dateLabel = (date: string, year = false) =>
  date
    ? new Date(date).toLocaleDateString("en-US", {
        timeZone: "UTC",
        month: "short",
        day: "numeric",
        year: year ? "numeric" : undefined,
      })
    : "Choose date";
const today = () => dateAt(Date.now());
const firstOf = (date: string) => date.slice(0, 7) + "-01";
const monthShift = (date: string, by: number) => {
  const d = new Date(date);
  d.setUTCMonth(d.getUTCMonth() + by);
  return dateAt(d.getTime());
};
const addDays = (date: string, days: number) => dateAt(Date.parse(date) + days * day);
const statuses = {
  confirmed: "Confirmed",
  waiting: "Waiting list",
  held: "On hold",
  cancelled: "Cancelled",
  expired: "Expired",
};
type Availability = { nights: { date: string; available: boolean }[] };
async function api<T>(path: string, method = "GET", payload?: object): Promise<T> {
  const res = await fetch("/api/" + path, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const data = await res.json().catch(() => {
    throw new Error("The front desk is temporarily unavailable. Please try again.");
  });
  if (!res.ok) throw new Error(data.error || "Unable to reach the front desk.");
  return data;
}
function HoldTime({ expiry, refresh }: { expiry: string; refresh: () => void }) {
  const [seconds, set] = useState(Math.ceil((Date.parse(expiry) - Date.now()) / 1000));
  useEffect(() => {
    const timer = setInterval(() => {
      const remaining = Math.ceil((Date.parse(expiry) - Date.now()) / 1000);
      set(remaining);
      if (remaining <= 0) {
        clearInterval(timer);
        refresh();
      }
    }, 500);
    return () => clearInterval(timer);
  }, [expiry, refresh]);
  return (
    <span>
      {seconds > 0
        ? Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0") + " remaining"
        : "Updating hold…"}
    </span>
  );
}

export default function Desk({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [manage, setManage] = useState(false),
    [list, setList] = useState<Booking[]>([]);
  const [selected, setSelected] = useState(""),
    [move, setMove] = useState<Booking>(),
    [cancel, setCancel] = useState("");
  const [guest, setGuest] = useState(""),
    [start, setStart] = useState(""),
    [end, setEnd] = useState("");
  const [month, setMonth] = useState(firstOf(today())),
    [calendar, setCalendar] = useState<Map<string, boolean>>(new Map());
  const [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0);
  const refresh = () => setRevision((v) => v + 1);
  const next = monthShift(month, 1);
  const length = start && end ? nightsBetween(start, end) : 0;
  const dates = Array.from({ length: nightsBetween(month, next) }, (_, i) => addDays(month, i));
  const stay = Array.from({ length }, (_, i) => addDays(start, i));
  const known = length > 0 && stay.every((date) => calendar.has(date));
  const free = (date: string) =>
    calendar.get(date) || (move && date >= move.checkIn && date < move.checkOut);
  const taken = known && stay.some((date) => !free(date));
  const active = list.find((b) => b.id === selected);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        if (manage) {
          const { bookings } = await api<{ bookings: Booking[] }>("bookings");
          if (live) setList(bookings.reverse());
        } else {
          const { nights } = await api<Availability>(
            "availability?from=" + addDays(month, -31) + "&to=" + addDays(next, 31),
          );
          if (live) setCalendar(new Map(nights.map((n) => [n.date, n.available])));
        }
      } catch (err) {
        if (live) setError((err as Error).message);
      }
    };
    void load();
    const timer = setInterval(load, 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [month, next, manage, revision]);
  function tab(value: boolean) {
    setManage(value);
    setNotice("");
    setError("");
    setCancel("");
    setSelected("");
    setMove(undefined);
    setStart("");
    setEnd("");
    setMonth(firstOf(today()));
    refresh();
  }
  function choose(date: string) {
    setError("");
    if (!start || end || date <= start) {
      setStart(date);
      setEnd("");
      return;
    }
    if (nightsBetween(start, date) > 30) {
      setError("Stays can be up to 30 nights.");
      return;
    }
    setEnd(date);
  }
  async function submit(action: "book" | "hold" | "wait" | "move" | "cancel" | "confirm") {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const id = move?.id || selected;
      const result =
        action === "move"
          ? await api<Booking>("bookings/" + id, "PATCH", { checkIn: start, checkOut: end })
          : action === "cancel"
            ? await api<Booking>("bookings/" + id, "DELETE")
            : action === "confirm"
              ? await api<Booking>("bookings/" + id + "/confirm", "POST")
              : await api<Booking>("bookings", "POST", {
                  guestName: guest,
                  checkIn: start,
                  checkOut: end,
                  hold: action === "hold",
                  waitlist: action === "wait",
                });
      setList((prev) => [result, ...prev.filter((b) => b.id !== result.id)]);
      setSelected(result.id);
      setManage(true);
      setMove(undefined);
      setCancel("");
      setGuest("");
      setStart("");
      setEnd("");
      setNotice(
        action === "move"
          ? "Your dates have been changed."
          : result.status === "held"
            ? "Your room is on hold. Confirm before time runs out."
            : result.status === "waiting"
              ? "You’re on the waiting list. Your stay will be confirmed automatically if all nights open up."
              : result.status === "cancelled"
                ? "Your stay has been cancelled."
                : "Your stay is confirmed.",
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      refresh();
    }
  }
  function change(b: Booking) {
    tab(false);
    setMove(b);
    setMonth(firstOf(b.checkIn < today() ? today() : b.checkIn));
  }
  const confirmCancel = active && cancel === active.id;
  const until = active ? nightsBetween(today(), active.checkIn) : 0;
  const refund =
    active?.status === "confirmed"
      ? until >= 7
        ? active.totalPrice
        : until >= 2
          ? Math.floor(active.totalPrice / 2)
          : 0
      : 0;
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
      aria-label="Aurora Suite reservations"
    >
      <section className="desk">
        <div className="deskHead">
          <div>
            <div className="eyebrow">Room 36</div>
            <h2>Aurora Suite</h2>
          </div>
          <button className="round" aria-label="Close reservations" onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        <div className="tabs">
          <button disabled={busy} className={!manage ? "chosen" : ""} onClick={() => tab(false)}>
            {move ? "Change dates" : "Book a stay"}
          </button>
          <button disabled={busy} className={manage ? "chosen" : ""} onClick={() => tab(true)}>
            Manage stays
          </button>
        </div>
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!manage ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (known && !(move && taken)) void submit(move ? "move" : taken ? "wait" : "book");
            }}
          >
            {move && (
              <div className="moving">
                <strong>{move.guestName}</strong> · {dateLabel(move.checkIn)} –{" "}
                {dateLabel(move.checkOut, true)}
                <button type="button" onClick={() => tab(true)}>
                  Back
                </button>
              </div>
            )}
            <div className="dates">
              <button
                type="button"
                className={!start || end ? "current" : ""}
                onClick={() => {
                  setStart("");
                  setEnd("");
                }}
              >
                <small>Check-in</small>
                {dateLabel(start, true)}
              </button>
              <button type="button" className={start && !end ? "current" : ""} onClick={() => setEnd("")}>
                <small>Check-out</small>
                {dateLabel(end, true)}
              </button>
            </div>
            <div className="month">
              <button
                aria-label="Previous month"
                type="button"
                disabled={month <= firstOf(today())}
                onClick={() => setMonth(monthShift(month, -1))}
              >
                <Icon name="prev" />
              </button>
              <strong>
                {new Date(month).toLocaleDateString("en-US", {
                  timeZone: "UTC",
                  month: "long",
                  year: "numeric",
                })}
              </strong>
              <button aria-label="Next month" type="button" onClick={() => setMonth(next)}>
                <Icon name="next" />
              </button>
            </div>
            <div className="calendar">
              {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
                <small key={d}>{d}</small>
              ))}
              {dates.map((date, i) => (
                <button
                  type="button"
                  aria-label={
                    date + (date >= today() && calendar.has(date) && !free(date) ? " · taken" : "")
                  }
                  key={date}
                  style={i === 0 ? { gridColumnStart: new Date(date).getUTCDay() + 1 } : {}}
                  className={
                    (date === start || date === end
                      ? "endpoint"
                      : date > start && date < end
                        ? "range"
                        : "") + (date >= today() && calendar.has(date) && !free(date) ? " taken" : "")
                  }
                  disabled={date < today()}
                  onClick={() => choose(date)}
                >
                  {i + 1}
                </button>
              ))}
            </div>
            <div className="legend">
              <span />
              Taken night · Select to join the waiting list
            </div>
            {!move && (
              <label className="name">
                Guest name
                <input
                  autoComplete="name"
                  placeholder="Full name"
                  required
                  maxLength={100}
                  value={guest}
                  onChange={(e) => setGuest(e.target.value)}
                />
              </label>
            )}
            <div className="total">
              <span>
                {money(room.pricePerNight)}{" "}
                {length ? "× " + length + " night" + (length === 1 ? "" : "s") : "per night"}
              </span>
              <strong>{length ? money(room.pricePerNight * length) : ""}</strong>
            </div>
            {taken && (
              <p className="hint">
                {move
                  ? "Some nights are taken. Choose other dates."
                  : "If all nights become available, your stay will be confirmed automatically."}
              </p>
            )}
            <div className="actions">
              {!move && !taken && (
                <button
                  type="button"
                  className="outline"
                  disabled={busy || !known || !guest.trim()}
                  onClick={() => submit("hold")}
                >
                  Hold room
                </button>
              )}
              <button className="primary" disabled={busy || !known || (move ? !!taken : !guest.trim())}>
                {move ? "Save new dates" : taken ? "Join waiting list" : "Book now"}
              </button>
            </div>
            <p className="policy">
              Cancel 7+ days before check-in for a full refund, 2–6 days for half, or later for no refund.
              Dates use UTC.
            </p>
          </form>
        ) : active ? (
          <div className="details">
            <button className="back" disabled={busy} onClick={() => tab(true)}>
              <Icon name="prev" />
              All stays
            </button>
            <div className="ticket">
              <div className="state">
                <strong>{statuses[active.status]}</strong>
                {active.holdExpiresAt && <HoldTime expiry={active.holdExpiresAt} refresh={refresh} />}
              </div>
              <h3>{active.guestName}</h3>
              <div className="row">
                <small>Check-in</small>
                {dateLabel(active.checkIn, true)}
              </div>
              <div className="row">
                <small>Check-out</small>
                {dateLabel(active.checkOut, true)}
              </div>
              <div className="row">
                <small>Total</small>
                {money(active.totalPrice)}
              </div>
              {active.status === "cancelled" && (
                <div className="row">
                  <small>Refund</small>
                  {money(active.refundAmount)}
                </div>
              )}
              <p className="reference">{active.id}</p>
            </div>
            {confirmCancel ? (
              <>
                <p className="hint">
                  Cancel this{" "}
                  {active.status === "waiting"
                    ? "waiting list place"
                    : active.status === "held"
                      ? "hold"
                      : "stay"}
                  ? {active.status === "confirmed" && "You will receive a refund of " + money(refund) + "."}
                </p>
                <div className="actions">
                  <button className="outline" disabled={busy} onClick={() => setCancel("")}>
                    Go back
                  </button>
                  <button className="danger" disabled={busy} onClick={() => submit("cancel")}>
                    Yes, cancel
                  </button>
                </div>
              </>
            ) : (
              <div className="actions">
                {["held", "confirmed", "waiting"].includes(active.status) && (
                  <button
                    disabled={busy}
                    className="outline"
                    onClick={() => {
                      setNotice("");
                      setCancel(active.id);
                    }}
                  >
                    {active.status === "waiting"
                      ? "Leave waiting list"
                      : active.status === "held"
                        ? "Cancel hold"
                        : "Cancel stay"}
                  </button>
                )}
                {active.status === "confirmed" && (
                  <button disabled={busy} className="primary" onClick={() => change(active)}>
                    Change dates
                  </button>
                )}
                {active.status === "held" && (
                  <button disabled={busy} className="primary" onClick={() => submit("confirm")}>
                    Confirm stay
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="stays">
            {!list.length && (
              <div className="empty">
                No stays yet.
                <button className="primary" onClick={() => tab(false)}>
                  Book a stay
                </button>
              </div>
            )}
            {list.map((b) => (
              <button
                key={b.id}
                onClick={() => {
                  setSelected(b.id);
                  setNotice("");
                  setError("");
                }}
              >
                <div>
                  <strong>{b.guestName}</strong>
                  <p>
                    {dateLabel(b.checkIn)} – {dateLabel(b.checkOut, true)}
                  </p>
                </div>
                <span>{statuses[b.status]}</span>
                <Icon name="next" />
              </button>
            ))}
          </div>
        )}
      </section>
    </dialog>
  );
}
