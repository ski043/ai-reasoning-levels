"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, api, type Booking, daysBetween, isDate, money, niceDate, today } from "./booking-api";

const MINE_KEY = "room12.bookings";
const NAME_KEY = "room12.name";

// Browser storage is only a convenience here; the bookings live in the database.
function readStore(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}
function writeStore(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {}
}
const readMine = (): string[] => {
  try {
    const value = JSON.parse(readStore(MINE_KEY) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};

type Message = { kind: "good" | "bad"; text: string } | null;

/** Scrolls into view when it appears: the ledger may be taller than the window. */
function Notice({ message }: { message: Message }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest" });
  }, [message]);
  if (!message) return null;
  return (
    <p ref={ref} className={`message ${message.kind}`} role="status">
      {message.text}
    </p>
  );
}

type Props = {
  pricePerNight: number;
  bookings: Booking[];
  refresh: () => Promise<void>;
  onClose: () => void;
  onBooked: () => void;
};

function refundPreview(booking: Booking) {
  const days = daysBetween(today(), booking.checkIn);
  if (days >= 7) return `You would get all of ${money(booking.totalPrice)} back.`;
  if (days >= 2) return `Check-in is ${days} days away, so you would get half back: ${money(Math.floor(booking.totalPrice / 2))}.`;
  return "Check-in is less than 2 days away, so there is no refund.";
}

function Calendar({
  checkIn,
  checkOut,
  onPick,
  version,
}: {
  checkIn: string;
  checkOut: string;
  onPick: (date: string) => void;
  version: Booking[];
}) {
  const [month, setMonth] = useState(() => (checkIn || today()).slice(0, 7));
  const [taken, setTaken] = useState<Set<string> | null>(null);
  const [failed, setFailed] = useState(false);
  const first = `${month}-01`;
  const [year, m] = month.split("-").map(Number);
  const length = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const shift = (delta: number) => setMonth(new Date(Date.UTC(year, m - 1 + delta, 1)).toISOString().slice(0, 7));

  useEffect(() => {
    let live = true;
    api
      .availability(first, addDays(first, length))
      .then((nights) => {
        if (!live) return;
        setTaken(new Set(nights.filter((n) => !n.available).map((n) => n.date)));
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [first, length, version]);

  const now = today();
  return (
    <div className="calendar">
      <div className="calendar-head">
        <button type="button" onClick={() => shift(-1)} disabled={month <= now.slice(0, 7)} aria-label="Previous month">
          ‹
        </button>
        <strong>
          {new Date(`${first}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}
        </strong>
        <button type="button" onClick={() => shift(1)} aria-label="Next month">
          ›
        </button>
      </div>
      <div className="calendar-grid">
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
          <span key={d} className="weekday">
            {d}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`x${i}`} />
        ))}
        {Array.from({ length }, (_, i) => {
          const date = addDays(first, i);
          const past = date < now;
          const booked = taken?.has(date) ?? false;
          const inside = checkIn && checkOut && date >= checkIn && date < checkOut;
          const classes = [
            booked && !past ? "taken" : "",
            inside ? "chosen" : "",
            date === checkIn ? "start" : "",
            date === checkOut ? "end" : "",
          ].join(" ");
          return (
            <button
              type="button"
              key={date}
              className={classes}
              disabled={past}
              onClick={() => onPick(date)}
              aria-label={`${niceDate(date)}${booked ? ", night taken" : ", night free"}`}
              aria-pressed={!!inside}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <p className="legend">
        <span className="key free" /> free <span className="key taken" /> taken <span className="key chosen" /> your nights
      </p>
      {failed && <p className="message bad">Could not load the calendar.</p>}
    </div>
  );
}

function BookTab({ pricePerNight, bookings, refresh, onBooked, remember }: Props & { remember: (id: string) => void }) {
  const [name, setName] = useState(() => readStore(NAME_KEY));
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [available, setAvailable] = useState<boolean | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);

  const nights = isDate(checkIn) && isDate(checkOut) ? daysBetween(checkIn, checkOut) : 0;
  const valid = nights >= 1 && nights <= 30 && checkIn >= today();

  useEffect(() => {
    setAvailable(null);
    if (!valid) return;
    let live = true;
    api
      .availability(checkIn, checkOut)
      .then((list) => live && setAvailable(list.every((n) => n.available)))
      // if the calendar cannot be read, offer to book and let the server decide
      .catch(() => live && setAvailable(true));
    return () => {
      live = false;
    };
  }, [checkIn, checkOut, valid, bookings]);

  // nothing can be pressed until we know which buttons are the right ones
  const ready = valid && !!name.trim() && !busy && available !== null;

  const pick = (date: string) => {
    setMessage(null);
    if (!checkIn || checkOut || date <= checkIn) {
      setCheckIn(date);
      setCheckOut("");
    } else setCheckOut(date);
  };

  const submit = async (kind: "book" | "hold" | "wait") => {
    setBusy(true);
    setMessage(null);
    try {
      const booking = await api.create({
        guestName: name,
        checkIn,
        checkOut,
        hold: kind === "hold",
        waitlist: kind === "wait",
      });
      remember(booking.id);
      writeStore(NAME_KEY, booking.guestName);
      onBooked();
      setMessage({
        kind: "good",
        text:
          booking.status === "held"
            ? "Held for you. Confirm it under “My stays” before the time runs out."
            : booking.status === "waiting"
              ? "You are on the waiting list. A small lantern now waits for you outside the window."
              : `Booked. ${niceDate(booking.checkIn)} is yours. Sleep well.`,
      });
      setCheckIn("");
      setCheckOut("");
    } catch (error) {
      setMessage({ kind: "bad", text: (error as Error).message });
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void submit(available ? "book" : "wait");
      }}
    >
      <label className="field">
        Your name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Ada Lovelace" autoComplete="name" />
      </label>
      <Calendar checkIn={checkIn} checkOut={checkOut} onPick={pick} version={bookings} />
      <div className="dates">
        <label className="field">
          Check-in
          <input type="date" value={checkIn} min={today()} onChange={(e) => setCheckIn(e.target.value)} />
        </label>
        <label className="field">
          Check-out
          <input type="date" value={checkOut} min={checkIn ? addDays(checkIn, 1) : today()} onChange={(e) => setCheckOut(e.target.value)} />
        </label>
      </div>
      <p className="summary" aria-live="polite">
        {!checkIn && "Pick your check-in day."}
        {checkIn && !checkOut && "Now pick your check-out day."}
        {checkIn && checkOut && !valid && (nights > 30 ? "A stay can be at most 30 nights." : "Check-out must be after check-in, and check-in not in the past.")}
        {valid && (
          <>
            {nights} {nights === 1 ? "night" : "nights"} × {money(pricePerNight)} = <strong>{money(nights * pricePerNight)}</strong>
            {available === false && <em> Some of these nights are taken.</em>}
          </>
        )}
      </p>
      <div className="actions">
        {available === false ? (
          <button key="wait" type="submit" className="primary" disabled={!ready}>
            Join the waiting list
          </button>
        ) : (
          <>
            <button key="book" type="submit" className="primary" disabled={!ready}>
              Book it
            </button>
            <button key="hold" type="button" disabled={!ready} onClick={() => void submit("hold")}>
              Hold it for me
            </button>
          </>
        )}
      </div>
      {!name.trim() && valid && <p className="hint">Write your name above first.</p>}
      <Notice message={message} />
    </form>
  );
}

function Countdown({ until, onDone }: { until: string; onDone: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, Math.ceil((Date.parse(until) - now) / 1000));
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (left === 0) onDone();
  }, [left, onDone]);
  return (
    <span className="countdown">
      {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} left
    </span>
  );
}

const LABELS: Record<Booking["status"], string> = {
  confirmed: "Booked",
  held: "On hold",
  waiting: "Waiting list",
  cancelled: "Cancelled",
  expired: "Hold ran out",
};

function Stay({ booking, position, refresh }: { booking: Booking; position: number; refresh: () => Promise<void> }) {
  const [mode, setMode] = useState<null | "move" | "cancel">(null);
  const [checkIn, setCheckIn] = useState(booking.checkIn);
  const [checkOut, setCheckOut] = useState(booking.checkOut);
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);
  const expired = useCallback(() => void refresh(), [refresh]);

  const act = async (work: () => Promise<Booking>, done: (b: Booking) => string) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await work();
      setMessage({ kind: "good", text: done(result) });
      setMode(null);
    } catch (error) {
      setMessage({ kind: "bad", text: (error as Error).message });
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  const nights = daysBetween(booking.checkIn, booking.checkOut);
  const over = booking.status === "cancelled" || booking.status === "expired";
  return (
    <li className={`stay ${over ? "over" : ""}`}>
      <div className="stay-head">
        <strong>{booking.guestName}</strong>
        <span className={`badge ${booking.status}`}>{LABELS[booking.status]}</span>
      </div>
      <p>
        {niceDate(booking.checkIn)} → {niceDate(booking.checkOut)}
        <br />
        {nights} {nights === 1 ? "night" : "nights"} · {money(booking.totalPrice)}
        {booking.status === "held" && booking.holdExpiresAt && (
          <>
            {" · "}
            <Countdown until={booking.holdExpiresAt} onDone={expired} />
          </>
        )}
        {booking.status === "waiting" && position > 0 && ` · number ${position} in line`}
        {booking.status === "cancelled" && ` · refunded ${money(booking.refundAmount)}`}
      </p>
      {mode === null && !over && (
        <div className="actions">
          {booking.status === "held" && (
            <button type="button" className="primary" disabled={busy} onClick={() => void act(() => api.confirm(booking.id), () => "Confirmed. It is yours.")}>
              Confirm
            </button>
          )}
          {booking.status === "confirmed" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setCheckIn(booking.checkIn);
                setCheckOut(booking.checkOut);
                setMode("move");
                setMessage(null);
              }}
            >
              Change dates
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setMode("cancel");
              setMessage(null);
            }}
          >
            {booking.status === "waiting" ? "Leave the list" : booking.status === "held" ? "Let it go" : "Cancel stay"}
          </button>
        </div>
      )}
      {mode === "move" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act(
              () => api.move(booking.id, checkIn, checkOut),
              (b) => `Moved. The new total is ${money(b.totalPrice)}.`,
            );
          }}
        >
          <div className="dates">
            <label className="field">
              New check-in
              <input type="date" value={checkIn} min={today()} onChange={(e) => setCheckIn(e.target.value)} />
            </label>
            <label className="field">
              New check-out
              <input type="date" value={checkOut} min={addDays(isDate(checkIn) ? checkIn : today(), 1)} onChange={(e) => setCheckOut(e.target.value)} />
            </label>
          </div>
          <div className="actions">
            <button type="submit" className="primary" disabled={busy}>
              Move my stay
            </button>
            <button type="button" onClick={() => setMode(null)}>
              Keep it
            </button>
          </div>
        </form>
      )}
      {mode === "cancel" && (
        <div className="confirm-cancel">
          <p>{booking.status === "confirmed" ? refundPreview(booking) : "Nothing has been charged."}</p>
          <div className="actions">
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() =>
                void act(
                  () => api.cancel(booking.id),
                  (b) => (b.refundAmount ? `Cancelled. ${money(b.refundAmount)} is on its way back to you.` : "Cancelled."),
                )
              }
            >
              Yes, cancel
            </button>
            <button type="button" onClick={() => setMode(null)}>
              Keep it
            </button>
          </div>
        </div>
      )}
      <Notice message={message} />
    </li>
  );
}

function StaysTab({ bookings, refresh, mine, remember }: Props & { mine: string[]; remember: (id: string) => void }) {
  const [search, setSearch] = useState("");
  const waiting = useMemo(() => bookings.filter((b) => b.status === "waiting" && b.checkIn >= today()), [bookings]);
  const list = bookings.filter((b) => mine.includes(b.id)).reverse();
  const query = search.trim().toLowerCase();
  const found = query ? bookings.filter((b) => !mine.includes(b.id) && b.guestName.toLowerCase().includes(query)).reverse() : [];
  return (
    <div>
      {list.length === 0 && <p className="hint">Stays you book from this browser appear here.</p>}
      <ul className="stays">
        {list.map((b) => (
          <Stay key={b.id} booking={b} refresh={refresh} position={waiting.findIndex((w) => w.id === b.id) + 1} />
        ))}
      </ul>
      <label className="field">
        Find a booking by guest name
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name on the booking" />
      </label>
      {query && found.length === 0 && <p className="hint">No other bookings under that name.</p>}
      <ul className="stays found">
        {found.slice(0, 8).map((b) => (
          <li key={b.id} className="stay">
            <div className="stay-head">
              <strong>{b.guestName}</strong>
              <span className={`badge ${b.status}`}>{LABELS[b.status]}</span>
            </div>
            <p>
              {niceDate(b.checkIn)} → {niceDate(b.checkOut)}
            </p>
            <div className="actions">
              <button type="button" onClick={() => remember(b.id)}>
                This is mine
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Ledger(props: Props) {
  const [tab, setTab] = useState<"book" | "stays">("book");
  const [mine, setMine] = useState<string[]>(readMine);
  const remember = useCallback((id: string) => {
    setMine((current) => {
      const next = current.includes(id) ? current : [...current, id];
      writeStore(MINE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const { refresh } = props;

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const active = props.bookings.filter((b) => mine.includes(b.id) && ["held", "confirmed", "waiting"].includes(b.status)).length;

  return (
    <aside className="ledger" aria-label="Guest ledger">
      <header>
        <div>
          <h2>Guest Ledger</h2>
          <p>Room 12 · {money(props.pricePerNight)} a night</p>
        </div>
        <button type="button" className="close" onClick={props.onClose} aria-label="Close the ledger">
          ×
        </button>
      </header>
      <nav>
        <button type="button" className={tab === "book" ? "on" : ""} onClick={() => setTab("book")}>
          Book a stay
        </button>
        <button type="button" className={tab === "stays" ? "on" : ""} onClick={() => setTab("stays")}>
          My stays{active ? ` (${active})` : ""}
        </button>
      </nav>
      <div className="ledger-body">
        {tab === "book" ? <BookTab {...props} remember={remember} /> : <StaysTab {...props} mine={mine} remember={remember} />}
      </div>
    </aside>
  );
}
