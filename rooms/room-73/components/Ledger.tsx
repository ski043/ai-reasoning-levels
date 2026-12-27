"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Booking, Night } from "@/lib/booking/types";

const STORE = "room73:stays";
const DAY = 86_400_000;
const toDay = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY;
const fromDay = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
const todayUtc = () => new Date().toISOString().slice(0, 10);
const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0 })}`;
const pretty = (date: string, withYear = true) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: withYear ? "numeric" : undefined, timeZone: "UTC" });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function loadIds(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(STORE) || "[]");
    return Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
  } catch {
    return [];
  }
}

async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new Error("The front desk did not answer. Please try again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? "The front desk could not do that just now.");
  return data as T;
}

interface Props {
  onClose(): void;
  onChanged(celebrate: boolean): void;
}

export default function Ledger({ onClose, onChanged }: Props) {
  const today = todayUtc();
  const [price, setPrice] = useState<number | null>(null);
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [nights, setNights] = useState<Map<string, boolean>>(new Map());
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [ids, setIds] = useState<string[]>(loadIds);
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [name, setName] = useState("");
  const [moving, setMoving] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"book" | "stays">("book");
  const [search, setSearch] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const panel = useRef<HTMLElement>(null);
  // the register takes the keyboard, so that typing never walks the guest around the room
  useEffect(() => panel.current?.focus(), []);

  const movingStay = bookings.find((b) => b.id === moving) ?? null;

  // the nights we need to know about: the month on show, and whatever is selected
  const monthStart = `${month}-01`;
  const monthEnd = useMemo(() => {
    const [y, m] = month.split("-").map(Number);
    return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  }, [month]);
  const stayNights = checkIn && checkOut ? toDay(checkOut) - toDay(checkIn) : 0;
  const validStay = checkIn >= today && stayNights >= 1 && stayNights <= 30;

  const refresh = useCallback(async () => {
    const ranges = [[monthStart, monthEnd]];
    if (validStay) ranges.push([checkIn, checkOut]);
    const [all, ...answers] = await Promise.all([
      api<{ bookings: Booking[] }>("/api/bookings"),
      ...ranges.map(([from, to]) => api<{ nights: Night[] }>(`/api/availability?from=${from}&to=${to}`)),
    ]);
    setBookings(all.bookings);
    setNights((old) => {
      const next = new Map(old);
      for (const answer of answers) for (const n of answer.nights) next.set(n.date, n.available);
      return next;
    });
  }, [monthStart, monthEnd, checkIn, checkOut, validStay]);

  useEffect(() => {
    api<{ pricePerNight: number }>("/api/room").then((r) => setPrice(r.pricePerNight)).catch(() => {});
  }, []);

  useEffect(() => {
    const run = () => refresh().catch((e: Error) => setMessage({ text: e.message, bad: true }));
    const first = setTimeout(run, 0);
    const poll = setInterval(run, 4000);
    const second = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(poll);
      clearInterval(second);
    };
  }, [refresh]);

  useEffect(() => {
    const escape = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [onClose]);

  const remember = (id: string) => {
    setIds((old) => {
      const next = old.includes(id) ? old : [...old, id];
      try {
        localStorage.setItem(STORE, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const mine = new Set(
    movingStay ? Array.from({ length: toDay(movingStay.checkOut) - toDay(movingStay.checkIn) }, (_, i) => fromDay(toDay(movingStay.checkIn) + i)) : [],
  );
  const taken = (date: string) => nights.get(date) === false && !mine.has(date);
  const selection = validStay ? Array.from({ length: stayNights }, (_, i) => fromDay(toDay(checkIn) + i)) : [];
  const clash = selection.filter(taken);

  function choose(date: string) {
    setMessage(null);
    if (!checkIn || checkOut || date <= checkIn) {
      setCheckIn(date);
      setCheckOut("");
    } else if (toDay(date) - toDay(checkIn) > 30) {
      setMessage({ text: "A stay can be at most 30 nights.", bad: true });
    } else setCheckOut(date);
  }

  async function act(work: () => Promise<Booking>, say: (b: Booking) => string, celebrate = false) {
    setBusy(true);
    setMessage(null);
    try {
      const booking = await work();
      remember(booking.id);
      setMessage({ text: say(booking), bad: false });
      setMoving(null);
      setCancelling(null);
      onChanged(celebrate && booking.status !== "waiting");
      return true;
    } catch (error) {
      setMessage({ text: (error as Error).message, bad: true });
      return false;
    } finally {
      await refresh().catch(() => {});
      setBusy(false);
    }
  }

  function book(extra: { hold?: boolean; waitlist?: boolean }) {
    if (!name.trim()) return setMessage({ text: "Please sign the register with a name.", bad: true });
    void act(
      () => api<Booking>("/api/bookings", "POST", { guestName: name, checkIn, checkOut, ...extra }),
      (b) =>
        b.status === "held"
          ? "Held for you. Confirm it under “Your stays” before the time runs out."
          : b.status === "waiting"
            ? "You are on the waiting list. If the nights come free, they are yours."
            : `Booked. ${pretty(b.checkIn)} to ${pretty(b.checkOut)} is yours.`,
      true,
    ).then((done) => {
      if (!done) return; // keep the chosen nights so they can be changed
      setCheckIn("");
      setCheckOut("");
    });
  }

  function move() {
    if (!movingStay) return;
    void act(
      () => api<Booking>(`/api/bookings/${movingStay.id}`, "PATCH", { checkIn, checkOut }),
      (b) => `Moved to ${pretty(b.checkIn)} – ${pretty(b.checkOut)}. The new total is ${money(b.totalPrice)}.`,
      true,
    );
  }

  function startMove(b: Booking) {
    setMoving(b.id);
    setMonth((b.checkIn > today ? b.checkIn : today).slice(0, 7));
    setCheckIn("");
    setCheckOut("");
    setMessage(null);
    setTab("book");
  }

  const refundFor = (b: Booking) => {
    const days = toDay(b.checkIn) - toDay(today);
    return days >= 7 ? b.totalPrice : days >= 2 ? Math.floor(b.totalPrice / 2) : 0;
  };

  const stays = bookings.filter((b) => ids.includes(b.id)).reverse();
  const query = search.trim().toLowerCase();
  const found = query.length >= 2 ? bookings.filter((b) => !ids.includes(b.id) && (b.id.startsWith(query) || b.guestName.toLowerCase().includes(query))).slice(-8) : [];

  // calendar cells, Monday first
  const lead = (new Date(`${monthStart}T00:00:00Z`).getUTCDay() + 6) % 7;
  const count = toDay(monthEnd) - toDay(monthStart);
  const shiftMonth = (by: number) => {
    const [y, m] = month.split("-").map(Number);
    setMonth(new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7));
  };

  function stayCard(b: Booking, extra?: React.ReactNode) {
    const left = b.holdExpiresAt ? Math.max(0, Math.round((Date.parse(b.holdExpiresAt) - now) / 1000)) : 0;
    const n = toDay(b.checkOut) - toDay(b.checkIn);
    return (
      <li key={b.id} className={`stay ${b.status}`}>
        <div className="stay-head">
          <strong>{b.guestName}</strong>
          <span className={`badge ${b.status}`}>
            {b.status === "waiting" ? "waiting list" : b.status}
            {b.status === "held" && ` · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`}
          </span>
        </div>
        <div>
          {pretty(b.checkIn, false)} → {pretty(b.checkOut)} · {plural(n, "night")} · {money(b.totalPrice)}
        </div>
        {b.status === "cancelled" && <div className="note">Refunded {money(b.refundAmount)}</div>}
        <div className="note">Reference {b.id.slice(0, 8)}</div>
        {extra ?? (
          <div className="stay-actions">
            {b.status === "held" && (
              <button disabled={busy} className="primary" onClick={() => act(() => api(`/api/bookings/${b.id}/confirm`, "POST"), () => "Confirmed. See you at the stroke of midnight.", true)}>
                Confirm
              </button>
            )}
            {b.status === "confirmed" && (
              <button disabled={busy} onClick={() => startMove(b)}>
                Change dates
              </button>
            )}
            {["confirmed", "held", "waiting"].includes(b.status) &&
              (cancelling === b.id ? (
                <>
                  <span className="note">
                    {b.status === "confirmed" ? `You will be refunded ${money(refundFor(b))}.` : "Nothing has been charged."}
                  </span>
                  <button
                    disabled={busy}
                    className="danger"
                    onClick={() =>
                      act(
                        () => api(`/api/bookings/${b.id}`, "DELETE"),
                        (c) => (b.status === "confirmed" ? `Cancelled. ${money(c.refundAmount)} is on its way back to you.` : "Cancelled."),
                      )
                    }
                  >
                    Yes, cancel
                  </button>
                  <button onClick={() => setCancelling(null)}>Keep it</button>
                </>
              ) : (
                <button disabled={busy} onClick={() => setCancelling(b.id)}>
                  Cancel
                </button>
              ))}
          </div>
        )}
      </li>
    );
  }

  return (
    <div className="ledger-veil" data-ui-panel onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <section ref={panel} tabIndex={-1} className="ledger" role="dialog" aria-modal="true" aria-label="Guest register">
        <header>
          <div>
            <h2>The Guest Register</h2>
            <p>
              Room 73 · The Last Minute{price !== null && <> · {money(price)} a night</>}
            </p>
          </div>
          <button className="close" onClick={onClose} aria-label="Close the register">
            ✕
          </button>
        </header>
        <nav>
          <button className={tab === "book" ? "on" : ""} onClick={() => setTab("book")}>
            {moving ? "Change dates" : "Reserve"}
          </button>
          <button className={tab === "stays" ? "on" : ""} onClick={() => setTab("stays")}>
            Your stays{stays.length ? ` (${stays.length})` : ""}
          </button>
        </nav>

        {message && (
          <div className={`message ${message.bad ? "bad" : ""}`} role="status">
            {message.text}
          </div>
        )}

        <div className="page">
          {tab === "book" ? (
            <div className="columns">
              <div>
                <div className="month">
                  <button onClick={() => shiftMonth(-1)} disabled={month <= today.slice(0, 7)} aria-label="Previous month">
                    ‹
                  </button>
                  <span>{new Date(`${monthStart}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</span>
                  <button onClick={() => shiftMonth(1)} aria-label="Next month">
                    ›
                  </button>
                </div>
                <div className="calendar">
                  {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
                    <span key={d} className="weekday">
                      {d}
                    </span>
                  ))}
                  {Array.from({ length: lead }, (_, i) => (
                    <span key={`x${i}`} />
                  ))}
                  {Array.from({ length: count }, (_, i) => {
                    const date = fromDay(toDay(monthStart) + i);
                    const classes = [
                      taken(date) ? "taken" : "",
                      mine.has(date) ? "mine" : "",
                      date === checkIn ? "start" : "",
                      date === checkOut ? "end" : "",
                      checkIn && checkOut && date > checkIn && date < checkOut ? "inside" : "",
                    ];
                    return (
                      <button
                        key={date}
                        className={classes.join(" ")}
                        disabled={date < today}
                        onClick={() => choose(date)}
                        aria-label={`${pretty(date)}${taken(date) ? ", taken" : ""}`}
                        aria-pressed={date === checkIn || date === checkOut}
                      >
                        {i + 1}
                      </button>
                    );
                  })}
                </div>
                <div className="legend">
                  <span><i /> free</span>
                  <span><i className="taken" /> taken</span>
                  {moving && <span><i className="mine" /> yours now</span>}
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!validStay || busy) return;
                  if (moving) move();
                  else if (!clash.length) book({});
                  else book({ waitlist: true });
                }}
              >
                {movingStay && (
                  <p className="note">
                    Moving {movingStay.guestName}’s stay of {pretty(movingStay.checkIn)} – {pretty(movingStay.checkOut)}.
                  </p>
                )}
                <div className="dates">
                  <label>
                    Check in
                    <input type="date" value={checkIn} min={today} onChange={(e) => (setCheckIn(e.target.value), e.target.value && setMonth(e.target.value.slice(0, 7)))} />
                  </label>
                  <label>
                    Check out
                    <input type="date" value={checkOut} min={checkIn || today} onChange={(e) => setCheckOut(e.target.value)} />
                  </label>
                </div>
                {!moving && (
                  <label>
                    Guest’s name
                    <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="Ada Lovelace" autoComplete="name" />
                  </label>
                )}
                <p className="total">
                  {validStay && price !== null ? (
                    <>
                      {plural(stayNights, "night")} × {money(price)} = <strong>{money(stayNights * price)}</strong>
                    </>
                  ) : stayNights > 30 ? (
                    "A stay can be at most 30 nights."
                  ) : checkIn && !checkOut ? (
                    "Now choose your check-out day."
                  ) : (
                    "Choose your nights on the calendar."
                  )}
                </p>
                {clash.length > 0 && (
                  <p className="note warn">
                    {clash.length === 1 ? `The night of ${pretty(clash[0])} is taken.` : `${clash.length} of those nights are taken.`}
                  </p>
                )}
                {moving ? (
                  <div className="stay-actions">
                    <button type="submit" className="primary" disabled={!validStay || busy || clash.length > 0}>
                      Move my stay
                    </button>
                    <button type="button" onClick={() => (setMoving(null), setTab("stays"))}>
                      Leave it as it is
                    </button>
                  </div>
                ) : clash.length ? (
                  <button type="submit" className="primary" disabled={!validStay || busy}>
                    Join the waiting list
                  </button>
                ) : (
                  <div className="stay-actions">
                    <button type="submit" className="primary" disabled={!validStay || busy}>
                      Book now
                    </button>
                    <button type="button" disabled={!validStay || busy} onClick={() => book({ hold: true })}>
                      Hold it for a moment
                    </button>
                  </div>
                )}
                <p className="small">
                  Cancel 7 days ahead for a full refund, 2–6 days ahead for half. Check-out day is free for the next guest.
                </p>
              </form>
            </div>
          ) : (
            <div>
              {stays.length === 0 && <p className="note">No stays yet in this browser. Reserve a night, or look yours up below.</p>}
              <ul className="stays">{stays.map((b) => stayCard(b))}</ul>
              <label className="find">
                Find a stay by name or reference
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or reference" />
              </label>
              <ul className="stays">
                {found.map((b) =>
                  stayCard(
                    b,
                    <div className="stay-actions">
                      <button onClick={() => remember(b.id)}>This one is mine</button>
                    </div>,
                  ),
                )}
              </ul>
              {query.length >= 2 && found.length === 0 && <p className="note">Nothing else under that name.</p>}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
