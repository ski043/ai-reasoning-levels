"use client";
import { useEffect, useRef, useState } from "react";
import { Booking, day, duration, isoDay, Night, refund, room } from "./stays";

type Tab = "plan" | "list" | "edit";
const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
});
const money = (v: number) => currency.format(v / 100);
const display = (
  d: string,
  opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" },
) => new Date(d).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
const add = (d: string, n: number) => isoDay(Date.parse(d) + day * n);
const monthOf = (d: string) => d.slice(0, 7) + "-01";
function monthAfter(d: string, n: number) {
  const date = new Date(d);
  date.setUTCMonth(date.getUTCMonth() + n, 1);
  return isoDay(date.getTime());
}

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function api<T>(path: string, method = "GET", data?: unknown): Promise<T> {
  const res = await fetch("/api/" + path, {
    method,
    cache: "no-store",
    ...(data ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) } : {}),
  });
  const result = await res.json().catch(() => null);
  if (!res.ok || !result)
    throw new ApiError(result?.error ?? "Could not reach reception. Please try again.", res.status);
  return result;
}
// Keep the references accessible for this visit even in a storage-restricted iframe.
let sessionIDs: string[] = [];
function readIDs(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem("north-star.stays") || "[]");
    if (Array.isArray(ids))
      return [...new Set([...ids.filter((id) => typeof id === "string"), ...sessionIDs])];
  } catch {
    /* Storage unavailable */
  }
  return sessionIDs;
}
function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : "Please try again.";
}
function countdown(b: Booking, now: number) {
  const left = Math.max(0, Math.ceil((Date.parse(b.holdExpiresAt!) - now) / 1000));
  return Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
}

export default function Reservations({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null),
    scroller = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(Date.now);
  const today = isoDay(now);
  const [tab, setTab] = useState<Tab>("plan");
  const [month, setMonth] = useState(monthOf(today));
  const [checkIn, setCheckIn] = useState(""),
    [checkOut, setCheckOut] = useState("");
  const [name, setName] = useState(""),
    [ref, setRef] = useState("");
  const [active, setActive] = useState<Booking | null>(null);
  const [cancelId, setCancelId] = useState("");
  const [ids, setIds] = useState(readIDs);
  const [stays, setStays] = useState<Booking[]>([]);
  const [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [nights, setNights] = useState<Night[]>([]);
  const [refresh, setRefresh] = useState(0);
  const count = duration(checkIn, checkOut);
  const validRange = count >= 1 && count <= 30 && checkIn >= today;
  const taken = (n: Night) =>
    !n.available && !(tab === "edit" && active && n.date >= active.checkIn && n.date < active.checkOut);
  const occupied = nights.some((n) => n.date >= checkIn && n.date < checkOut && taken(n));
  const total = money(count * room.pricePerNight);
  const from = checkIn && checkIn < month && duration(checkIn, month) < 62 ? checkIn : month;
  const to = month === "9999-12-01" ? "9999-12-31" : monthAfter(month, 1);
  const end = checkOut > to && duration(to, checkOut) < 62 ? checkOut : to;
  const hasRange =
    validRange &&
    nights.some((n) => n.date === checkIn) &&
    nights.some((n) => n.date === add(checkOut, -1));
  const monthDays = duration(month, to) + (month === "9999-12-01" ? 1 : 0);
  const firstDay = new Date(month).getUTCDay();
  const expired = stays
    .filter((b) => b.status === "held" && Date.parse(b.holdExpiresAt!) <= now)
    .map((b) => b.id)
    .join();
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(timer);
      el.close();
    };
  }, []);
  useEffect(() => {
    if (busy) return;
    let alive = true;
    const run = async () => {
      try {
        if (tab === "list") {
          const found = await Promise.all(
            ids.map((id) =>
              api<Booking>("bookings/" + encodeURIComponent(id)).catch((e) => {
                if (e instanceof ApiError && e.status === 404) return null;
                throw e;
              }),
            ),
          );
          if (alive) {
            setStays(found.filter((b): b is Booking => !!b));
            if (found[0]?.status === "expired") setNotice("Your hold has expired.");
            if (found[0]?.status === "confirmed")
              setNotice((old) =>
                old === "You’re on the waiting list." ? "Your stay is confirmed." : old,
              );
          }
        } else {
          const range = await api<{ nights: Night[] }>(`availability?from=${from}&to=${end}`);
          if (alive) setNights(range.nights);
        }
      } catch (e) {
        if (alive) setError(errorMessage(e));
      } finally {
        if (alive) setLoading(false);
      }
    };
    setLoading(true);
    run();
    const interval = setInterval(run, 5000);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, [tab, ids, from, end, busy, refresh, expired]);

  function switchTab(t: Tab) {
    setRefresh((n) => n + 1);
    setTab(t);
    setActive(null);
    setCancelId("");
    setError("");
    setNotice("");
    setCheckIn("");
    setCheckOut("");
    setMonth(monthOf(today));
    setNights([]);
    scroller.current?.scrollTo(0, 0);
  }

  function edit(b: Booking) {
    switchTab("edit");
    setActive(b);
    if (b.checkIn >= today) {
      setMonth(monthOf(b.checkIn));
      setCheckIn(b.checkIn);
      setCheckOut(b.checkOut);
    }
  }
  async function mutate(
    action: "hold" | "book" | "wait" | "move" | "confirm" | "cancel" | "lookup",
    id?: string,
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      let b: Booking;
      const path = "bookings/" + encodeURIComponent(id ?? "");
      switch (action) {
        case "move":
          b = await api(path, "PATCH", { checkIn, checkOut });
          break;
        case "confirm":
          b = await api(path + "/confirm", "POST");
          break;
        case "cancel":
          b = await api(path, "DELETE");
          break;
        case "lookup":
          b = await api(path);
          break;
        default:
          b = await api("bookings", "POST", {
            checkIn,
            checkOut,
            guestName: name,
            hold: action === "hold",
            waitlist: action === "wait",
          });
      }
      if (!b.id) throw new Error("Enter a booking reference.");
      const next = [...new Set([b.id, ...ids, ...readIDs()])];
      sessionIDs = next;
      try {
        localStorage.setItem("north-star.stays", JSON.stringify(next));
      } catch {
        /* Storage can be disabled in an iframe. */
      }
      setStays((previous) => [b, ...previous.filter((other) => other.id !== b.id)]);
      setIds(next);
      setNow(Date.now());
      switchTab("list");
      setRef("");
      setNotice(
        action === "lookup"
          ? "Stay found."
          : action === "move"
            ? "Your dates have been updated."
            : b.status === "waiting"
              ? "You’re on the waiting list."
              : b.status === "confirmed"
                ? "Your stay is confirmed."
                : b.status === "cancelled"
                  ? "Your stay was cancelled."
                  : "Your dates are on hold.",
      );
    } catch (e) {
      setError(errorMessage(e));
      setRefresh((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }

  function select(d: string) {
    setError("");
    if (!checkIn || checkOut || d <= checkIn) {
      setCheckIn(d);
      setCheckOut("");
    } else if (duration(checkIn, d) > 30) {
      setError("Choose a check-out within 30 nights of arrival.");
    } else setCheckOut(d);
  }
  const monthTitle = display(month, { month: "long", year: "numeric" });
  return (
    <dialog
      ref={dialog}
      className="reservations"
      aria-labelledby="reservation-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === dialog.current && e.clientX < dialog.current!.getBoundingClientRect().left)
          close();
      }}
    >
      <div className="drawer-head">
        <div className="eyebrow">Room 37</div>
        <button aria-label="Close reservations" className="close circle" onClick={close}>
          <svg viewBox="0 0 24 24">
            <path d="m6 6 12 12M6 18 18 6" />
          </svg>
        </button>
        <h2 id="reservation-title">{room.name}</h2>
        <div className="tabs">
          <button disabled={busy} aria-pressed={tab !== "list"} onClick={() => switchTab("plan")}>
            {tab === "edit" ? "Change dates" : "Book a stay"}
          </button>
          <button disabled={busy} aria-pressed={tab === "list"} onClick={() => switchTab("list")}>
            My stays
          </button>
        </div>
      </div>
      <div className="scroll" ref={scroller}>
        {tab !== "list" ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (hasRange && !busy && !loading && !(active && occupied))
                mutate(active ? "move" : occupied ? "wait" : "book", active?.id);
            }}
          >
            <div className="rate">
              <strong>
                {money(room.pricePerNight)} <small>/ night</small>
              </strong>{" "}
              <span>{active ? active.guestName : "USD · up to 30 nights"}</span>
            </div>
            <div className="date-fields">
              <label>
                Check-in
                <input
                  type="date"
                  value={checkIn}
                  required
                  min={today}
                  max="9999-12-30"
                  onChange={(e) => {
                    const d = e.target.value;
                    if (d.length > 10) return;
                    setCheckIn(d);
                    setCheckOut("");
                    if (d.length === 10 && d >= today) setMonth(monthOf(d));
                    setError("");
                  }}
                />
              </label>
              <label>
                Check-out
                <input
                  type="date"
                  value={checkOut}
                  required
                  min={checkIn ? add(checkIn, 1) : add(today, 1)}
                  max={checkIn && checkIn < "9999-12-01" ? add(checkIn, 30) : "9999-12-31"}
                  onChange={(e) => {
                    const d = e.target.value;
                    if (d.length > 10) return;
                    setCheckOut(d);
                    if (d.length === 10 && d >= today) setMonth(monthOf(d));
                    setError("");
                  }}
                />
              </label>
            </div>
            <section className="calendar" aria-label="Nightly availability">
              <div className="month">
                <button
                  type="button"
                  aria-label="Previous month"
                  disabled={month <= monthOf(today)}
                  onClick={() => setMonth(monthAfter(month, -1))}
                >
                  <svg viewBox="0 0 24 24">
                    <path d="m14 6-6 6 6 6" />
                  </svg>
                </button>
                {monthTitle}
                <button
                  type="button"
                  aria-label="Next month"
                  disabled={month === "9999-12-01"}
                  onClick={() => setMonth(monthAfter(month, 1))}
                >
                  <svg viewBox="0 0 24 24">
                    <path d="m10 6 6 6-6 6" />
                  </svg>
                </button>
              </div>
              <div className="days">
                {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((w) => (
                  <small key={w}>{w}</small>
                ))}
                {Array.from({ length: firstDay }, (_, i) => (
                  <span key={i} />
                ))}
                {Array.from({ length: monthDays }, (_, i) => {
                  const d = add(month, i),
                    n = nights.find((n) => n.date === d),
                    booked = n && taken(n);
                  const selected = d === checkIn || d === checkOut;
                  return (
                    <button
                      type="button"
                      key={d}
                      disabled={d < today || (!n && d !== "9999-12-31")}
                      aria-label={display(d) + (booked ? ", occupied" : ", available")}
                      aria-pressed={selected}
                      className={[
                        d > checkIn && d < checkOut && checkIn ? "range" : "",
                        booked ? "occupied" : "",
                        d === today ? "today" : "",
                      ].join(" ")}
                      onClick={() => select(d)}
                    >
                      {i + 1}
                    </button>
                  );
                })}
              </div>
              <div className="legend">
                <span>
                  <b />
                  Available
                </span>
                <span>
                  <b />
                  Occupied
                </span>
                <span>
                  <b />
                  Selected
                </span>
              </div>
            </section>
            {!active && (
              <label>
                Guest name
                <input
                  placeholder="Full name"
                  autoComplete="name"
                  value={name}
                  required
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            {validRange ? (
              <div className="total">
                <span>
                  {count} night{count === 1 ? "" : "s"} × {money(room.pricePerNight)}
                </span>
                <strong>{total}</strong>
              </div>
            ) : (
              <p className="tip">
                {checkIn && checkOut
                  ? "Choose a stay of 1 to 30 nights."
                  : checkIn
                    ? "Select your check-out date."
                    : "Select a check-in and check-out date."}
              </p>
            )}
            {hasRange && occupied && (
              <p className="warning">
                {active
                  ? "Your new dates overlap another stay. Please choose different nights."
                  : "These dates are occupied. If the whole stay opens up, your booking will be confirmed automatically."}
              </p>
            )}
            {error && (
              <p className="warning" role="alert">
                {error}
              </p>
            )}
            <div className="row">
              {active ? (
                <button type="button" className="secondary" onClick={() => switchTab("list")}>
                  Back
                </button>
              ) : (
                !occupied && (
                  <button
                    type="button"
                    className="secondary"
                    disabled={!hasRange || busy || loading}
                    onClick={(e) => {
                      if (e.currentTarget.form!.reportValidity()) mutate("hold");
                    }}
                  >
                    Hold dates
                  </button>
                )
              )}
              <button
                className="primary"
                type="submit"
                disabled={!hasRange || busy || loading || !!(active && occupied)}
              >
                {active ? "Save changes" : occupied ? "Join waiting list" : "Book now"}
              </button>
            </div>
            <p className="fine">
              Free cancellation 7 or more days before arrival. Receive a 50% refund 2–6 days before
              arrival. No refund after that. Dates use UTC.
            </p>
          </form>
        ) : (
          <>
            {notice && (
              <p className="success" role="status">
                {notice}
              </p>
            )}
            {error && (
              <p className="warning" role="alert">
                {error}
              </p>
            )}
            {stays.length === 0 && (
              <p className="empty">
                {loading ? "Checking for stays…" : "No stays saved on this device yet."}
              </p>
            )}
            {stays.map((b) => {
              const held = b.status === "held",
                confirmed = b.status === "confirmed",
                waiting = b.status === "waiting";
              return (
                <article key={b.id}>
                  <div className="rate">
                    <span className={"status " + b.status}>{b.status}</span>
                    <strong>{money(b.totalPrice)}</strong>
                  </div>
                  <h3>{b.guestName}</h3>
                  <p>
                    {display(b.checkIn)} – {display(b.checkOut)}
                  </p>
                  <p className="reference">
                    Booking reference
                    <br />
                    <span>{b.id}</span>
                  </p>
                  {held && (
                    <p className="timer">
                      Time to confirm <b>{countdown(b, now)}</b>
                    </p>
                  )}
                  {waiting && (
                    <p className="tip">
                      You’ll be booked automatically when all these nights are available.
                    </p>
                  )}
                  {b.status === "cancelled" && (
                    <p className="tip">Refund issued · {money(b.refundAmount)}</p>
                  )}
                  {cancelId === b.id ? (
                    <>
                      <p className="warning">
                        {confirmed
                          ? "Cancel this stay for a " + money(refund(b, today)) + " refund?"
                          : waiting
                            ? "Leave the waiting list?"
                            : "Release your hold?"}
                      </p>
                      <div className="row">
                        <button className="secondary" disabled={busy} onClick={() => setCancelId("")}>
                          Keep
                        </button>
                        <button
                          className="primary danger"
                          disabled={busy}
                          onClick={() => mutate("cancel", b.id)}
                        >
                          Yes, cancel
                        </button>
                      </div>
                    </>
                  ) : (
                    (confirmed || held || waiting) && (
                      <div className="row">
                        <button className="secondary" disabled={busy} onClick={() => setCancelId(b.id)}>
                          {waiting ? "Leave waiting list" : held ? "Release hold" : "Cancel stay"}
                        </button>
                        {confirmed && (
                          <button className="primary" disabled={busy} onClick={() => edit(b)}>
                            Change dates
                          </button>
                        )}
                        {held && (
                          <button
                            className="primary"
                            disabled={busy}
                            onClick={() => mutate("confirm", b.id)}
                          >
                            Confirm stay
                          </button>
                        )}
                      </div>
                    )
                  )}
                </article>
              );
            })}
            <form
              className="lookup"
              onSubmit={(e) => {
                e.preventDefault();
                if (ref.trim()) mutate("lookup", ref.trim());
              }}
            >
              <label>
                Find a stay
                <div className="row">
                  <input
                    type="text"
                    placeholder="Booking reference"
                    value={ref}
                    onChange={(e) => setRef(e.target.value)}
                    required
                  />
                  <button className="secondary" disabled={busy}>
                    Find
                  </button>
                </div>
              </label>
            </form>
            <p className="fine">Keep your booking reference to manage your stay on another device.</p>
          </>
        )}
      </div>
    </dialog>
  );
}
