"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type Booking, type RoomInfo } from "./api";
import { addDays, isDate, money, nightsBetween, pretty, refundPreview, today } from "./dates";

const MINE = "nightPorter.stays";
const NAME = "nightPorter.name";

const read = <T,>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is blocked (private window, sandboxed frame): stays can still be found by reference.
  }
};

const STATUS_LABEL: Record<Booking["status"], string> = {
  held: "Held for you",
  confirmed: "Confirmed",
  waiting: "Waiting list",
  cancelled: "Cancelled",
  expired: "Hold ran out",
};

interface Props {
  open: boolean;
  onClose(): void;
  /** Something changed in the register; `good` is false for refusals. */
  onChange(good: boolean): void;
  onNews(message: string): void;
}

type Notice = { good: boolean; text: string } | null;

function monthStart(offset: number) {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1)).toISOString().slice(0, 10);
}

function Calendar({
  offset,
  setOffset,
  taken,
  checkIn,
  checkOut,
  pick,
}: {
  offset: number;
  setOffset(n: number): void;
  taken: Set<string>;
  checkIn: string;
  checkOut: string;
  pick(day: string): void;
}) {
  const first = monthStart(offset);
  const next = monthStart(offset + 1);
  const lead = (new Date(first + "T00:00:00Z").getUTCDay() + 6) % 7;
  const days = Array.from({ length: nightsBetween(first, next) }, (_, i) => addDays(first, i));
  const title = new Date(first + "T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const now = today();
  return (
    <div className="calendar">
      <div className="calendar-head">
        <button type="button" onClick={() => setOffset(offset - 1)} disabled={offset <= 0} aria-label="Previous month">
          ‹
        </button>
        <strong aria-live="polite">{title}</strong>
        <button type="button" onClick={() => setOffset(offset + 1)} disabled={offset >= 36} aria-label="Next month">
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
          <span key={"x" + i} />
        ))}
        {days.map((day) => {
          const past = day < now;
          const classes = [
            "day",
            !past && taken.has(day) ? "taken" : "",
            day === checkIn ? "start" : "",
            day === checkOut ? "end" : "",
            checkIn && checkOut && day > checkIn && day < checkOut ? "between" : "",
          ];
          return (
            <button
              type="button"
              key={day}
              className={classes.join(" ")}
              disabled={past}
              onClick={() => pick(day)}
              aria-label={`${pretty(day, true)}${taken.has(day) ? ", taken" : ", free"}`}
              aria-pressed={day === checkIn || day === checkOut}
            >
              {Number(day.slice(8))}
            </button>
          );
        })}
      </div>
      <p className="legend">
        <span className="key free" /> free <span className="key taken" /> taken <span className="key chosen" /> your stay
      </p>
    </div>
  );
}

function Stay({ booking, now, act }: { booking: Booking; now: number; act(job: () => Promise<Booking>, done: (b: Booking) => string): Promise<boolean> }) {
  const [mode, setMode] = useState<"" | "move" | "cancel">("");
  const [from, setFrom] = useState(booking.checkIn);
  const [to, setTo] = useState(booking.checkOut);
  const nights = nightsBetween(booking.checkIn, booking.checkOut);
  const left = booking.holdExpiresAt ? Math.max(0, Math.ceil((Date.parse(booking.holdExpiresAt) - now) / 1000)) : 0;
  const refund = refundPreview(booking.totalPrice, booking.checkIn);
  const cancel = () =>
    act(
      () => api.cancel(booking.id),
      (b) => (booking.status === "confirmed" ? `Cancelled. Refunded ${money(b.refundAmount)}.` : "Released."),
    ).then((ok) => ok && setMode(""));

  return (
    <li className={`stay ${booking.status}`}>
      <div className="stay-top">
        <span className={`badge ${booking.status}`}>{STATUS_LABEL[booking.status]}</span>
        <span className="price">{money(booking.totalPrice)}</span>
      </div>
      <p className="stay-dates">
        {pretty(booking.checkIn)} → {pretty(booking.checkOut, true)} · {nights} night{nights === 1 ? "" : "s"}
      </p>
      <p className="stay-meta">
        {booking.guestName} · ref <code>{booking.id}</code>
      </p>

      {booking.status === "held" && (
        <p className="stay-note">
          Yours for another <strong className="countdown">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</strong>. Confirm before it runs out.
        </p>
      )}
      {booking.status === "waiting" && (
        <p className="stay-note">
          {booking.checkIn < today()
            ? "These dates have passed."
            : "You're in the queue. It confirms by itself the moment the nights come free."}
        </p>
      )}
      {booking.status === "cancelled" && <p className="stay-note">Refunded {money(booking.refundAmount)}.</p>}

      {mode === "" && (
        <div className="row">
          {booking.status === "held" && (
            <>
              <button type="button" className="primary" onClick={() => act(() => api.confirm(booking.id), () => "Confirmed. It's written in ink now.")}>
                Confirm
              </button>
              <button type="button" onClick={cancel}>
                Release
              </button>
            </>
          )}
          {booking.status === "confirmed" && (
            <>
              <button
                type="button"
                onClick={() => {
                  setFrom(booking.checkIn);
                  setTo(booking.checkOut);
                  setMode("move");
                }}
              >
                Change dates
              </button>
              <button type="button" onClick={() => setMode("cancel")}>
                Cancel stay
              </button>
            </>
          )}
          {booking.status === "waiting" && (
            <button type="button" onClick={cancel}>
              Leave the waiting list
            </button>
          )}
        </div>
      )}

      {mode === "cancel" && (
        <div className="inline">
          <p>
            Cancel this stay? You would get back <strong>{money(refund.amount)}</strong>: {refund.why}.
          </p>
          <div className="row">
            <button type="button" className="danger" onClick={cancel}>
              Yes, cancel it
            </button>
            <button type="button" onClick={() => setMode("")}>
              Keep my stay
            </button>
          </div>
        </div>
      )}

      {mode === "move" && (
        <form
          className="inline"
          onSubmit={(e) => {
            e.preventDefault();
            void act(
              () => api.move(booking.id, from, to),
              (b) => `Moved to ${pretty(b.checkIn)} → ${pretty(b.checkOut)}. New total ${money(b.totalPrice)}.`,
            ).then((ok) => ok && setMode(""));
          }}
        >
          <div className="fields">
            <label>
              Check-in
              <input type="date" value={from} min={today()} onChange={(e) => setFrom(e.target.value)} required />
            </label>
            <label>
              Check-out
              <input type="date" value={to} min={isDate(from) ? addDays(from, 1) : today()} onChange={(e) => setTo(e.target.value)} required />
            </label>
          </div>
          <div className="row">
            <button type="submit" className="primary">
              Save new dates
            </button>
            <button type="button" onClick={() => setMode("")}>
              Never mind
            </button>
          </div>
        </form>
      )}
    </li>
  );
}

export default function Register({ open, onClose, onChange, onNews }: Props) {
  const [tab, setTab] = useState<"book" | "stays">("book");
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [offset, setOffset] = useState(0);
  const [taken, setTaken] = useState<Set<string>>(new Set());
  const [blocked, setBlocked] = useState(false);
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [name, setName] = useState("");
  const [mine, setMine] = useState<string[]>([]);
  const [all, setAll] = useState<Booking[]>([]);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [version, setVersion] = useState(0);
  const seen = useRef(new Map<string, Booking["status"]>());
  const panel = useRef<HTMLDivElement>(null);
  const working = useRef(false);

  useEffect(() => {
    setMine(read<string[]>(MINE, []));
    setName(read<string>(NAME, ""));
    api.room().then(setRoom).catch(() => {});
  }, []);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  // Keep the page honest: holds run out and waiting places confirm on their own.
  useEffect(() => {
    const poll = window.setInterval(refresh, open ? 4000 : 20000);
    return () => window.clearInterval(poll);
  }, [open, refresh]);
  useEffect(() => {
    if (!open) return;
    refresh();
    panel.current?.focus();
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [open, refresh]);

  const nights = isDate(checkIn) && isDate(checkOut) ? nightsBetween(checkIn, checkOut) : 0;
  const rangeOk = nights >= 1 && nights <= 30 && checkIn >= today();

  useEffect(() => {
    let stale = false;
    const from = monthStart(offset);
    const jobs = [api.availability(from, monthStart(offset + 1))];
    if (rangeOk) jobs.push(api.availability(checkIn, checkOut));
    Promise.all(jobs)
      .then(([month, range]) => {
        if (stale) return;
        setTaken(new Set(month.nights.filter((n) => !n.available).map((n) => n.date)));
        setBlocked(!!range && range.nights.some((n) => !n.available));
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [offset, checkIn, checkOut, rangeOk, version]);

  useEffect(() => {
    let stale = false;
    api
      .bookings()
      .then(({ bookings }) => {
        if (!stale) setAll(bookings);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [version]);

  const stays = useMemo(() => all.filter((b) => mine.includes(b.id)).reverse(), [all, mine]);

  // Tell the guest when their place in the queue comes good.
  useEffect(() => {
    for (const b of stays) {
      const before = seen.current.get(b.id);
      if (before === "waiting" && b.status === "confirmed") {
        onNews(`Good news: ${pretty(b.checkIn)} is free. Your waiting list place is now a confirmed stay.`);
        onChange(true);
      }
      seen.current.set(b.id, b.status);
    }
  }, [stays, onNews, onChange]);

  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return all.filter((b) => !mine.includes(b.id) && (b.id.toLowerCase() === q || b.guestName.toLowerCase() === q)).reverse();
  }, [all, mine, query]);

  const keep = (id: string) =>
    setMine((list) => {
      const next = list.includes(id) ? list : [...list, id];
      write(MINE, next);
      return next;
    });

  /** Runs one change against the register and says how it went. */
  const act = useCallback(
    async (job: () => Promise<Booking>, done: (b: Booking) => string) => {
      if (working.current) return false;
      working.current = true;
      setBusy(true);
      setNotice(null);
      try {
        const booking = await job();
        seen.current.set(booking.id, booking.status);
        setAll((list) => (list.some((b) => b.id === booking.id) ? list.map((b) => (b.id === booking.id ? booking : b)) : [...list, booking]));
        setNotice({ good: true, text: done(booking) });
        onChange(true);
        return true;
      } catch (error) {
        setNotice({ good: false, text: (error as Error).message });
        onChange(false);
        return false;
      } finally {
        working.current = false;
        setBusy(false);
        refresh();
      }
    },
    [onChange, refresh],
  );

  const submit = async (kind: "book" | "hold" | "wait") => {
    if (!name.trim()) {
      setNotice({ good: false, text: "Please sign your name first." });
      return;
    }
    write(NAME, name.trim());
    const ok = await act(
      async () => {
        const b = await api.create({ guestName: name, checkIn, checkOut, hold: kind === "hold", waitlist: kind === "wait" });
        keep(b.id);
        return b;
      },
      (b) =>
        b.status === "held"
          ? "Held. Confirm it before the time runs out."
          : b.status === "waiting"
            ? "You're on the waiting list."
            : `Booked. The Porter will expect you on ${pretty(b.checkIn)}.`,
    );
    if (ok) {
      setTab("stays");
      setCheckIn("");
      setCheckOut("");
    }
  };

  const pick = (day: string) => {
    setNotice(null);
    if (!checkIn || checkOut || day <= checkIn) {
      setCheckIn(day);
      setCheckOut("");
    } else setCheckOut(day);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(blocked ? "wait" : "book");
  };

  const price = room?.pricePerNight ?? 0;
  const live = stays.filter((b) => b.status === "held" || b.status === "confirmed" || b.status === "waiting").length;

  return (
    <aside
      className={`register ${open ? "open" : ""}`}
      aria-label="Hotel register"
      inert={!open}
      ref={panel}
      tabIndex={-1}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <header>
        <div>
          <h2>The Register</h2>
          <p>
            {room?.name ?? "Room XI"}
            {price ? ` · ${money(price)} a night` : ""}
          </p>
        </div>
        <button type="button" className="close" onClick={onClose} aria-label="Close the register">
          ×
        </button>
      </header>
      <nav>
        <button type="button" className={tab === "book" ? "active" : ""} onClick={() => setTab("book")}>
          Book a stay
        </button>
        <button type="button" className={tab === "stays" ? "active" : ""} onClick={() => setTab("stays")}>
          My stays{live ? ` (${live})` : ""}
        </button>
      </nav>

      <div className="register-body">
        {notice && (
          <p className={`notice ${notice.good ? "good" : "bad"}`} role="status">
            {notice.text}
          </p>
        )}

        {tab === "book" && (
          <form onSubmit={onSubmit} noValidate>
            <Calendar offset={offset} setOffset={setOffset} taken={taken} checkIn={checkIn} checkOut={checkOut} pick={pick} />
            <div className="fields">
              <label>
                Check-in
                <input type="date" value={checkIn} min={today()} onChange={(e) => setCheckIn(e.target.value)} />
              </label>
              <label>
                Check-out
                <input type="date" value={checkOut} min={isDate(checkIn) ? addDays(checkIn, 1) : today()} onChange={(e) => setCheckOut(e.target.value)} />
              </label>
            </div>
            <label className="signature">
              Sign here
              <input type="text" value={name} maxLength={100} placeholder="Your name" autoComplete="name" onChange={(e) => setName(e.target.value)} />
            </label>

            <div className="summary">
              {rangeOk ? (
                <>
                  <span>
                    {nights} night{nights === 1 ? "" : "s"} × {money(price)}
                  </span>
                  <strong>{money(nights * price)}</strong>
                </>
              ) : (
                <span>
                  {checkIn && !checkOut
                    ? "Now choose the day you leave."
                    : nights > 30
                      ? "A stay can be at most 30 nights."
                      : checkIn && checkOut
                        ? "Check-out must be after check-in, and check-in can't be in the past."
                        : "Choose the day you arrive, then the day you leave."}
                </span>
              )}
            </div>

            {rangeOk && blocked && <p className="stay-note">Someone else has some of those nights. Join the queue and they're yours, in turn, if they come free.</p>}
            <div className="row">
              {rangeOk && blocked ? (
                <button type="submit" className="primary" disabled={busy}>
                  Join the waiting list
                </button>
              ) : (
                <>
                  <button type="submit" className="primary" disabled={busy || !rangeOk}>
                    Book now
                  </button>
                  <button type="button" disabled={busy || !rangeOk} onClick={() => void submit("hold")}>
                    Hold it for me
                  </button>
                </>
              )}
            </div>
            <p className="small">
              Cancel 7 days or more before check-in for a full refund, 2 to 6 days for half. Checkout day is free for the next guest.
            </p>
          </form>
        )}

        {tab === "stays" && (
          <>
            {stays.length === 0 && <p className="empty">Nothing under your pen yet. Book a stay, or find one below.</p>}
            <ul className="stays">
              {stays.map((b) => (
                <Stay key={b.id} booking={b} now={now} act={act} />
              ))}
            </ul>
            <label className="signature">
              Find a stay
              <input type="search" value={query} placeholder="Booking reference, or full name" onChange={(e) => setQuery(e.target.value)} />
            </label>
            {query.trim() && found.length === 0 && <p className="small">Nothing else under that reference or name.</p>}
            <ul className="stays">
              {found.map((b) => (
                <li key={b.id} className="stay">
                  <div className="stay-top">
                    <span className={`badge ${b.status}`}>{STATUS_LABEL[b.status]}</span>
                    <button type="button" onClick={() => keep(b.id)}>
                      Add to my stays
                    </button>
                  </div>
                  <p className="stay-dates">
                    {pretty(b.checkIn)} → {pretty(b.checkOut, true)}
                  </p>
                  <p className="stay-meta">
                    {b.guestName} · ref <code>{b.id}</code>
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </aside>
  );
}
