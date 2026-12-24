"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, type Booking, getJson, loadNights, money, myIds, nightsBetween, prettyDate, remember, type Room, today } from "./api";

const MAX = 30;
const monthStart = (d: string) => d.slice(0, 8) + "01";
const shiftMonth = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
const STATUS: Record<Booking["status"], string> = { held: "On hold", confirmed: "Booked", waiting: "Waiting list", cancelled: "Cancelled", expired: "Hold ran out" };
const plural = (n: number) => `${n} night${n === 1 ? "" : "s"}`;

export function LogBook({ onClose, onDone }: { onClose(): void; onDone(): void }) {
  const [room, setRoom] = useState<Room | null>(null), [month, setMonth] = useState(monthStart(today())), [free, setFree] = useState<Record<string, boolean>>({});
  const [a, setA] = useState(""), [b, setB] = useState(""), [name, setName] = useState(""), [stays, setStays] = useState<Booking[]>([]), [moving, setMoving] = useState<Booking | null>(null), [asking, setAsking] = useState("");
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null), [busy, setBusy] = useState(false), [now, setNow] = useState(() => Date.now()), [find, setFind] = useState("");
  const box = useRef<HTMLDivElement>(null), end = shiftMonth(month, 2);

  const refresh = useCallback(async () => {
    const ids = myIds();
    const [nights, mine] = await Promise.all([loadNights(month, addDays(shiftMonth(month, 2), 31)), Promise.all(ids.map((id) => getJson<Booking>(`/api/bookings/${encodeURIComponent(id)}`).catch(() => null)))]);
    setFree((f) => ({ ...f, ...Object.fromEntries(nights.map((n) => [n.date, n.available])) })); setStays(mine.filter((x) => x !== null));
  }, [month]);
  useEffect(() => { getJson<Room>("/api/room").then(setRoom).catch((e) => setMsg({ bad: true, text: e.message })); box.current?.focus(); }, []);
  useEffect(() => { const go = () => refresh().catch((e) => setMsg({ bad: true, text: e.message })); void go(); const t = setInterval(() => void refresh().catch(() => {}), 5000); return () => clearInterval(t); }, [refresh]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  // On the window, because focus is lost whenever a pressed button disappears.
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);

  // While moving a stay, its own nights count as free.
  const isFree = useCallback((d: string) => (moving && d >= moving.checkIn && d < moving.checkOut) || free[d] !== false, [free, moving]);
  const nights = a && b ? nightsBetween(a, b) : 0;
  const taken = useMemo(() => { let n = 0; for (let i = 0; i < nights; i++) if (!isFree(addDays(a, i))) n++; return n; }, [a, nights, isFree]);
  const pick = (d: string) => { setMsg(null); if (!a || b || d <= a) { setA(d); setB(""); } else if (nightsBetween(a, d) > MAX) setMsg({ bad: true, text: `A stay can be at most ${MAX} nights.` }); else setB(d); };
  const clear = () => { setA(""); setB(""); setMoving(null); setAsking(""); };
  const run = async (work: () => Promise<string>) => { setBusy(true); setMsg(null); try { setMsg({ bad: false, text: await work() }); onDone(); } catch (e) { setMsg({ bad: true, text: (e as Error).message }); } finally { await refresh().catch(() => {}); setBusy(false); } };
  const create = (extra: { hold?: boolean; waitlist?: boolean }) => run(async () => {
    if (!name.trim()) throw new Error("Please write your name first.");
    const x = await getJson<Booking>("/api/bookings", "POST", { guestName: name, checkIn: a, checkOut: b, ...extra }); remember(x.id); clear();
    return x.status === "held" ? "Held for you. Confirm it under “Your stays” before the time runs out." : x.status === "waiting" ? "You are on the waiting list. If those nights come free, they are yours automatically." : `Booked. The lamp is lit for you from ${prettyDate(x.checkIn)}.`;
  });
  const refund = (x: Booking) => { if (x.status !== "confirmed") return x.status === "held" ? "Let this hold go?" : "Leave the waiting list?"; const d = nightsBetween(today(), x.checkIn), r = d >= 7 ? x.totalPrice : d >= 2 ? Math.floor(x.totalPrice / 2) : 0; return r ? `Cancel this stay? You get ${money(r)} back.` : "Cancel this stay? It is too late for a refund."; };
  const left = (x: Booking) => { const s = Math.max(0, Math.ceil((Date.parse(x.holdExpiresAt!) - now) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

  const calendar = (first: string) => {
    const lead = (new Date(first + "T00:00:00Z").getUTCDay() + 6) % 7, count = nightsBetween(first, shiftMonth(first, 1));
    return (
      <div className="month" key={first}>
        <h3>{new Date(first + "T00:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", month: "long", year: "numeric" })}</h3>
        <div className="days">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <b key={i}>{d}</b>)}
          {Array.from({ length: lead }, (_, i) => <span key={"x" + i} />)}
          {Array.from({ length: count }, (_, i) => {
            const d = addDays(first, i), ok = isFree(d), sel = d === a || d === b, inside = a && b && d > a && d < b;
            return <button key={d} disabled={d < today()} className={`${ok ? "" : "taken"} ${sel ? "sel" : ""} ${inside ? "in" : ""}`} aria-pressed={sel} aria-label={`${prettyDate(d)}, ${ok ? "free" : "taken"}`} onClick={() => pick(d)}>{i + 1}</button>;
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="book" role="dialog" aria-modal="true" aria-label="The log book" tabIndex={-1} ref={box}>
        <button className="x" onClick={onClose} aria-label="Close the log book">Close</button>
        <section className="page">
          <header><h2>{moving ? "Choose new nights" : "Stay a night"}</h2><p>{moving ? `Moving ${moving.guestName}’s stay. Your current nights are free for you to reuse.` : room ? `${money(room.pricePerNight)} a night. Check-out day is free for the next guest.` : " "}</p></header>
          <div className="nav"><button disabled={month <= monthStart(today())} onClick={() => setMonth(shiftMonth(month, -1))}>Earlier</button><span className="key"><i /> free <i className="t" /> taken</span><button onClick={() => setMonth(shiftMonth(month, 1))}>Later</button></div>
          <div className="months">{calendar(month)}{calendar(shiftMonth(month, 1))}</div>
          <p className="sum">{!a ? "Choose the day you arrive." : !b ? <>Arriving <strong>{prettyDate(a)}</strong>. Now choose the day you leave.</> : <><strong>{prettyDate(a)}</strong> to <strong>{prettyDate(b)}</strong>, {plural(nights)}, <strong>{room ? money(nights * room.pricePerNight) : ""}</strong></>}</p>
          {moving ? (
            <div className="acts"><button className="main" disabled={busy || !nights || taken > 0} onClick={() => run(async () => { const x = await getJson<Booking>(`/api/bookings/${moving.id}`, "PATCH", { checkIn: a, checkOut: b }); clear(); return `Moved. We expect you on ${prettyDate(x.checkIn)}. The new total is ${money(x.totalPrice)}.`; })}>{taken ? "Another guest has those nights" : "Move my stay"}</button><button onClick={clear}>Keep it as it is</button></div>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); if (nights && !busy) void create(taken ? { waitlist: true } : {}); }}>
              <label>Your name<input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
              {taken > 0 && <p className="note">{taken === nights ? "Those nights are" : `${taken} of these nights ${taken === 1 ? "is" : "are"}`} taken. Join the waiting list and the stay becomes yours if they come free.</p>}
              <div className="acts">{taken > 0 ? <button className="main" disabled={busy}>Join the waiting list</button> : <><button className="main" disabled={busy || !nights}>Book it</button><button type="button" disabled={busy || !nights} onClick={() => create({ hold: true })}>Hold it for now</button></>}</div>
            </form>
          )}
          {msg && <p className={`msg ${msg.bad ? "bad" : ""}`} role={msg.bad ? "alert" : "status"}>{msg.text}</p>}
        </section>
        <section className="page right">
          <header><h2>Your stays</h2><p>Made in this browser. Have a booking number from elsewhere? Look it up below.</p></header>
          <ul>
            {stays.length === 0 && <li className="none">Nothing written here yet.</li>}
            {stays.map((x) => (
              <li key={x.id} className={x.status}>
                <div className="row"><strong>{x.guestName}</strong><em>{STATUS[x.status]}{x.status === "held" && ` · ${left(x)}`}</em></div>
                <div>{prettyDate(x.checkIn)} to {prettyDate(x.checkOut)}</div><div className="row"><span>{plural(nightsBetween(x.checkIn, x.checkOut))}, {money(x.totalPrice)}</span>{x.status === "cancelled" && x.refundAmount > 0 && <span>{money(x.refundAmount)} refunded</span>}</div>
                <code>{x.id}</code>
                {asking === x.id ? <div className="acts ask"><span>{refund(x)}</span><button className="danger" disabled={busy} onClick={() => run(async () => { const y = await getJson<Booking>(`/api/bookings/${x.id}`, "DELETE"); clear(); return y.refundAmount ? `Cancelled. ${money(y.refundAmount)} is on its way back to you.` : "Cancelled."; })}>Yes, cancel</button><button onClick={() => setAsking("")}>No</button></div> : (
                  <div className="acts">{x.status === "held" && <button className="main" disabled={busy} onClick={() => run(async () => { await getJson(`/api/bookings/${x.id}/confirm`, "POST"); return "Confirmed. We will leave the light on."; })}>Confirm</button>}
                    {x.status === "confirmed" && <button disabled={busy} onClick={() => { setMoving(x); setA(""); setB(""); setMsg(null); setMonth(monthStart(x.checkIn > today() ? x.checkIn : today())); }}>Change dates</button>}
                    {(x.status === "held" || x.status === "confirmed" || x.status === "waiting") && <button disabled={busy} onClick={() => setAsking(x.id)}>{x.status === "held" ? "Release" : x.status === "waiting" ? "Leave the list" : "Cancel stay"}</button>}</div>)}
              </li>))}
          </ul>
          <form className="find" onSubmit={(e) => { e.preventDefault(); if (find.trim()) void run(async () => { const x = await getJson<Booking>(`/api/bookings/${encodeURIComponent(find.trim())}`); remember(x.id); setFind(""); return `Found ${x.guestName}’s stay.`; }); }}><label>Booking number<input value={find} onChange={(e) => setFind(e.target.value)} /></label><button disabled={busy}>Find</button></form>
        </section>
      </div>
    </div>
  );
}
