"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, daysBetween, nightsOf, utcDate } from "@/lib/dates";
import { refundFor } from "@/lib/refund";
import { MAX_NIGHTS } from "@/lib/room";
import type { Booking } from "@/lib/types";
import { desk, remembered } from "./api";

const money = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const day = (date: string, options: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const STATUS: Record<Booking["status"], string> = { held: "On hold", confirmed: "Confirmed", waiting: "Waiting list", cancelled: "Cancelled", expired: "Hold ran out" };

interface Range {
  from: string | null;
  to: string | null;
}

/** The six weeks shown for a month, Monday first. */
function weeksOf(month: string): string[] {
  const first = `${month}-01`;
  const offset = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  return nightsOf(addDays(first, -offset), addDays(first, 42 - offset));
}
function shiftMonth(month: string, by: number): string {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
}

function Countdown({ until, onDone }: { until: string; onDone: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, Date.parse(until) - now);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const over = left === 0;
  useEffect(() => {
    if (over) done.current();
  }, [over]);
  const s = Math.ceil(left / 1000);
  return (
    <strong className="count">
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
    </strong>
  );
}

export function Register({ onClose, onChange }: { onClose: () => void; onChange: () => void }) {
  const [tab, setTab] = useState<"book" | "stays">("book");
  const [today, setToday] = useState(() => utcDate(Date.now()));
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [free, setFree] = useState<Map<string, boolean>>(new Map());
  const [price, setPrice] = useState<number | null>(null);
  const [range, setRange] = useState<Range>({ from: null, to: null });
  const [hoverDate, setHoverDate] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [stays, setStays] = useState<Booking[]>([]);
  const [moving, setMoving] = useState<Booking | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "good" | "bad"; text: string } | null>(null);
  const panel = useRef<HTMLElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);

  const days = useMemo(() => weeksOf(month), [month]);

  const refresh = useCallback(async () => {
    const [nights, ...mine] = await Promise.all([
      // One extra month, so that a stay running past the grid is checked as well.
      desk.nights(days[0], addDays(days[41], MAX_NIGHTS + 1)),
      ...remembered.read().map((id) => desk.get(id).catch(() => null)),
    ]);
    setToday(utcDate(Date.now()));
    setFree((old) => new Map([...old, ...nights.map((n) => [n.date, n.available] as const)]));
    setStays(mine.filter((b): b is Booking => b !== null).reverse());
  }, [days]);

  useEffect(() => {
    let live = true;
    const load = () => refresh().catch((e: Error) => live && setMessage({ kind: "bad", text: e.message }));
    void load();
    const t = setInterval(load, 4000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [refresh]);

  useEffect(() => {
    desk.room().then((r) => setPrice(r.pricePerNight)).catch(() => {});
    panel.current?.focus();
  }, []);

  // Listens on the window: a button that turns disabled drops the focus, and Escape must still work then.
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  /** Runs one request, shows its outcome, and brings every view up to date. */
  async function act(work: () => Promise<string>) {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ kind: "good", text: await work() });
    } catch (e) {
      setMessage({ kind: "bad", text: (e as Error).message });
    }
    await refresh().catch(() => {});
    onChange();
    setBusy(false);
  }

  const { from, to } = range;
  const nights = from && to ? daysBetween(from, to) : 0;
  const isFree = (date: string) => (free.get(date) ?? true) || (moving !== null && date >= moving.checkIn && date < moving.checkOut);
  const taken = from && to ? nightsOf(from, to).filter((n) => !isFree(n)) : [];
  const total = price === null ? null : nights * price;

  function choose(date: string) {
    setMessage(null);
    if (!from || to || date <= from) setRange({ from: date, to: null });
    else if (daysBetween(from, date) > MAX_NIGHTS) setMessage({ kind: "bad", text: `The longest stay is ${MAX_NIGHTS} nights.` });
    else setRange({ from, to: date });
  }

  function create(kind: "book" | "hold" | "waitlist") {
    if (!from || !to) return;
    if (!name.trim()) {
      setMessage({ kind: "bad", text: "Please tell us your name first." });
      nameInput.current?.focus();
      return;
    }
    void act(async () => {
      const b = await desk.create({ guestName: name, checkIn: from, checkOut: to, ...(kind === "hold" && { hold: true }), ...(kind === "waitlist" && { waitlist: true }) });
      remembered.write([...remembered.read(), b.id]);
      setRange({ from: null, to: null });
      setTab("stays");
      panel.current?.scrollTo({ top: 0 });
      if (b.status === "held") return "The room is on hold for you. Confirm before the time runs out.";
      if (b.status === "waiting") return "You are on the waiting list. If the nights become free, your stay is confirmed automatically.";
      return "The room is yours. We look forward to seeing you.";
    });
  }

  function startMove(b: Booking) {
    setMoving(b);
    setRange({ from: b.checkIn, to: b.checkOut });
    setMonth(b.checkIn.slice(0, 7));
    setMessage(null);
    setTab("book");
  }
  function stopMove() {
    setMoving(null);
    setRange({ from: null, to: null });
    setTab("stays");
  }
  function find() {
    const id = reference.trim();
    if (!id) return;
    void act(async () => {
      const b = await desk.get(id);
      remembered.write([...remembered.read().filter((i) => i !== b.id), b.id]);
      setReference("");
      return `Found the stay for ${b.guestName}.`;
    });
  }

  const end = to ?? (from && hoverDate && hoverDate > from ? hoverDate : null);

  return (
    <aside className="register" ref={panel} tabIndex={-1} aria-label="Booking">
      <header>
        <h2>{moving ? "Change your stay" : "Stay in Room 67"}</h2>
        <button type="button" className="close" onClick={onClose} aria-label="Close booking">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" /></svg>
        </button>
      </header>

      {!moving && (
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "book"} onClick={() => setTab("book")}>Book</button>
          <button type="button" role="tab" aria-selected={tab === "stays"} onClick={() => setTab("stays")}>
            My stays{stays.length > 0 && ` (${stays.length})`}
          </button>
        </div>
      )}

      {message && <p className={`message ${message.kind}`} role={message.kind === "bad" ? "alert" : "status"}>{message.text}</p>}

      {tab === "book" ? (
        <>
          <div className="month">
            <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} disabled={month <= today.slice(0, 7)} aria-label="Previous month">
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M13 4l-6 6 6 6" /></svg>
            </button>
            <h3 aria-live="polite">{day(`${month}-01`, { month: "long", year: "numeric" })}</h3>
            <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4l6 6-6 6" /></svg>
            </button>
          </div>
          <div className="weekdays" aria-hidden="true">{WEEKDAYS.map((w) => <span key={w}>{w}</span>)}</div>
          <div className="days" onPointerLeave={() => setHoverDate(null)}>
            {days.map((d) => {
              const past = d < today;
              const open = isFree(d);
              const cls = [
                "day",
                past ? "past" : open ? "free" : "taken",
                d.slice(0, 7) !== month && "other",
                (d === from || d === end) && "edge",
                from && end && d > from && d < end && "within",
              ].filter(Boolean).join(" ");
              return (
                <button key={d} type="button" className={cls} disabled={past || busy} onClick={() => choose(d)} onPointerEnter={() => setHoverDate(d)} aria-pressed={d === from || d === to}
                  aria-label={`${day(d, { weekday: "long", day: "numeric", month: "long" })}, ${past ? "past" : open ? "free" : "taken"}`}>
                  {Number(d.slice(8))}
                </button>
              );
            })}
          </div>
          <p className="legend"><i className="free" /> Free night <i className="taken" /> Taken</p>

          <div className="summary" aria-live="polite">
            {!from ? "Choose the day you arrive." : !to ? `Arriving ${day(from)}. Now choose the day you leave.` : (
              <>
                <span>{day(from)} to {day(to)}, {count(nights, "night")}</span>
                <strong>{total === null ? "" : money(total)}</strong>
              </>
            )}
          </div>
          {taken.length > 0 && <p className="hint">{taken.length === nights ? "These nights are already taken." : `${count(taken.length, "night")} of this stay ${taken.length === 1 ? "is" : "are"} already taken: ${taken.slice(0, 3).map((n) => day(n)).join(", ")}${taken.length > 3 ? " and more" : ""}.`}{moving ? " Choose other dates." : " Join the waiting list and we confirm you as soon as they are free."}</p>}

          {moving ? (
            <div className="actions moving">
              <button type="button" className="main" disabled={busy || !to || taken.length > 0 || (from === moving.checkIn && to === moving.checkOut)}
                onClick={() => void act(async () => { await desk.move(moving.id, from!, to!); stopMove(); return "Your stay has been moved to the new dates."; })}>
                Move my stay
              </button>
              <button type="button" onClick={stopMove} disabled={busy}>Keep the old dates</button>
            </div>
          ) : (
            <form className="booking" onSubmit={(e) => { e.preventDefault(); create(taken.length ? "waitlist" : "book"); }}>
              <label htmlFor="guest">Your name</label>
              <input id="guest" ref={nameInput} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoComplete="name" />
              <div className="actions">
                {taken.length ? (
                  <button type="submit" className="main" disabled={busy}>Join the waiting list</button>
                ) : (
                  <>
                    <button type="submit" className="main" disabled={busy || !to}>Book this stay</button>
                    <button type="button" disabled={busy || !to} onClick={() => create("hold")}>Hold it for now</button>
                  </>
                )}
              </div>
              <p className="fine">{price !== null && `${money(price)} per night. `}Cancel 7 or more days ahead for a full refund, 2 to 6 days ahead for half. The day you leave is free for the next guest to arrive.</p>
            </form>
          )}
        </>
      ) : (
        <>
          {stays.length === 0 && <p className="empty">Stays you book here appear on this page. To see one made elsewhere, enter its booking reference below.</p>}
          <ul className="stays">
            {stays.map((b) => {
              const refund = refundFor(b.totalPrice, today, b.checkIn);
              const over = b.status === "cancelled" || b.status === "expired";
              return (
                <li key={b.id} className={over ? "over" : ""}>
                  <div className="top"><strong>{b.guestName}</strong><span className={`status ${b.status}`}>{STATUS[b.status]}</span></div>
                  <p>{day(b.checkIn)} to {day(b.checkOut, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}<br />{count(daysBetween(b.checkIn, b.checkOut), "night")}, {money(b.totalPrice)}</p>
                  {b.status === "held" && b.holdExpiresAt && <p>Held for another <Countdown until={b.holdExpiresAt} onDone={() => void refresh().then(onChange, () => {})} /></p>}
                  {b.status === "waiting" && <p>We confirm this stay automatically when its nights become free.</p>}
                  {b.status === "cancelled" && b.refundAmount > 0 && <p>Refunded {money(b.refundAmount)}</p>}
                  {asking === b.id ? (
                    <div className="ask">
                      <p>{b.status === "confirmed" ? (refund ? `Cancel this stay? You get ${money(refund)} back.` : "Cancel this stay? It starts too soon for a refund.") : b.status === "held" ? "Let go of this hold?" : "Leave the waiting list?"}</p>
                      <div className="actions">
                        <button type="button" className="danger" disabled={busy} onClick={() => void act(async () => { const r = await desk.cancel(b.id); setAsking(null); return b.status === "waiting" ? "You have left the waiting list." : b.status === "held" ? "The hold has been released." : r.refundAmount ? `Your stay is cancelled. We refund ${money(r.refundAmount)}.` : "Your stay is cancelled."; })}>
                          {b.status === "confirmed" ? "Cancel this stay" : b.status === "held" ? "Release the hold" : "Leave the list"}
                        </button>
                        <button type="button" onClick={() => setAsking(null)}>Keep it</button>
                      </div>
                    </div>
                  ) : !over && (
                    <div className="actions">
                      {b.status === "held" && <button type="button" className="main" disabled={busy} onClick={() => void act(async () => { await desk.confirm(b.id); return "Confirmed. The room is yours."; })}>Confirm booking</button>}
                      {b.status === "confirmed" && <button type="button" disabled={busy} onClick={() => startMove(b)}>Change dates</button>}
                      <button type="button" disabled={busy} onClick={() => setAsking(b.id)}>{b.status === "held" ? "Release" : b.status === "waiting" ? "Leave the list" : "Cancel"}</button>
                    </div>
                  )}
                  <p className="ref">Reference <code>{b.id}</code></p>
                </li>
              );
            })}
          </ul>
          <form className="find" onSubmit={(e) => { e.preventDefault(); find(); }}>
            <label htmlFor="reference">Find a stay by reference</label>
            <div><input id="reference" value={reference} onChange={(e) => setReference(e.target.value)} spellCheck={false} autoComplete="off" /><button type="submit" disabled={busy || !reference.trim()}>Find</button></div>
          </form>
        </>
      )}
    </aside>
  );
}
