"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { type Booking, room, isoDate, daysBetween, plusDays, refund } from "@/lib/hotel";
import { Icon, Shell } from "./icons";
import "./reservations.css";

const key = "blue-hour-stays";
const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
// An embedded hotel page may be denied access to persistent browser storage.
let sessionIds: string[] = [];
const money = (cents: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
const format = (date: string, full = false) =>
  new Date(date).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: full ? "long" : "short",
    day: "numeric",
    year: "numeric",
  });
const range = (b: Booking) => format(b.checkIn) + " – " + format(b.checkOut);
const labels = {
  confirmed: "Confirmed",
  held: "On hold",
  waiting: "On the waiting list",
  cancelled: "Cancelled",
  expired: "Hold expired",
};
const shiftMonth = (first: string, delta: number) => {
  const d = new Date(first);
  d.setUTCMonth(d.getUTCMonth() + delta);
  return isoDate(d.getTime());
};
const monthOf = (date: string) => date.slice(0, 7) + "-01";
type Night = { date: string; available: boolean };
class DeskError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
async function api<T>(path: string, method = "GET", input?: object): Promise<T> {
  const response = await fetch("/api/" + path, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: input ? JSON.stringify(input) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new DeskError(data.error, response.status);
  return data;
}
const reason = (e: unknown) =>
  e instanceof DeskError ? e.message : "The front desk couldn't be reached. Please try again.";
function recall() {
  try {
    const list = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.from(new Set([...sessionIds, ...(Array.isArray(list) ? list.filter(isId) : [])]));
  } catch {
    return sessionIds;
  }
}

function DateBook({
  today,
  editing,
  submit,
  working,
  error,
  clearError,
  refresh,
}: {
  today: string;
  editing: Booking | null;
  submit: (body: object) => void;
  working: boolean;
  error: string;
  clearError: () => void;
  refresh: number;
}) {
  const [guest, setGuest] = useState(editing?.guestName || "");
  const [start, setStart] = useState(editing && editing.checkIn >= today ? editing.checkIn : today);
  const [end, setEnd] = useState(editing && editing.checkOut > start ? editing.checkOut : plusDays(start, 1));
  const [choosing, setChoosing] = useState<"start" | "end">("start");
  const [month, setMonth] = useState(monthOf(start));
  const [availability, setAvailability] = useState<{ [key: string]: boolean }>({});
  const [issue, setIssue] = useState("");
  const [retry, setRetry] = useState(0);
  const next = shiftMonth(month, 1);
  const count = daysBetween(start, end);
  const valid = count >= 1 && count <= 30 && start >= today;
  const from = valid && start < month ? start : month;
  const to = valid && end > next ? end : next;

  useEffect(() => {
    let disposed = false;
    async function update() {
      try {
        const intervals =
          daysBetween(from, to) > 95
            ? [
                [month, next],
                [start, end],
              ]
            : [[from, to]];
        const results = await Promise.all(
          intervals.map(([a, b]) => api<{ nights: Night[] }>("availability?from=" + a + "&to=" + b)),
        );
        if (disposed) return;
        const data: Record<string, boolean> = {};
        for (const { nights } of results)
          for (const n of nights) {
            data[n.date] = n.available || !!(editing && n.date >= editing.checkIn && n.date < editing.checkOut);
          }
        setAvailability(data);
        setIssue("");
      } catch (e) {
        if (!disposed) setIssue(reason(e));
      }
    }
    update();
    const t = window.setInterval(update, 4500);
    return () => {
      disposed = true;
      window.clearInterval(t);
    };
  }, [month, next, start, end, from, to, refresh, editing, retry]);

  const dates = Array.from({ length: valid ? count : 0 }, (_, i) => plusDays(start, i));
  const loaded = dates.every((date) => date in availability) && !issue;
  const taken = dates.some((date) => availability[date] === false);
  const disabled = working || !loaded || !valid || !!(editing && taken);
  const choose = (date: string) => {
    clearError();
    if (choosing === "start" || date <= start) {
      setStart(date);
      setEnd(plusDays(date, 1));
      setChoosing("end");
    } else {
      setEnd(date);
      setChoosing("start");
    }
  };
  const field = (date: string, part: "start" | "end") => (
    <button
      type="button"
      className={choosing === part ? "current" : ""}
      onClick={() => {
        setChoosing(part);
        setMonth(monthOf(date));
      }}
    >
      <small>{part === "start" ? "Check-in" : "Check-out"}</small>
      <strong>{format(date)}</strong>
    </button>
  );
  const request = (hold: boolean) => {
    if (disabled) return;
    submit(
      editing
        ? { checkIn: start, checkOut: end }
        : { guestName: guest, checkIn: start, checkOut: end, hold, waitlist: taken },
    );
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        request(false);
      }}
    >
      <div className="dates">
        {field(start, "start")}
        <span>→</span>
        {field(end, "end")}
      </div>
      <section className="calendar" aria-label="Nightly availability">
        <div className="cal-nav">
          <button
            className="round"
            type="button"
            aria-label="Previous month"
            onClick={() => setMonth(shiftMonth(month, -1))}
            disabled={month <= monthOf(today)}
          >
            <Icon name="left" size={16} />
          </button>
          <strong>
            {new Date(month).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long" })}
          </strong>
          <button
            className="round"
            type="button"
            aria-label="Next month"
            disabled={month >= "9999-12-01"}
            onClick={() => setMonth(next)}
          >
            <Icon name="right" size={16} />
          </button>
        </div>
        <div className="days">
          {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
            <small key={d}>{d}</small>
          ))}
          {Array.from({ length: daysBetween(month, next) }, (_, i) => {
            const d = plusDays(month, i),
              held = availability[d] === false,
              past = d < today;
            return (
              <button
                type="button"
                key={d}
                onClick={() => choose(d)}
                disabled={past}
                style={i === 0 ? { gridColumnStart: new Date(month).getUTCDay() + 1 } : undefined}
                className={[
                  d === start ? "arrive" : d === end ? "depart" : d > start && d < end ? "staying" : "",
                  held ? "taken" : "",
                  d === today ? "today" : "",
                ].join(" ")}
                aria-pressed={d === start || d === end}
                aria-label={
                  format(d, true) + (past ? " past" : held ? " unavailable night" : " available night")
                }
              >
                <span>{i + 1}</span>
              </button>
            );
          })}
        </div>
        <div className="legend">
          <span>Available</span>
          <span>Taken</span>
          <span>Selected stay</span>
        </div>
      </section>
      {!editing && (
        <label className="input">
          Guest name
          <input
            autoComplete="name"
            placeholder="Full name"
            value={guest}
            required
            maxLength={100}
            onChange={(e) => {
              setGuest(e.target.value);
              clearError();
            }}
          />
        </label>
      )}
      <div className="price">
        <span>
          {money(room.pricePerNight)} × {count} {count === 1 ? "night" : "nights"}
        </span>
        <strong>
          {money(count * room.pricePerNight)} <small>USD</small>
        </strong>
      </div>
      {!valid ? (
        <p className="error">Choose a stay of 1 to 30 nights, starting today or later.</p>
      ) : issue ? (
        <p className="error">
          {issue}{" "}
          <button type="button" className="under" onClick={() => setRetry(retry + 1)}>
            Try again
          </button>
        </p>
      ) : taken ? (
        <p className="notice">
          {editing
            ? "These dates overlap another stay. Your original reservation is unchanged."
            : "Some nights are taken. Join the waiting list to book automatically when all nights are free."}
        </p>
      ) : null}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        {!editing && !taken && (
          <button
            type="button"
            className="outline"
            disabled={disabled}
            onClick={(e) => {
              if (e.currentTarget.form?.reportValidity()) request(true);
            }}
          >
            Hold dates
          </button>
        )}
        <button type="submit" className="primary" disabled={disabled}>
          {working ? "Saving…" : editing ? "Save new dates" : taken ? "Join waiting list" : "Book now"}
        </button>
      </div>
      <p className="fine">
        {editing
          ? "Moving a stay releases the old dates immediately."
          : "Full refund 7+ days before check-in, 50% at 2–6 days, and no refund within 1 day. Dates use UTC."}
      </p>
    </form>
  );
}

export default function Reservations({ onClose }: { onClose: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [page, setPage] = useState<"new" | "mine" | "stay" | "edit" | "cancel">("new");
  const [ids, setIds] = useState<string[]>(recall);
  const [records, setRecords] = useState<Record<string, Booking>>({});
  const [current, setCurrent] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [copied, setCopied] = useState(false);
  const [temporary, setTemporary] = useState(() => {
    try {
      localStorage.getItem(key);
      return false;
    } catch {
      return true;
    }
  });
  const today = isoDate(now);
  const booking = records[current];
  const detail = page !== "new" && page !== "mine";
  const remember = useCallback(
    (stay: Booking) => {
      setRecords((old) => ({ ...old, [stay.id]: stay }));
      const all = Array.from(new Set([stay.id, ...ids, ...recall()]));
      sessionIds = all;
      setIds(all);
      try {
        localStorage.setItem(key, JSON.stringify(all));
      } catch {
        setTemporary(true);
      }
      setCurrent(stay.id);
      setPage("stay");
      setNow(Date.now());
      setCopied(false);
      setCode("");
    },
    [ids],
  );
  const go = (p: typeof page) => {
    setError("");
    setCopied(false);
    setPage(p);
    modal.current?.querySelector(".sheet")?.scrollTo(0, 0);
  };

  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => {
      clearInterval(t);
      dialog.close();
    };
  }, []);
  const expired = !!(booking?.holdExpiresAt && Date.parse(booking.holdExpiresAt) <= now);
  useEffect(() => {
    if (busy || page === "new" || !ids.length) return;
    let disposed = false;
    const update = async () => {
      try {
        const list = await Promise.all(
          (page === "mine" ? ids : [current]).map(async (id) => {
            try {
              return await api<Booking>("bookings/" + encodeURIComponent(id));
            } catch (e) {
              if (e instanceof DeskError && e.status === 404) return null;
              throw e;
            }
          }),
        );
        if (disposed) return;
        if (page === "mine" && list.some((stay) => stay === null)) {
          const liveIds = list.flatMap((stay) => (stay ? [stay.id] : []));
          sessionIds = liveIds;
          setIds(liveIds);
          try {
            localStorage.setItem(key, JSON.stringify(liveIds));
          } catch {}
        }
        setRecords((old) => {
          const next = { ...old };
          for (const stay of list) if (stay) next[stay.id] = stay;
          return next;
        });
      } catch {
        if (!disposed) setError("Could not refresh your stays. Check your connection.");
      }
    };
    update();
    const t = window.setInterval(update, 3000);
    return () => {
      disposed = true;
      clearInterval(t);
    };
  }, [page, ids, current, busy, expired]);
  async function perform(path: string, method: string, input?: object) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const stay = await api<Booking>(path, method, input);
      remember(stay);
      go("stay");
    } catch (e) {
      setError(reason(e));
      setVersion((v) => v + 1);
    } finally {
      setBusy(false);
    }
  }
  function lookup(e: FormEvent) {
    e.preventDefault();
    if (!isId(code.trim())) {
      setError("Enter the full reservation ID printed on your confirmation.");
      return;
    }
    perform("bookings/" + code.trim().toLowerCase(), "GET");
  }
  const path = "bookings/" + current;
  const left = booking?.holdExpiresAt
    ? Math.max(0, Math.ceil((Date.parse(booking.holdExpiresAt) - now) / 1000))
    : 0;
  const due = booking ? refund(booking, today) : 0;
  const locked = ["cancelled", "expired"].includes(booking?.status);
  const caption =
    booking?.status === "held"
      ? "Your dates are on hold"
      : booking?.status === "waiting"
        ? "You’re on the list"
        : booking?.status === "cancelled"
          ? "Stay cancelled"
          : booking?.status === "expired"
            ? "Your hold expired"
            : "Your stay is booked";
  return (
    <dialog
      ref={modal}
      aria-label="Reservations"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === modal.current) onClose();
      }}
    >
      <div className="sheet">
        <div className="topline">
          <span>
            <Shell /> Suite 62
          </span>
          <button className="round" aria-label="Close reservations" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div className="sheet-title">
          <h2>The Blue Hour</h2>
          <span>
            {money(room.pricePerNight)} <small>/ night</small>
          </span>
        </div>
        {detail ? (
          <button className="crumb" disabled={busy} onClick={() => go(page === "stay" ? "mine" : "stay")}>
            <Icon name="back" size={16} />
            {page === "stay" ? "My stays" : "Reservation"}
          </button>
        ) : (
          <nav>
            <button disabled={busy} aria-pressed={page === "new"} onClick={() => go("new")}>
              New stay
            </button>
            <button disabled={busy} aria-pressed={page === "mine"} onClick={() => go("mine")}>
              My stays{ids.length > 0 ? " (" + ids.length + ")" : ""}
            </button>
          </nav>
        )}
        {page === "edit" && <h3>Change dates</h3>}
        {(page === "new" || page === "edit") && (
          <DateBook
            key={page}
            today={today}
            editing={page === "edit" ? booking : null}
            submit={(body) =>
              perform(page === "edit" ? path : "bookings", page === "edit" ? "PATCH" : "POST", body)
            }
            error={error}
            clearError={() => setError("")}
            working={busy}
            refresh={version}
          />
        )}
        {page === "mine" && (
          <>
            <form className="lookup" onSubmit={lookup}>
              <label className="input">
                Find a stay by ID
                <div>
                  <input
                    placeholder="Reservation ID"
                    autoComplete="off"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                  <button className="primary" disabled={busy}>
                    Find
                  </button>
                </div>
              </label>
            </form>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            {ids.length === 0 ? (
              <p className="empty">
                {temporary
                  ? "This browser can only remember stays while this page is open. Enter your reservation ID to retrieve a stay."
                  : "Your stays on this device will appear here. To retrieve a reservation made elsewhere, enter its ID above."}
              </p>
            ) : (
              <div className="list">
                {ids.map((id) => {
                  const item = records[id];
                  return (
                    item && (
                      <button
                        key={id}
                        onClick={() => {
                          setCurrent(id);
                          go("stay");
                        }}
                      >
                        <span className={"badge " + item.status}>{labels[item.status]}</span>
                        <strong>{item.guestName}</strong>
                        <span>{range(item)}</span>
                        <Icon name="right" size={18} />
                      </button>
                    )
                  );
                })}
              </div>
            )}
          </>
        )}
        {page === "stay" && booking && (
          <>
            <h3>{caption}</h3>
            <section className="ticket">
              <div className={"badge " + booking.status}>{labels[booking.status]}</div>
              <h4>{booking.guestName}</h4>
              <p>{range(booking)}</p>
              <div className="price">
                <span>
                  {daysBetween(booking.checkIn, booking.checkOut)}{" "}
                  {daysBetween(booking.checkIn, booking.checkOut) === 1 ? "night" : "nights"}
                </span>
                <strong>
                  {money(booking.totalPrice)} <small>USD</small>
                </strong>
              </div>
              <div className="code">
                <small>Reservation ID</small>
                <button
                  title="Copy reservation ID"
                  onClick={async (event) => {
                    const button = event.currentTarget;
                    try {
                      await navigator.clipboard.writeText(current);
                      setCopied(true);
                    } catch {
                      const selection = window.getSelection();
                      const range = document.createRange();
                      range.selectNodeContents(button);
                      selection?.removeAllRanges();
                      selection?.addRange(range);
                      setError("Your ID is selected. Use the browser’s Copy command to save it.");
                    }
                  }}
                >
                  {current}
                  <Icon name={copied ? "check" : "copy"} size={15} />
                </button>
              </div>
              {temporary && !locked && (
                <p className="fine">
                  <b>Keep this ID.</b> The hotel has saved your stay. Your browser will forget the ID when you reload.
                </p>
              )}
            </section>
            {booking.status === "held" && (
              <p className="notice">
                <Icon name="clock" size={18} /> Hold expires in {Math.floor(left / 60)}:
                {String(left % 60).padStart(2, "0")}
              </p>
            )}
            {booking.status === "waiting" && (
              <p className="notice">
                Your stay will be confirmed automatically if all requested nights open up and you’re next in
                line.
              </p>
            )}
            {booking.status === "cancelled" && (
              <p className="notice">
                Refund amount &nbsp; <b>{money(booking.refundAmount)}</b>
              </p>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="actions">
              {booking.status === "held" && (
                <button
                  className="primary"
                  disabled={busy || expired}
                  onClick={() => perform(path + "/confirm", "POST")}
                >
                  Confirm booking
                </button>
              )}
              {booking.status === "confirmed" && (
                <button className="primary" disabled={busy} onClick={() => go("edit")}>
                  Change dates
                </button>
              )}
              {locked && (
                <button className="primary" onClick={() => go("new")}>
                  Plan another stay
                </button>
              )}
            </div>
            {!locked && (
              <button className="danger" disabled={busy} onClick={() => go("cancel")}>
                {booking.status === "waiting"
                  ? "Leave waiting list"
                  : booking.status === "held"
                    ? "Release hold"
                    : "Cancel stay"}
              </button>
            )}
            {!temporary && <p className="fine">Save your reservation ID to manage this stay from another device.</p>}
          </>
        )}
        {page === "cancel" && booking && (
          <>
            <h3>
              {booking.status === "waiting"
                ? "Leave the waiting list?"
                : booking.status === "held"
                  ? "Release your hold?"
                  : "Cancel this stay?"}
            </h3>
            <p className="confirm-text">
              {booking.guestName}
              <br />
              {range(booking)}
            </p>
            {booking.status === "confirmed" && (
              <div className="price">
                <span>Refund due</span>
                <strong>
                  {money(due)} <small>USD</small>
                </strong>
              </div>
            )}
            <p className="notice">
              This action is final.{" "}
              {booking.status === "confirmed" && "The refund depends on how many days remain before check-in."}
            </p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="actions">
              <button className="outline" disabled={busy} onClick={() => go("stay")}>
                Go back
              </button>
              <button
                className="primary remove"
                disabled={busy || locked}
                onClick={() => perform(path, "DELETE")}
              >
                Confirm cancellation
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
