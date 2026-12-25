"use client";

// The guest ledger: see which nights are free, hold or book them, join the
// waiting list, and change or cancel your own stays.

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Booking } from "@/engine/engine";
import {
  addDays, api, ApiFailure, fromDay, money, niceDate, refundFor, todayUtc, toDay, type Night, type RoomInfo,
} from "@/lib/client/api";

const STORE = "room52.stays";

export function loadStays(): string[] {
  try {
    const list = JSON.parse(window.localStorage.getItem(STORE) ?? "[]");
    return Array.isArray(list) ? list.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function saveStays(ids: string[]): void {
  try {
    window.localStorage.setItem(STORE, JSON.stringify(ids.slice(-40)));
  } catch {
    // storage can be blocked inside an iframe; the list then lasts for this visit
  }
}

interface Props {
  room: RoomInfo | null;
  bookings: Booking[];
  stays: string[];
  focus: string | null;
  refresh: () => Promise<void>;
  remember: (id: string) => void;
  forget: (id: string) => void;
  /** Turn the camera to whatever stands for this booking in the room. */
  show: (booking: Booking) => void;
  close: () => void;
}

type Tab = "book" | "stays";
type Message = { kind: "good" | "bad"; text: string } | null;

const monthStart = (date: string) => `${date.slice(0, 7)}-01`;
const addMonths = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n, 1);
  return d.toISOString().slice(0, 10);
};

export function Ledger({ room, bookings, stays, focus, refresh, remember, forget, show, close }: Props) {
  const today = todayUtc();
  const mine = useMemo(
    () => stays.map((id) => bookings.find((b) => b.id === id)).filter((b): b is Booking => !!b).reverse(),
    [stays, bookings],
  );
  const [tab, setTab] = useState<Tab>(focus && stays.includes(focus) ? "stays" : "book");
  const [message, setMessage] = useState<Message>(null);
  const price = room?.pricePerNight ?? 0;

  useEffect(() => {
    if (focus) setTab(stays.includes(focus) ? "stays" : "book");
  }, [focus, stays]);

  return (
    <aside className="ledger" aria-label="Guest ledger">
      <header className="ledger-head">
        <div>
          <h2>Guest Ledger</h2>
          <p>{room ? `${room.name} · ${money(room.pricePerNight)} a night` : "Room 52"}</p>
        </div>
        <button type="button" className="close" onClick={close} aria-label="Close the ledger">×</button>
      </header>
      <nav className="tabs">
        <button type="button" className={tab === "book" ? "on" : ""} onClick={() => setTab("book")}>Reserve</button>
        <button type="button" className={tab === "stays" ? "on" : ""} onClick={() => setTab("stays")}>
          Your stays{mine.length ? ` (${mine.length})` : ""}
        </button>
      </nav>
      <div className="ledger-body">
        {message && (
          <p className={`message ${message.kind}`} role="status">
            {message.text}
          </p>
        )}
        {tab === "book" ? (
          <Reserve
            price={price}
            today={today}
            bookings={bookings}
            say={setMessage}
            refresh={refresh}
            booked={(b) => {
              remember(b.id);
              setTab("stays");
              show(b);
            }}
          />
        ) : (
          <Stays today={today} bookings={bookings} mine={mine} price={price} focus={focus} say={setMessage} refresh={refresh} remember={remember} forget={forget} show={show} />
        )}
      </div>
    </aside>
  );
}

// ────────────────────────────────── reserve ──────────────────────────────────

function Reserve({
  price, today, bookings, say, refresh, booked,
}: {
  price: number;
  today: string;
  bookings: Booking[];
  say: (m: Message) => void;
  refresh: () => Promise<void>;
  booked: (b: Booking) => void;
}) {
  const [month, setMonth] = useState(monthStart(today));
  const [nights, setNights] = useState<Night[]>([]);
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const stay = checkIn && checkOut ? toDay(checkOut) - toDay(checkIn) : 0;
  const valid = stay >= 1 && stay <= 30 && checkIn >= today;

  // availability of the shown month, and of the chosen stay, straight from the hotel
  const [wanted, setWanted] = useState<Night[]>([]);
  useEffect(() => {
    let live = true;
    api.availability(month, addMonths(month, 1)).then((n) => live && setNights(n), () => undefined);
    return () => {
      live = false;
    };
  }, [month, bookings]);
  useEffect(() => {
    let live = true;
    if (!valid) {
      setWanted([]);
      return;
    }
    api.availability(checkIn, checkOut).then((n) => live && setWanted(n), () => undefined);
    return () => {
      live = false;
    };
  }, [checkIn, checkOut, valid, bookings]);

  const heldNights = useMemo(() => {
    const set = new Set<string>();
    for (const b of bookings) {
      if (b.status !== "held") continue;
      for (let d = toDay(b.checkIn); d < toDay(b.checkOut); d++) set.add(fromDay(d));
    }
    return set;
  }, [bookings]);

  const taken = wanted.filter((n) => !n.available).length;

  const pick = (date: string) => {
    say(null);
    if (!checkIn || (checkIn && checkOut) || date <= checkIn) {
      setCheckIn(date);
      setCheckOut("");
    } else if (toDay(date) - toDay(checkIn) > 30) {
      say({ kind: "bad", text: "A stay can be at most 30 nights." });
    } else {
      setCheckOut(date);
    }
  };

  const reserve = async (kind: "book" | "hold" | "wait") => {
    setBusy(true);
    say(null);
    try {
      const booking = await api.create({
        guestName: name,
        checkIn,
        checkOut,
        hold: kind === "hold" ? true : undefined,
        waitlist: kind === "wait" ? true : undefined,
      });
      say({
        kind: "good",
        text:
          booking.status === "confirmed"
            ? `Booked. Your stocking is up over the fire. Booking code ${booking.id}.`
            : booking.status === "held"
              ? `Held for you — a candle burns on the desk until you confirm. Code ${booking.id}.`
              : `You're on the waiting list — your parcel is under the tree. Code ${booking.id}.`,
      });
      setCheckIn("");
      setCheckOut("");
      booked(booking);
    } catch (error) {
      say({ kind: "bad", text: error instanceof ApiFailure ? error.message : "Something went wrong." });
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const first = new Date(`${month}T00:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const title = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(first);
  const ready = valid && name.trim().length > 0 && !busy;

  return (
    <>
      <div className="month">
        <button type="button" onClick={() => setMonth(addMonths(month, -1))} disabled={month <= monthStart(today)} aria-label="Previous month">‹</button>
        <strong>{title}</strong>
        <button type="button" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month">›</button>
      </div>
      <div className="calendar">
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
          <span key={d} className="weekday">{d}</span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead${i}`} />
        ))}
        {nights.map(({ date, available }) => {
          const past = date < today;
          const inStay = checkIn && checkOut && date >= checkIn && date < checkOut;
          const classes = [
            "day",
            past ? "past" : available ? "free" : heldNights.has(date) ? "held" : "taken",
            inStay ? "in" : "",
            date === checkIn ? "from" : "",
            date === checkOut ? "to" : "",
            date === today ? "today" : "",
          ];
          const state = past ? "past" : available ? "free" : heldNights.has(date) ? "held" : "taken";
          return (
            <button key={date} type="button" className={classes.join(" ")} disabled={past} onClick={() => pick(date)} aria-label={`${niceDate(date)}, ${state}`}>
              {Number(date.slice(8))}
            </button>
          );
        })}
      </div>
      <p className="legend">
        <span><i className="free" /> free</span>
        <span><i className="held" /> held</span>
        <span><i className="taken" /> taken</span>
        <span>Choose arrival, then departure.</span>
      </p>

      <div className="dates">
        <label>
          Check-in
          <input type="date" min={today} value={checkIn} onChange={(e) => { setCheckIn(e.target.value); if (checkOut && e.target.value >= checkOut) setCheckOut(""); if (e.target.value) setMonth(monthStart(e.target.value)); }} />
        </label>
        <label>
          Check-out
          <input type="date" min={checkIn ? addDays(checkIn, 1) : addDays(today, 1)} max={checkIn ? addDays(checkIn, 30) : undefined} value={checkOut} onChange={(e) => setCheckOut(e.target.value)} />
        </label>
      </div>

      <label className="name">
        Name of the guest
        <input type="text" maxLength={120} value={name} placeholder="As it should be stitched" onChange={(e) => setName(e.target.value)} autoComplete="name" />
      </label>

      <p className="summary">
        {valid ? (
          <>
            <b>{stay} {stay === 1 ? "night" : "nights"}</b> · {niceDate(checkIn)} to {niceDate(checkOut)} · <b>{money(stay * price)}</b>
            {taken > 0 && (
              <span className="warn">
                {taken === stay ? (stay === 1 ? "That night is" : "Those nights are") : `${taken} of those nights ${taken === 1 ? "is" : "are"}`} taken. Join the waiting list and {stay === 1 ? "it’s yours if it comes free" : "they’re yours if they all come free"}, first come, first served.
              </span>
            )}
          </>
        ) : stay > 30 ? (
          "A stay can be at most 30 nights."
        ) : checkIn && checkIn < today ? (
          "Check-in can’t be in the past."
        ) : checkIn && checkOut && stay < 1 ? (
          "Check-out has to be after check-in."
        ) : (
          "Pick your nights above."
        )}
      </p>

      <div className="actions">
        <button type="button" className="primary" disabled={!ready || taken > 0} onClick={() => reserve("book")}>Book</button>
        <button type="button" disabled={!ready || taken > 0} onClick={() => reserve("hold")}>Hold for a while</button>
        <button type="button" className={taken > 0 ? "primary" : ""} disabled={!ready || taken === 0} onClick={() => reserve("wait")}>Join waiting list</button>
      </div>
      <p className="fine">Cancel 7 or more days ahead for a full refund, 2–6 days for half. Dates and “today” are in UTC.</p>
    </>
  );
}

// ───────────────────────────────── your stays ────────────────────────────────

const STATUS: Record<Booking["status"], string> = {
  confirmed: "Booked",
  held: "On hold",
  waiting: "Waiting",
  cancelled: "Cancelled",
  expired: "Hold ran out",
};

function Countdown({ until }: { until: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);
  const left = Math.max(0, Math.ceil((Date.parse(until) - now) / 1000));
  return <span className="countdown">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>;
}

function Stays({
  today, bookings, mine, price, focus, say, refresh, remember, forget, show,
}: {
  today: string;
  bookings: Booking[];
  mine: Booking[];
  price: number;
  focus: string | null;
  say: (m: Message) => void;
  refresh: () => Promise<void>;
  remember: (id: string) => void;
  forget: (id: string) => void;
  show: (booking: Booking) => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ id: string; what: "cancel" | "move" } | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const queue = bookings.filter((b) => b.status === "waiting" && b.checkIn >= today);

  const act = useCallback(
    async (run: () => Promise<Booking>, done: (b: Booking) => string) => {
      setBusy(true);
      say(null);
      try {
        const booking = await run();
        say({ kind: "good", text: done(booking) });
        setOpen(null);
        show(booking);
      } catch (error) {
        say({ kind: "bad", text: error instanceof ApiFailure ? error.message : "Something went wrong." });
      } finally {
        await refresh();
        setBusy(false);
      }
    },
    [refresh, say, show],
  );

  const find = () => {
    const id = code.trim();
    if (!id) return;
    void act(
      () => api.booking(id.toUpperCase().startsWith("SG-") ? id.toUpperCase() : id),
      (b) => {
        remember(b.id);
        setCode("");
        return `Found it: ${b.guestName}, ${niceDate(b.checkIn)}.`;
      },
    );
  };

  return (
    <>
      {mine.length === 0 && <p className="empty">No stays yet. Reserve one, or look one up with its booking code.</p>}
      <ul className="stays">
        {mine.map((b) => {
          const nights = toDay(b.checkOut) - toDay(b.checkIn);
          const refund = refundFor(b.totalPrice, b.checkIn, today);
          const place = queue.findIndex((q) => q.id === b.id);
          const active = b.status === "confirmed" || b.status === "held" || b.status === "waiting";
          const begun = b.checkIn < today;
          return (
            <li key={b.id} className={`stay ${b.status}${focus === b.id ? " focus" : ""}`}>
              <div className="stay-head">
                <strong>{b.guestName}</strong>
                <span className={`badge ${b.status}`}>{STATUS[b.status]}</span>
              </div>
              <div>{niceDate(b.checkIn)} → {niceDate(b.checkOut)}</div>
              <div className="detail">
                {nights} {nights === 1 ? "night" : "nights"} · {money(b.totalPrice)} · code <code>{b.id}</code>
              </div>
              {b.status === "held" && b.holdExpiresAt && (
                <div className="detail">Held for another <Countdown until={b.holdExpiresAt} /></div>
              )}
              {b.status === "waiting" && (
                <div className="detail">{place >= 0 ? `Number ${place + 1} on the waiting list` : "These nights have passed."}</div>
              )}
              {b.status === "cancelled" && <div className="detail">Refunded {money(b.refundAmount)}</div>}

              <div className="actions">
                {b.status === "held" && (
                  <button type="button" className="primary" disabled={busy} onClick={() => act(() => api.confirm(b.id), () => "Confirmed. Your stocking is up.")}>Confirm</button>
                )}
                {b.status === "confirmed" && !begun && (
                  <button type="button" disabled={busy} onClick={() => { setOpen({ id: b.id, what: "move" }); setFrom(b.checkIn); setTo(b.checkOut); say(null); }}>Change dates</button>
                )}
                {active && (
                  <button type="button" disabled={busy} onClick={() => { setOpen({ id: b.id, what: "cancel" }); say(null); }}>
                    {b.status === "waiting" ? "Leave the list" : b.status === "held" ? "Let it go" : "Cancel stay"}
                  </button>
                )}
                {!active && <button type="button" onClick={() => forget(b.id)}>Remove from this list</button>}
              </div>

              {open?.id === b.id && open.what === "cancel" && (
                <div className="confirm">
                  <p>
                    {b.status === "confirmed"
                      ? `Cancel this stay? ${refund > 0 ? `You'd be refunded ${money(refund)}${refund < b.totalPrice ? " (half)" : ""}.` : begun ? "It has already begun, so there is no refund." : "It is too close to check-in for a refund."}`
                      : b.status === "waiting"
                        ? "Give up your place on the waiting list?"
                        : "Let this hold go?"}
                  </p>
                  <div className="actions">
                    <button type="button" className="danger" disabled={busy} onClick={() => act(() => api.cancel(b.id), (x) => x.refundAmount > 0 ? `Cancelled. ${money(x.refundAmount)} is on its way back to you.` : "Cancelled.")}>Yes, cancel</button>
                    <button type="button" onClick={() => setOpen(null)}>Keep it</button>
                  </div>
                </div>
              )}
              {open?.id === b.id && open.what === "move" && (
                <div className="confirm">
                  <div className="dates">
                    <label>New check-in<input type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
                    <label>New check-out<input type="date" min={from ? addDays(from, 1) : today} value={to} onChange={(e) => setTo(e.target.value)} /></label>
                  </div>
                  {from && to && toDay(to) > toDay(from) && <p>New total: {money((toDay(to) - toDay(from)) * price)}</p>}
                  <div className="actions">
                    <button type="button" className="primary" disabled={busy || !from || !to} onClick={() => act(() => api.move(b.id, from, to), () => "Moved. Same room, new nights.")}>Move my stay</button>
                    <button type="button" onClick={() => setOpen(null)}>Never mind</button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="find">
        <label>
          Have a booking code?
          <input type="text" value={code} placeholder="SG-XXXXXXXX" onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === "Enter" && find()} />
        </label>
        <button type="button" disabled={busy || !code.trim()} onClick={find}>Look it up</button>
      </div>
    </>
  );
}
