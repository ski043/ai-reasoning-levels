"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  addDays,
  api,
  ApiFailure,
  money,
  niceDate,
  nightsBetween,
  refundPreview,
  today,
  type Booking,
  type Night,
  type RoomInfo,
  type Status,
} from "./api";
import type { Stays } from "./useStays";

const MAX_NIGHTS = 30;

const BADGE: Record<Status, string> = {
  confirmed: "Confirmed",
  held: "On hold",
  waiting: "Waiting list",
  cancelled: "Cancelled",
  expired: "Hold ran out",
};

const monthStart = (date: string) => `${date.slice(0, 7)}-01`;
const shiftMonth = (first: string, by: number) => {
  const d = new Date(`${first}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 10);
};

interface Props {
  stays: Stays;
  onChanged: () => void;
  onBooked: () => void;
}

export default function BookingPanel({ stays, onChanged, onBooked }: Props) {
  const [tab, setTab] = useState<"book" | "stays">("book");
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [month, setMonth] = useState(() => monthStart(today()));
  const [taken, setTaken] = useState<Set<string>>(new Set());
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [hovered, setHovered] = useState("");
  const [rangeFree, setRangeFree] = useState<boolean | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<Booking | null>(null);
  const [version, setVersion] = useState(0);
  const now = today();

  useEffect(() => {
    api<RoomInfo>("/api/room").then(setRoom, (e: ApiFailure) => setError(e.message));
  }, []);

  // the calendar stays current while other guests book
  useEffect(() => {
    const timer = window.setInterval(() => setVersion((v) => v + 1), 8000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let live = true;
    api<{ nights: Night[] }>(`/api/availability?from=${month}&to=${shiftMonth(month, 1)}`).then(
      (data) => live && setTaken(new Set(data.nights.filter((n) => !n.available).map((n) => n.date))),
      (e: ApiFailure) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [month, version]);

  useEffect(() => {
    if (!checkIn || !checkOut) {
      setRangeFree(null);
      return;
    }
    let live = true;
    api<{ nights: Night[] }>(`/api/availability?from=${checkIn}&to=${checkOut}`).then(
      (data) => live && setRangeFree(data.nights.every((n) => n.available)),
      () => live && setRangeFree(null),
    );
    return () => {
      live = false;
    };
  }, [checkIn, checkOut, version]);

  const choose = (date: string) => {
    setError("");
    setDone(null);
    if (!checkIn || checkOut || date <= checkIn) {
      setCheckIn(date);
      setCheckOut("");
    } else if (nightsBetween(checkIn, date) > MAX_NIGHTS) {
      setError(`A stay can be at most ${MAX_NIGHTS} nights.`);
    } else setCheckOut(date);
  };

  const pick = (from: string, to: string) => {
    setError("");
    setDone(null);
    setMonth(monthStart(from));
    setCheckIn(from);
    setCheckOut(to);
  };

  const submit = async (kind: "book" | "hold" | "wait") => {
    setError("");
    if (!name.trim()) {
      setError("Please write your name in the ledger first.");
      return;
    }
    setBusy(true);
    try {
      const booking = await api<Booking>("/api/bookings", "POST", {
        guestName: name,
        checkIn,
        checkOut,
        hold: kind === "hold",
        waitlist: kind === "wait",
      });
      stays.keep(booking);
      setDone(booking);
      setCheckIn("");
      setCheckOut("");
      if (booking.status === "confirmed") onBooked();
    } catch (e) {
      setError((e as ApiFailure).message);
    } finally {
      setBusy(false);
      setVersion((v) => v + 1);
      onChanged();
    }
  };

  const first = new Date(`${month}T00:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const length = nightsBetween(month, shiftMonth(month, 1));
  const end = checkOut || (checkIn && hovered > checkIn ? hovered : "");
  const nights = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0;
  const newYearsEve = `${now.slice(0, 4)}-12-31`;

  return (
    <div className="booking">
      <header className="panel-head">
        <p className="eyebrow">Front desk</p>
        <h2>{room?.name ?? "Room 74"}</h2>
        <p className="muted">{room?.description}</p>
        {room && (
          <p className="price">
            {money(room.pricePerNight)} <span>a night · one party at a time</span>
          </p>
        )}
      </header>

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "book"} onClick={() => setTab("book")}>
          Book a stay
        </button>
        <button role="tab" aria-selected={tab === "stays"} onClick={() => setTab("stays")}>
          Your stays{stays.stays.length ? ` (${stays.stays.length})` : ""}
        </button>
      </div>

      {tab === "book" ? (
        <div className="book-grid">
          <div>
            <div className="month-bar">
              <button
                className="ghost"
                aria-label="Previous month"
                disabled={month <= monthStart(now)}
                onClick={() => setMonth(shiftMonth(month, -1))}
              >
                ‹
              </button>
              <strong>{first.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</strong>
              <button className="ghost" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}>
                ›
              </button>
            </div>
            <div className="calendar" onMouseLeave={() => setHovered("")}>
              {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
                <span key={d} className="weekday">
                  {d}
                </span>
              ))}
              {Array.from({ length: lead }, (_, i) => (
                <span key={`lead${i}`} />
              ))}
              {Array.from({ length }, (_, i) => {
                const date = addDays(month, i);
                const past = date < now;
                const classes = [
                  "day",
                  taken.has(date) && !past ? "taken" : "",
                  date === checkIn ? "start" : "",
                  date === checkOut ? "end" : "",
                  checkIn && end && date > checkIn && date < end ? "between" : "",
                ].join(" ");
                return (
                  <button
                    key={date}
                    className={classes}
                    disabled={past}
                    aria-label={`${niceDate(date)}${taken.has(date) ? ", night taken" : ""}`}
                    aria-pressed={date === checkIn || date === checkOut}
                    onClick={() => choose(date)}
                    onMouseEnter={() => setHovered(date)}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
            <p className="legend">
              <span className="key" /> free
              <span className="key taken" /> night taken (you can still wait for it)
            </p>
            <div className="chips">
              <button className="chip" onClick={() => pick(now, addDays(now, 1))}>
                Tonight
              </button>
              <button className="chip" onClick={() => pick(newYearsEve, addDays(newYearsEve, 1))}>
                New Year’s Eve
              </button>
            </div>
          </div>

          <form className="book-form" onSubmit={(e: FormEvent) => e.preventDefault()}>
            {done && <Receipt booking={done} onSee={() => setTab("stays")} />}
            <dl className="dates">
              <div>
                <dt>Check in</dt>
                <dd>{checkIn ? niceDate(checkIn) : "Pick a day"}</dd>
              </div>
              <div>
                <dt>Check out</dt>
                <dd>{checkOut ? niceDate(checkOut) : checkIn ? "Pick a later day" : "—"}</dd>
              </div>
            </dl>
            {nights > 0 && room && (
              <p className="total">
                <span>
                  {nights} night{nights > 1 ? "s" : ""}
                </span>
                <strong>{money(nights * room.pricePerNight)}</strong>
              </p>
            )}
            <label>
              Name of the guest
              <input
                value={name}
                maxLength={100}
                autoComplete="name"
                placeholder="Ottilie Marlow"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            {nights === 0 && <p className="muted">Choose your arrival and departure in the calendar.</p>}
            {nights > 0 && rangeFree === true && (
              <div className="actions">
                <button type="button" className="primary" disabled={busy} onClick={() => submit("book")}>
                  Book now
                </button>
                <button type="button" disabled={busy} onClick={() => submit("hold")}>
                  Hold it for me
                </button>
                <p className="muted small">A hold keeps the room for a few minutes while you decide.</p>
              </div>
            )}
            {nights > 0 && rangeFree === false && (
              <div className="actions">
                <p className="notice">Someone else has at least one of these nights.</p>
                <button type="button" className="primary" disabled={busy} onClick={() => submit("wait")}>
                  Join the waiting list
                </button>
                <p className="muted small">If the nights come free, the room is yours automatically, in order of asking.</p>
              </div>
            )}
            <p className="muted small">
              Cancelling: full refund 7 or more days before arrival, half from 2 to 6 days, none after that.
            </p>
          </form>
        </div>
      ) : (
        <StayList stays={stays} onChanged={onChanged} />
      )}
    </div>
  );
}

function Receipt({ booking, onSee }: { booking: Booking; onSee: () => void }) {
  const title = {
    confirmed: "The room is yours.",
    held: "Held for you.",
    waiting: "You are on the waiting list.",
    cancelled: "Cancelled.",
    expired: "The hold ran out.",
  }[booking.status];
  return (
    <div className="receipt" role="status">
      <strong>{title}</strong>
      <span>
        {niceDate(booking.checkIn)} to {niceDate(booking.checkOut)} · {money(booking.totalPrice)}
      </span>
      <button type="button" className="link" onClick={onSee}>
        {booking.status === "held" ? "Confirm it under Your stays" : "See your stays"}
      </button>
    </div>
  );
}

function StayList({ stays, onChanged }: { stays: Stays; onChanged: () => void }) {
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");

  const find = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    const id = reference.trim();
    if (!id) return;
    try {
      stays.keep(await api<Booking>(`/api/bookings/${encodeURIComponent(id)}`));
      setReference("");
    } catch (failure) {
      setError((failure as ApiFailure).message);
    }
  };

  return (
    <div className="stays">
      {stays.stays.length === 0 && <p className="muted">No stays yet. Bookings made in this browser appear here.</p>}
      {stays.stays.map((stay) => (
        <Stay key={stay.id} stay={stay} stays={stays} onChanged={onChanged} />
      ))}
      <form className="find" onSubmit={find}>
        <label>
          Booked elsewhere? Enter the booking reference
          <span>
            <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Booking reference" />
            <button type="submit">Find</button>
          </span>
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}

function Countdown({ until, onOver }: { until: string; onOver: () => void }) {
  const [left, setLeft] = useState(() => Date.parse(until) - Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setLeft(Date.parse(until) - Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [until]);
  const over = left <= 0;
  useEffect(() => {
    if (over) onOver();
  }, [over, onOver]);
  const seconds = Math.max(0, Math.ceil(left / 1000));
  return (
    <span className="countdown">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")} left to confirm
    </span>
  );
}

function Stay({ stay, stays, onChanged }: { stay: Booking; stays: Stays; onChanged: () => void }) {
  const [mode, setMode] = useState<"idle" | "move" | "cancel">("idle");
  const [from, setFrom] = useState(stay.checkIn);
  const [to, setTo] = useState(stay.checkOut);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const active = stay.status === "confirmed" || stay.status === "held" || stay.status === "waiting";

  const run = useCallback(
    async (path: string, method: string, body?: unknown) => {
      setError("");
      setBusy(true);
      try {
        stays.keep(await api<Booking>(`/api/bookings/${encodeURIComponent(stay.id)}${path}`, method, body));
        setMode("idle");
        // nights may have come free for one of our own waiting stays
        void stays.refresh();
      } catch (failure) {
        setError((failure as ApiFailure).message);
        void stays.refresh();
      } finally {
        setBusy(false);
        onChanged();
      }
    },
    [stay.id, stays, onChanged],
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(stay.id);
      setCopied(true);
    } catch {
      // the reference is on screen and can be selected by hand
    }
  };

  const refund = refundPreview(stay.totalPrice, stay.checkIn);

  return (
    <article className={`stay ${stay.status}`}>
      <div className="stay-head">
        <span className={`badge ${stay.status}`}>{BADGE[stay.status]}</span>
        <strong>
          {niceDate(stay.checkIn)} → {niceDate(stay.checkOut)}
        </strong>
        <span>{money(stay.totalPrice)}</span>
      </div>
      <p className="muted small">
        {stay.guestName} · reference <code>{stay.id}</code>{" "}
        <button className="link" onClick={copy}>
          {copied ? "copied" : "copy"}
        </button>
      </p>
      {stay.status === "held" && stay.holdExpiresAt && <Countdown until={stay.holdExpiresAt} onOver={stays.refresh} />}
      {stay.status === "cancelled" && <p className="muted small">Refunded: {money(stay.refundAmount)}</p>}

      {mode === "idle" && (
        <div className="row">
          {stay.status === "held" && (
            <button className="primary" disabled={busy} onClick={() => run("/confirm", "POST")}>
              Confirm booking
            </button>
          )}
          {stay.status === "confirmed" && (
            <button
              onClick={() => {
                setFrom(stay.checkIn);
                setTo(stay.checkOut);
                setError("");
                setMode("move");
              }}
            >
              Change dates
            </button>
          )}
          {active && (
            <button className="ghost" onClick={() => setMode("cancel")}>
              {stay.status === "waiting" ? "Leave the list" : stay.status === "held" ? "Release hold" : "Cancel stay"}
            </button>
          )}
          {!active && (
            <button className="ghost" onClick={() => stays.forget(stay.id)}>
              Remove from this list
            </button>
          )}
        </div>
      )}

      {mode === "move" && (
        <form
          className="move"
          onSubmit={(e) => {
            e.preventDefault();
            void run("", "PATCH", { checkIn: from, checkOut: to });
          }}
        >
          <label>
            New check in
            <input type="date" value={from} min={today()} onChange={(e) => setFrom(e.target.value)} required />
          </label>
          <label>
            New check out
            <input type="date" value={to} min={from ? addDays(from, 1) : today()} onChange={(e) => setTo(e.target.value)} required />
          </label>
          <div className="row">
            <button type="submit" className="primary" disabled={busy}>
              Save new dates
            </button>
            <button type="button" className="ghost" onClick={() => setMode("idle")}>
              Keep as it is
            </button>
          </div>
        </form>
      )}

      {mode === "cancel" && (
        <div className="confirm">
          <p>
            {stay.status === "confirmed"
              ? `Cancel this stay? You would be refunded ${money(refund)}${refund === stay.totalPrice ? " (everything)" : refund ? " (half)" : " (nothing, it is too close to arrival)"}.`
              : stay.status === "held"
                ? "Release the room? Nothing has been charged."
                : "Give up your place on the waiting list?"}
          </p>
          <div className="row">
            <button className="primary" disabled={busy} onClick={() => run("", "DELETE")}>
              Yes, cancel it
            </button>
            <button className="ghost" onClick={() => setMode("idle")}>
              No, keep it
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}
