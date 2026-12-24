"use client";

import { useCallback, useEffect, useState } from "react";
import type { Booking } from "@/lib/bookings";

interface RoomInfo {
  name: string;
  description: string;
  pricePerNight: number;
}

const DAY = 86_400_000;
const STORE = "listening-room-stays";
const today = () => new Date().toISOString().slice(0, 10);
const time = (date: string) => Date.parse(`${date}T00:00:00Z`);
const addDays = (date: string, n: number) => new Date(time(date) + n * DAY).toISOString().slice(0, 10);
const nightsBetween = (a: string, b: string) => Math.round((time(b) - time(a)) / DAY);
const addMonths = (month: string, n: number) => {
  const d = new Date(time(`${month}-01`));
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
const money = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const pretty = (date: string) =>
  new Date(time(date)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function refundFor(b: Booking) {
  const days = nightsBetween(today(), b.checkIn);
  if (days >= 7) return b.totalPrice;
  return days >= 2 ? Math.floor(b.totalPrice / 2) : 0;
}

async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("The reservations desk is not answering. Please try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error ?? "Something went wrong. Please try again.");
  return data as T;
}

function readStore(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    return Array.isArray(list) ? list.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export default function Register({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<"reserve" | "stays">("reserve");
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [free, setFree] = useState<Record<string, boolean>>({});
  const [name, setName] = useState("");
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [rangeFree, setRangeFree] = useState<boolean | null>(null);
  const [moving, setMoving] = useState<Booking | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [mine, setMine] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [clock, setClock] = useState(0);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => setMine(readStore()), []);

  // keep everything current while the book is open
  useEffect(() => {
    if (!open) return;
    setClock(Date.now());
    let n = 0;
    const id = window.setInterval(() => {
      setClock(Date.now());
      if (++n % 5 === 0) refresh();
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, refresh]);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    const fail = (e: Error) => !stale && setMessage({ text: e.message, bad: true });
    api<RoomInfo>("/api/room").then((r) => !stale && setRoom(r), fail);
    api<{ nights: { date: string; available: boolean }[] }>(`/api/availability?from=${month}-01&to=${addMonths(month, 1)}-01`).then(
      (r) => !stale && setFree((old) => ({ ...old, ...Object.fromEntries(r.nights.map((x) => [x.date, x.available])) })),
      fail,
    );
    api<{ bookings: Booking[] }>("/api/bookings").then((r) => !stale && setBookings(r.bookings), fail);
    return () => {
      stale = true;
    };
  }, [open, month, version]);

  // a night your own booking already holds counts as free while you are moving it
  const ownNight = useCallback((d: string) => !!moving && d >= moving.checkIn && d < moving.checkOut, [moving]);

  useEffect(() => {
    setRangeFree(null);
  }, [checkIn, checkOut]);

  useEffect(() => {
    if (!open || !checkIn || !checkOut) return;
    let stale = false;
    api<{ nights: { date: string; available: boolean }[] }>(`/api/availability?from=${checkIn}&to=${checkOut}`).then(
      (r) => !stale && setRangeFree(r.nights.every((x) => x.available || ownNight(x.date))),
      (e: Error) => !stale && setMessage({ text: e.message, bad: true }),
    );
    return () => {
      stale = true;
    };
  }, [open, checkIn, checkOut, version, ownNight]);

  const remember = (id: string) => {
    setMine((old) => {
      const next = old.includes(id) ? old : [...old, id];
      try {
        localStorage.setItem(STORE, JSON.stringify(next));
      } catch {
        // private windows and sandboxed frames: the list lasts until reload
      }
      return next;
    });
  };

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ text: await work() });
      setCancelling(null);
    } catch (e) {
      setMessage({ text: (e as Error).message, bad: true });
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const clearDates = () => {
    setCheckIn("");
    setCheckOut("");
  };

  const pickDay = (d: string) => {
    setMessage(null);
    if (!checkIn || checkOut || d <= checkIn) {
      setCheckIn(d);
      setCheckOut("");
    } else if (nightsBetween(checkIn, d) > 30) {
      setMessage({ text: "A stay can be at most 30 nights.", bad: true });
    } else setCheckOut(d);
  };

  const book = (kind: "book" | "hold" | "waitlist") => {
    if (!name.trim()) return setMessage({ text: "Please sign the register with your name first.", bad: true });
    void run(async () => {
      const b = await api<Booking>("/api/bookings", "POST", {
        guestName: name,
        checkIn,
        checkOut,
        hold: kind === "hold",
        waitlist: kind === "waitlist",
      });
      remember(b.id);
      clearDates();
      setTab("stays");
      if (b.status === "held") return "Your nights are held. Confirm before the timer runs out.";
      if (b.status === "waiting") return "You are on the waiting list. If the nights free up, they become yours automatically.";
      return `Booked. ${pretty(b.checkIn)} to ${pretty(b.checkOut)}, ${money(b.totalPrice)}.`;
    });
  };

  const move = () =>
    run(async () => {
      const b = await api<Booking>(`/api/bookings/${moving!.id}`, "PATCH", { checkIn, checkOut });
      setMoving(null);
      clearDates();
      setTab("stays");
      return `Moved to ${pretty(b.checkIn)} – ${pretty(b.checkOut)}. New total ${money(b.totalPrice)}.`;
    });

  const confirm = (b: Booking) =>
    run(async () => {
      await api(`/api/bookings/${b.id}/confirm`, "POST");
      return "Confirmed. Marigold will be expecting you.";
    });

  const cancel = (b: Booking) =>
    run(async () => {
      const done = await api<Booking>(`/api/bookings/${b.id}`, "DELETE");
      if (moving?.id === b.id) setMoving(null);
      if (b.status === "waiting") return "You have left the waiting list.";
      if (b.status === "held") return "Hold released.";
      return `Cancelled. Refund: ${money(done.refundAmount)}.`;
    });

  if (!open) return null;

  const first = `${month}-01`;
  const lead = (new Date(time(first)).getUTCDay() + 6) % 7;
  const days = nightsBetween(first, `${addMonths(month, 1)}-01`);
  const nights = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0;
  const q = query.trim().toLowerCase();
  const stays = bookings
    .filter((b) => (q ? b.id.toLowerCase() === q || b.guestName.toLowerCase() === q : mine.includes(b.id)))
    .reverse();

  return (
    <aside className="register" role="dialog" aria-label="Reservations">
      <header>
        <div>
          <h2>The Register</h2>
          <p>{room ? `${room.name} · ${money(room.pricePerNight)} a night` : "Opening the book…"}</p>
        </div>
        <button type="button" className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "reserve"} onClick={() => setTab("reserve")}>
          {moving ? "Change dates" : "Reserve"}
        </button>
        <button type="button" role="tab" aria-selected={tab === "stays"} onClick={() => setTab("stays")}>
          My stays
        </button>
      </div>

      {message && <p className={`message${message.bad ? " bad" : ""}`} role="status">{message.text}</p>}

      {tab === "reserve" ? (
        <section>
          {moving ? (
            <p className="banner">
              Moving your stay of {pretty(moving.checkIn)} – {pretty(moving.checkOut)}. Pick the new dates.{" "}
              <button type="button" className="link" onClick={() => { setMoving(null); clearDates(); }}>
                Keep it as it is
              </button>
            </p>
          ) : (
            <>
              {room && <p className="blurb">{room.description}</p>}
              <label>
                Guest name
                <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="Ada Lovelace" />
              </label>
            </>
          )}

          <div className="month">
            <button type="button" onClick={() => setMonth(addMonths(month, -1))} disabled={month <= today().slice(0, 7)} aria-label="Previous month">
              ‹
            </button>
            <strong>{new Date(time(first)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</strong>
            <button type="button" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month">
              ›
            </button>
          </div>
          <div className="calendar">
            {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
              <span key={d} className="dow">{d}</span>
            ))}
            {Array.from({ length: lead }, (_, i) => (
              <span key={`lead${i}`} />
            ))}
            {Array.from({ length: days }, (_, i) => {
              const d = addDays(first, i);
              const past = d < today();
              const taken = free[d] === false && !ownNight(d);
              const inRange = checkIn && checkOut && d > checkIn && d < checkOut;
              const cls = [past && "past", taken && "taken", ownNight(d) && "own", d === checkIn && "start", d === checkOut && "end", inRange && "between"];
              return (
                <button type="button" key={d} disabled={past} className={cls.filter(Boolean).join(" ")} onClick={() => pickDay(d)} aria-label={`${pretty(d)}${taken ? ", taken" : ""}`}>
                  {i + 1}
                </button>
              );
            })}
          </div>
          <p className="legend"><i className="swatch" /> free <i className="swatch taken" /> taken{moving && <> <i className="swatch own" /> yours now</>}</p>

          <p className="summary">
            {!checkIn && "Choose your check-in day."}
            {checkIn && !checkOut && `Check-in ${pretty(checkIn)}. Now choose your check-out day.`}
            {nights > 0 && room && (
              <>
                {pretty(checkIn)} → {pretty(checkOut)}
                <br />
                {nights} night{nights > 1 ? "s" : ""} · <b>{money(nights * room.pricePerNight)}</b>
                {rangeFree === false && <span className="warn"> Some of these nights are taken.</span>}
              </>
            )}
          </p>

          {nights > 0 && rangeFree !== null && (
            <div className="actions">
              {moving ? (
                <button type="button" className="primary" disabled={busy || !rangeFree} onClick={move}>
                  Move my stay
                </button>
              ) : rangeFree ? (
                <>
                  <button type="button" className="primary" disabled={busy} onClick={() => book("book")}>Book now</button>
                  <button type="button" disabled={busy} onClick={() => book("hold")}>Hold it for me</button>
                </>
              ) : (
                <button type="button" className="primary" disabled={busy} onClick={() => book("waitlist")}>Join the waiting list</button>
              )}
            </div>
          )}
          <p className="fine">Full refund 7 or more days before check-in, half from 2 to 6 days, none after that.</p>
        </section>
      ) : (
        <section>
          <label>
            Find a booking by reference or full guest name
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Leave empty to see stays made here" />
          </label>
          {stays.length === 0 && <p className="blurb">{q ? "Nothing matches that." : "No stays yet. The window is waiting."}</p>}
          <ul className="stays">
            {stays.map((b) => {
              const left = b.holdExpiresAt ? Math.max(0, Math.ceil((Date.parse(b.holdExpiresAt) - clock) / 1000)) : 0;
              const live = b.status === "confirmed" || b.status === "held" || b.status === "waiting";
              return (
                <li key={b.id}>
                  <div className="row">
                    <b>{pretty(b.checkIn)} → {pretty(b.checkOut)}</b>
                    <span className={`badge ${b.status}`}>{b.status === "waiting" ? "waiting list" : b.status}</span>
                  </div>
                  <div>
                    {b.guestName} · {money(b.totalPrice)}
                    {b.status === "cancelled" && ` · refunded ${money(b.refundAmount)}`}
                    {b.status === "held" && ` · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} left`}
                  </div>
                  <div className="ref">Ref. {b.id}</div>
                  {cancelling === b.id ? (
                    <div className="actions">
                      <span>
                        {b.status === "confirmed" ? `You will be refunded ${money(refundFor(b))}.` : "Are you sure?"}
                      </span>
                      <button type="button" className="danger" disabled={busy} onClick={() => cancel(b)}>Yes, cancel</button>
                      <button type="button" onClick={() => setCancelling(null)}>Keep it</button>
                    </div>
                  ) : (
                    live && (
                      <div className="actions">
                        {b.status === "held" && (
                          <button type="button" className="primary" disabled={busy} onClick={() => confirm(b)}>Confirm</button>
                        )}
                        {b.status === "confirmed" && (
                          <button
                            type="button"
                            onClick={() => {
                              setMoving(b);
                              setCheckIn("");
                              setCheckOut("");
                              setMonth((b.checkIn < today() ? today() : b.checkIn).slice(0, 7));
                              setMessage(null);
                              setTab("reserve");
                            }}
                          >
                            Change dates
                          </button>
                        )}
                        <button type="button" onClick={() => setCancelling(b.id)}>
                          {b.status === "waiting" ? "Leave the list" : b.status === "held" ? "Release" : "Cancel stay"}
                        </button>
                      </div>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </aside>
  );
}
