"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Booking, type Night, addDays, api, countNights, money, niceDate, today } from "./api";

const KEY = "keepers-light-stays";
const recall = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const remember = (ids: string[]) => { try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* private window: kept for this visit only */ } };
let session: string[] | null = null;

const monthStart = (iso: string) => iso.slice(0, 8) + "01";
const shiftMonth = (iso: string, n: number) => { const [y, m] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10); };
const STATUS: Record<Booking["status"], string> = { held: "On hold", confirmed: "Booked", waiting: "Waiting list", cancelled: "Cancelled", expired: "Hold ran out" };
const refundOf = (b: Booking) => { const d = countNights(today(), b.checkIn); return b.status !== "confirmed" ? 0 : d >= 7 ? b.totalPrice : d >= 2 ? Math.floor(b.totalPrice / 2) : 0; };

function Month({ start, nights, from, to, min, onPick }: { start: string; nights: Map<string, boolean>; from: string | null; to: string | null; min: string; onPick(d: string): void }) {
  const lead = (new Date(`${start}T00:00:00Z`).getUTCDay() + 6) % 7, days = countNights(start, shiftMonth(start, 1));
  return (
    <div className="month">
      <h3>{new Date(`${start}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", month: "long", year: "numeric" })}</h3>
      <div className="days">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <abbr key={i} aria-hidden>{d}</abbr>)}
        {Array.from({ length: days }, (_, i) => {
          const d = addDays(start, i), past = d < min, free = nights.get(d), ends = d === from || d === to, mid = !!from && !!to && d > from && d < to;
          return (
            <button key={d} type="button" disabled={past} onClick={() => onPick(d)} style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
              className={`${free === false && !past ? "taken" : ""} ${ends ? "end" : ""} ${mid ? "mid" : ""}`} aria-pressed={ends || mid}
              aria-label={`${niceDate(d, true)}, ${past ? "past" : free === false ? "taken" : free === undefined ? "loading" : "free"}`}>{i + 1}</button>
          );
        })}
      </div>
    </div>
  );
}

export default function Ledger({ price, onClose, onChange }: { price: number; onClose(): void; onChange(): void }) {
  const min = today(), dialog = useRef<HTMLDivElement>(null);
  const [month, setMonth] = useState(monthStart(min)), [nights, setNights] = useState(new Map<string, boolean>()), [bookings, setBookings] = useState<Booking[] | null>(null), [mine, setMine] = useState<string[]>(() => (session ??= recall()));
  const [from, setFrom] = useState<string | null>(null), [to, setTo] = useState<string | null>(null), [guest, setGuest] = useState(""), [busy, setBusy] = useState(false), [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const [moving, setMoving] = useState<Booking | null>(null), [cancelling, setCancelling] = useState<string | null>(null), [find, setFind] = useState(""), [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const [n, b] = await Promise.all([api.nights(month, shiftMonth(month, 3)), api.bookings()]);
      setNights((old) => { const m = new Map(old); n.forEach((q: Night) => m.set(q.date, q.available)); return m; }); setBookings(b);
    } catch (e) { setNote({ bad: true, text: (e as Error).message }); }
  }, [month]);
  useEffect(() => { void load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null, el = dialog.current!; el.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
      if (e.key !== "Tab") return; const all = [...el.querySelectorAll<HTMLElement>("button:not(:disabled),input")], first = all[0], last = all[all.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    el.addEventListener("keydown", key); return () => { el.removeEventListener("keydown", key); before?.focus?.(); };
  }, [onClose]);

  const pick = (d: string) => { setNote(null); if (!from || to || d <= from) { setFrom(d); setTo(null); } else if (countNights(from, d) > 30) setNote({ bad: true, text: "A stay can be at most 30 nights." }); else setTo(d); };
  const count = from && to ? countNights(from, to) : 0;
  const blocked = useMemo(() => {
    if (!from || !to) return 0; let n = 0;
    for (let d = from; d < to; d = addDays(d, 1)) if (nights.get(d) === false && !(moving && d >= moving.checkIn && d < moving.checkOut)) n++;
    return n;
  }, [from, to, nights, moving]);

  const run = async (work: () => Promise<string>) => {
    if (busy) return; setBusy(true); setNote(null);
    try { const text = await work(); setNote({ bad: false, text }); } catch (e) { setNote({ bad: true, text: (e as Error).message }); }
    await load(); onChange(); setBusy(false);
  };
  const book = (extra: { hold?: true; waitlist?: true }) => run(async () => {
    if (!from || !to) throw new Error("Choose your check-in and check-out days first."); if (!guest.trim()) throw new Error("Please write your name first.");
    const b = await api.create(guest, from, to, extra), ids = [...mine, b.id]; session = ids; setMine(ids); remember(ids); setFrom(null); setTo(null); setFind("");
    return b.status === "waiting" ? "You are on the waiting list. If the nights come free, they become yours at once." : b.status === "held" ? "The room is on hold for you. Confirm it below before the time runs out." : `Booked. The lamp will be lit for you on ${niceDate(b.checkIn, true)}.`;
  });
  const move = () => run(async () => { if (!moving || !from || !to) throw new Error("Choose the new dates first."); const b = await api.move(moving.id, from, to); setMoving(null); setFrom(null); setTo(null); return `Moved to ${niceDate(b.checkIn)} until ${niceDate(b.checkOut)}. The new total is ${money(b.totalPrice)}.`; });
  const startMove = (b: Booking) => { setMoving(b); setCancelling(null); setNote(null); setFrom(b.checkIn < min ? null : b.checkIn); setTo(b.checkIn < min ? null : b.checkOut); setMonth(monthStart(b.checkIn < min ? min : b.checkIn)); };

  const q = find.trim().toLowerCase(), shown = (bookings ?? []).filter((b) => (q ? b.guestName.toLowerCase().includes(q) || b.id === q : mine.includes(b.id))).reverse().slice(0, 40);

  return (
    <div className="veil" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="book" role="dialog" aria-modal="true" aria-label="Keeper’s log: book a stay" tabIndex={-1} ref={dialog}>
        <button className="shut" onClick={onClose}>Close</button>

        <section className="leaf left">
          <header><h2>{moving ? "Choose new dates" : "Book the lamp room"}</h2><p>{moving ? `${moving.guestName}, now ${niceDate(moving.checkIn)} to ${niceDate(moving.checkOut)}` : `${money(price)} a night. Check-out day is free for the next guest.`}</p></header>
          <div className="months">
            <button type="button" className="turn" aria-label="Earlier month" disabled={month <= monthStart(min)} onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
            <Month start={month} nights={nights} from={from} to={to} min={min} onPick={pick} />
            <Month start={shiftMonth(month, 1)} nights={nights} from={from} to={to} min={min} onPick={pick} />
            <button type="button" className="turn" aria-label="Later month" onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
          </div>
          <p className="key"><i className="k-free" /> free <i className="k-taken" /> taken <i className="k-you" /> your stay</p>

          <form onSubmit={(e) => { e.preventDefault(); if (moving) void move(); else void book(blocked ? { waitlist: true } : {}); }}>
            <div className="sum">
              <div><span>Check in</span><b>{from ? niceDate(from) : "pick a day"}</b></div><div><span>Check out</span><b>{to ? niceDate(to) : from ? "pick a day" : "–"}</b></div>
              <div><span>{count ? `${count} night${count > 1 ? "s" : ""}` : "Total"}</span><b>{count ? money(count * price) : "–"}</b></div>
            </div>
            {!moving && <label className="name"><span>Guest name</span><input value={guest} onChange={(e) => setGuest(e.target.value)} maxLength={120} autoComplete="name" placeholder="Sign here" /></label>}
            {blocked > 0 && <p className="blocked">{blocked === 1 ? "One of these nights is" : `${blocked} of these nights are`} already taken.{moving ? " Choose other dates." : " Join the waiting list, and they are yours the moment they come free."}</p>}
            <div className="acts">
              {moving ? (<><button className="ink" disabled={busy || !count || blocked > 0}>Move the stay</button><button type="button" className="pen" onClick={() => { setMoving(null); setFrom(null); setTo(null); }}>Keep the old dates</button></>)
                : blocked > 0 ? <button className="ink" disabled={busy}>Join the waiting list</button>
                : (<><button className="ink" disabled={busy || !count}>Book it</button><button type="button" className="pen" disabled={busy || !count} onClick={() => void book({ hold: true })}>Hold it for now</button></>)}
            </div>
          </form>
          <p className={`note ${note ? (note.bad ? "bad" : "good") : ""}`} role="status">{note?.text}</p>
        </section>

        <section className="leaf right">
          <header><h2>{q ? "Entries in the log" : "Your stays"}</h2><label className="find"><span>Find a stay by guest name</span><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find by guest name" /></label></header>
          <ul className="stays">
            {bookings && !shown.length && <li className="none">{q ? "Nobody by that name has signed the log." : "Nothing here yet. Stays you book on this device appear on this page."}</li>}
            {shown.map((b) => {
              const left = b.holdExpiresAt ? Math.max(0, Date.parse(b.holdExpiresAt) - now) : 0, n = countNights(b.checkIn, b.checkOut), refund = refundOf(b), live = b.status === "confirmed" || b.status === "held" || b.status === "waiting";
              return (
                <li key={b.id} className={`stay ${b.status}`}>
                  <div className="who"><b>{b.guestName}</b><em>{STATUS[b.status]}{b.status === "held" && ` ${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, "0")}`}</em></div>
                  <p>{niceDate(b.checkIn, true)} to {niceDate(b.checkOut, true)}</p>
                  <p>{n} night{n > 1 ? "s" : ""}, {money(b.totalPrice)}{b.status === "cancelled" && b.refundAmount > 0 && `, ${money(b.refundAmount)} refunded`}</p>
                  {live && cancelling !== b.id && (
                    <div className="acts">
                      {b.status === "held" && <button className="ink" disabled={busy} onClick={() => void run(async () => { await api.confirm(b.id); return "Confirmed. The room is yours."; })}>Confirm</button>}
                      {b.status === "confirmed" && <button className="pen" disabled={busy} onClick={() => startMove(b)}>Change dates</button>}
                      <button className="pen" disabled={busy} onClick={() => setCancelling(b.id)}>{b.status === "held" ? "Let it go" : b.status === "waiting" ? "Leave the list" : "Cancel stay"}</button>
                    </div>
                  )}
                  {cancelling === b.id && (
                    <div className="sure"><p>{b.status !== "confirmed" ? "Nothing has been paid. Give it up?" : refund === b.totalPrice ? `You get all of it back: ${money(refund)}.` : refund ? `It is less than a week away, so you get half back: ${money(refund)}.` : "It is too close to check-in for a refund."}</p>
                      <div className="acts"><button className="ink" disabled={busy} onClick={() => void run(async () => { const c = await api.cancel(b.id); setCancelling(null); if (moving?.id === b.id) { setMoving(null); setFrom(null); setTo(null); } return b.status === "confirmed" ? `Cancelled. ${c.refundAmount ? `${money(c.refundAmount)} is on its way back to you.` : "No refund is due."}` : "Done. The nights are free again."; })}>{b.status === "confirmed" ? "Cancel the stay" : "Yes"}</button><button className="pen" onClick={() => setCancelling(null)}>Keep it</button></div></div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
