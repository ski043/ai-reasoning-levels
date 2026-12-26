"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Booking } from "@/lib/bookings";
import type { ROOM } from "@/lib/hotel";

type Room = { [K in keyof typeof ROOM]: (typeof ROOM)[K] extends number ? number : string };

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
const today = () => iso(Date.now());
const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0 })}`;
const nice = (date: string) => new Date(at(date)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const nightsBetween = (a: string, b: string) => Math.round((at(b) - at(a)) / DAY);

const STORE = "room72.bookings";
function remembered(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
  } catch {
    throw new Error("The front desk is not answering. Please try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "That did not work. Please try again.");
  return data as T;
}

const STATUS: Record<Booking["status"], string> = { held: "Held for you", confirmed: "Confirmed", waiting: "On the waiting list", cancelled: "Cancelled", expired: "Hold ran out" };

interface Props {
  open: boolean;
  onClose(): void;
  onBooked(): void;
  onRefused(): void;
  onRegister(entries: string[]): void;
}

export default function Desk({ open, onClose, onBooked, onRefused, onRegister }: Props) {
  const [room, setRoom] = useState<Room | null>(null);
  const [tab, setTab] = useState<"book" | "stays">("book");
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [free, setFree] = useState<Record<string, boolean>>({});
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [all, setAll] = useState<Booking[]>([]);
  const [mine, setMine] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [now, setNow] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const latest = useRef(0);

  const shift = (m: string, n: number) => iso(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1 + n, 1)).slice(0, 7);

  const refresh = useCallback(async () => {
    const ticket = ++latest.current;
    const from = `${month}-01`;
    const to = `${shift(month, 2)}-01`;
    try {
      const [avail, list] = await Promise.all([
        call<{ nights: { date: string; available: boolean }[] }>("GET", `/api/availability?from=${from}&to=${to}`),
        call<{ bookings: Booking[] }>("GET", "/api/bookings"),
      ]);
      if (ticket !== latest.current) return;
      setFree(Object.fromEntries(avail.nights.map((n) => [n.date, n.available])));
      setAll(list.bookings);
    } catch (e) {
      setMessage({ text: (e as Error).message, bad: true });
    }
  }, [month]);

  useEffect(() => {
    setMine(remembered());
    call<Room>("GET", "/api/room").then(setRoom, () => {});
  }, []);

  useEffect(() => {
    void refresh();
    if (!open) return;
    const poll = setInterval(refresh, 4000);
    setNow(Date.now());
    const clock = setInterval(() => setNow(Date.now()), 500);
    return () => (clearInterval(poll), clearInterval(clock));
  }, [open, refresh]);

  useEffect(() => {
    if (open) panel.current?.focus();
  }, [open]);

  const myStays = useMemo(() => {
    const q = search.trim().toLowerCase();
    const found = q ? all.filter((b) => b.id.toLowerCase() === q || b.guestName.toLowerCase().includes(q)) : all.filter((b) => mine.includes(b.id));
    return found.slice().reverse();
  }, [all, mine, search]);

  // The ledger on the desk shows the stays made from this browser.
  useEffect(() => {
    onRegister(
      all
        .filter((b) => mine.includes(b.id) && (b.status === "confirmed" || b.status === "held"))
        .map((b) => `${b.guestName.slice(0, 16)}, ${nice(b.checkIn).slice(0, -5)} · ${nightsBetween(b.checkIn, b.checkOut)}n`),
    );
  }, [all, mine, onRegister]);

  const nights = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0;
  const allFree = nights > 0 && Array.from({ length: nights }, (_, i) => iso(at(checkIn) + i * DAY)).every((d) => free[d] !== false);

  const pick = (date: string) => {
    setMessage(null);
    if (!checkIn || checkOut || date <= checkIn) {
      setCheckIn(date);
      setCheckOut("");
    } else if (nightsBetween(checkIn, date) > 30) {
      setMessage({ text: "A stay can be at most 30 nights.", bad: true });
    } else setCheckOut(date);
  };

  async function run(work: () => Promise<string>, good = true) {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const text = await work();
      setMessage({ text });
      if (good) onBooked();
    } catch (e) {
      setMessage({ text: (e as Error).message, bad: true });
      onRefused();
    }
    await refresh();
    setBusy(false);
  }

  const book = (extra: { hold?: boolean; waitlist?: boolean }) =>
    run(async () => {
      const b = await call<Booking>("POST", "/api/bookings", { guestName: name, checkIn, checkOut, ...extra });
      const ids = [...remembered(), b.id];
      try {
        localStorage.setItem(STORE, JSON.stringify(ids));
      } catch {}
      setMine((m) => [...m, b.id]);
      setCheckIn("");
      setCheckOut("");
      setSearch("");
      setTab("stays");
      if (b.status === "held") return "The room is held for you. Confirm before the timer runs out.";
      if (b.status === "waiting") return "You are on the waiting list. The moment your nights come free, they are yours.";
      return `Booked. ${nice(b.checkIn)} to ${nice(b.checkOut)}, ${money(b.totalPrice)}. Your booking number is ${b.id}.`;
    });

  const months = [month, shift(month, 1)];

  return (
    <div className={`desk ${open ? "open" : ""}`} aria-hidden={!open} inert={!open}>
      <div className="paper" ref={panel} tabIndex={-1} role="dialog" aria-label="Guest register" onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <header>
          <div>
            <h2>Guest Register</h2>
            <p>
              {room?.name ?? "Room 72"} · <strong>{room ? money(room.pricePerNight) : "…"}</strong> a night
            </p>
          </div>
          <button className="x" onClick={onClose} aria-label="Close the register">
            ✕
          </button>
        </header>
        <nav>
          <button className={tab === "book" ? "on" : ""} onClick={() => (setTab("book"), setMessage(null))}>
            Reserve
          </button>
          <button className={tab === "stays" ? "on" : ""} onClick={() => (setTab("stays"), setMessage(null))}>
            My stays{mine.length ? ` (${all.filter((b) => mine.includes(b.id) && ["held", "confirmed", "waiting"].includes(b.status)).length})` : ""}
          </button>
        </nav>
        {message && (
          <div className={`message ${message.bad ? "bad" : ""}`} role="status">
            {message.text}
          </div>
        )}
        {tab === "book" ? (
          <section>
            <div className="months">
              <button className="arrow" disabled={month <= today().slice(0, 7)} onClick={() => setMonth(shift(month, -1))} aria-label="Earlier month">
                ‹
              </button>
              {months.map((m) => {
                const first = at(`${m}-01`);
                const pad = (new Date(first).getUTCDay() + 6) % 7;
                const days = nightsBetween(`${m}-01`, `${shift(m, 1)}-01`);
                return (
                  <div className="month" key={m}>
                    <h3>{new Date(first).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</h3>
                    <div className="grid">
                      {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
                        <span key={d} className="dow">
                          {d}
                        </span>
                      ))}
                      {Array.from({ length: pad }, (_, i) => (
                        <span key={`p${i}`} />
                      ))}
                      {Array.from({ length: days }, (_, i) => {
                        const date = iso(first + i * DAY);
                        const past = date < today();
                        const taken = free[date] === false;
                        const selected = date === checkIn || date === checkOut;
                        const between = checkOut && date > checkIn && date < checkOut;
                        return (
                          <button
                            key={date}
                            data-date={date}
                            disabled={past}
                            className={`day ${taken && !past ? "taken" : ""} ${selected ? "sel" : ""} ${between ? "between" : ""}`}
                            onClick={() => pick(date)}
                            aria-label={`${nice(date)}${taken ? ", taken" : ""}`}
                          >
                            {i + 1}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              <button className="arrow" onClick={() => setMonth(shift(month, 1))} aria-label="Later month">
                ›
              </button>
            </div>
            <p className="legend">
              <span className="day taken">12</span> taken — you can still choose it and join the waiting list. Check-out day is free for the next guest.
            </p>
            <p className="summary">
              {!checkIn
                ? "Choose your first night."
                : !checkOut
                  ? `Arriving ${nice(checkIn)}. Now choose the day you leave.`
                  : `${nice(checkIn)} → ${nice(checkOut)} · ${nights} night${nights > 1 ? "s" : ""} · ${room ? money(nights * room.pricePerNight) : ""}${allFree ? "" : " · some nights are taken"}`}
            </p>
            <label>
              Name of guest
              <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="Ada Lovelace" autoComplete="name" />
            </label>
            <div className="actions">
              {!nights || allFree ? (
                <>
                  <button className="primary" disabled={busy || !nights || !name.trim()} onClick={() => book({})}>
                    Book now
                  </button>
                  <button disabled={busy || !nights || !name.trim()} onClick={() => book({ hold: true })}>
                    Hold it for me
                  </button>
                </>
              ) : (
                <button className="primary" disabled={busy || !name.trim()} onClick={() => book({ waitlist: true })}>
                  Join the waiting list
                </button>
              )}
            </div>
            <p className="fine">Free cancellation up to 7 days before arrival, half back up to 2 days before, nothing after that.</p>
          </section>
        ) : (
          <section>
            <label>
              Find a booking made elsewhere
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Booking number or guest name" />
            </label>
            {myStays.length === 0 && <p className="summary">{search.trim() ? "No booking matches that." : "No stays yet. The bed is made and waiting."}</p>}
            {myStays.map((b) => (
              <Stay key={b.id} booking={b} now={now} busy={busy} run={run} />
            ))}
          </section>
        )}
      </div>
    </div>
  );
}

function Stay({ booking: b, now, busy, run }: { booking: Booking; now: number; busy: boolean; run: (work: () => Promise<string>, good?: boolean) => void }) {
  const [editing, setEditing] = useState<"move" | "cancel" | null>(null);
  const [from, setFrom] = useState(b.checkIn);
  const [to, setTo] = useState(b.checkOut);
  const left = b.holdExpiresAt ? Math.max(0, Math.ceil((Date.parse(b.holdExpiresAt) - now) / 1000)) : 0;
  const days = nightsBetween(today(), b.checkIn);
  const refund = b.status !== "confirmed" ? 0 : days >= 7 ? b.totalPrice : days >= 2 ? Math.floor(b.totalPrice / 2) : 0;
  const url = `/api/bookings/${encodeURIComponent(b.id)}`;

  return (
    <article className={`stay ${b.status}`}>
      <div className="row">
        <strong>{b.guestName}</strong>
        <span className="status">{STATUS[b.status]}</span>
      </div>
      <div>
        {nice(b.checkIn)} → {nice(b.checkOut)} · {money(b.totalPrice)}
      </div>
      <div className="fine">
        No. {b.id}
        {b.status === "cancelled" && ` · refunded ${money(b.refundAmount)}`}
        {b.status === "held" && ` · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} left to confirm`}
      </div>
      {["held", "confirmed", "waiting"].includes(b.status) && !editing && (
        <div className="actions">
          {b.status === "held" && (
            <button className="primary" disabled={busy} onClick={() => run(async () => (await call("POST", `${url}/confirm`), "Confirmed. See you soon."))}>
              Confirm
            </button>
          )}
          {b.status === "confirmed" && (
            <button disabled={busy} onClick={() => (setFrom(b.checkIn), setTo(b.checkOut), setEditing("move"))}>
              Change dates
            </button>
          )}
          <button disabled={busy} onClick={() => setEditing("cancel")}>
            {b.status === "waiting" ? "Leave the list" : b.status === "held" ? "Release" : "Cancel stay"}
          </button>
        </div>
      )}
      {editing === "move" && (
        <div className="edit">
          <label>
            Arrive
            <input type="date" value={from} min={today()} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            Leave
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </label>
          <div className="actions">
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const moved = await call<Booking>("PATCH", url, { checkIn: from, checkOut: to });
                  setEditing(null);
                  return `Moved to ${nice(moved.checkIn)} → ${nice(moved.checkOut)}, now ${money(moved.totalPrice)}.`;
                })
              }
            >
              Save new dates
            </button>
            <button onClick={() => setEditing(null)}>Keep as it is</button>
          </div>
        </div>
      )}
      {editing === "cancel" && (
        <div className="edit">
          <p>{b.status === "confirmed" ? `Cancel this stay? You will get back ${money(refund)} of ${money(b.totalPrice)}.` : "Are you sure? Nothing has been charged."}</p>
          <div className="actions">
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const gone = await call<Booking>("DELETE", url);
                  setEditing(null);
                  return b.status === "confirmed" ? `Cancelled. ${money(gone.refundAmount)} will be refunded.` : "Cancelled.";
                }, false)
              }
            >
              Yes, cancel
            </button>
            <button onClick={() => setEditing(null)}>No, keep it</button>
          </div>
        </div>
      )}
    </article>
  );
}
