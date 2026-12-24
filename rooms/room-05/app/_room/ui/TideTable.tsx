"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, daysBetween, nightsBetween, utcDate } from "@/lib/dates";
import { moonName, moonPhase } from "@/lib/moon";
import { api, long, mine, money, plural, short, type Booking, type RoomInfo } from "./api";

const MAX_NIGHTS = 30;
const monthOf = (d: string) => `${d.slice(0, 7)}-01`;
const nextMonth = (m: string, n: number) => {
  const d = new Date(`${m}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};

function Moon({ date }: { date: string }) {
  const p = moonPhase(date), r = 7, k = Math.cos(p * 2 * Math.PI), waxing = p < 0.5;
  // The lit part is a half disc plus or minus half an ellipse.
  const path = `M0 ${-r}A${r} ${r} 0 0 ${waxing ? 1 : 0} 0 ${r}A${Math.abs(k) * r} ${r} 0 0 ${(k > 0) === waxing ? 0 : 1} 0 ${-r}Z`;
  return <svg className="moon" viewBox="-8 -8 16 16" aria-hidden="true"><circle r={r} className="moon-dark" /><path d={path} className="moon-lit" /></svg>;
}

interface Props {
  open: boolean;
  pickDate: { date: string } | null;
  onClose(): void;
  onChanged(): void;
  onSound(kind: "good" | "soft" | "bad" | "page"): void;
}

export default function TideTable({ open, pickDate, onClose, onChanged, onSound }: Props) {
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [today, setToday] = useState(() => utcDate(Date.now()));
  const [month, setMonth] = useState(() => monthOf(utcDate(Date.now())));
  const [nights, setNights] = useState<Record<string, boolean>>({});
  const [checkIn, setIn] = useState<string | null>(null);
  const [checkOut, setOut] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [stays, setStays] = useState<Booking[]>([]);
  const [moving, setMoving] = useState<Booking | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const [find, setFind] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const panel = useRef<HTMLElement>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const picked = useRef(false);

  const refresh = useCallback(async () => {
    const t = utcDate(Date.now());
    setToday(t);
    const from = month < t ? t : month, to = nextMonth(month, 1);
    // The month on show, plus the longest stay that could start in it.
    const [list, mineNow] = await Promise.all([
      api.nights(from, addDays(to, MAX_NIGHTS)),
      Promise.all(mine.read().map((id) => api.get(id).catch((e) => (e.status === 404 ? "gone" : null)))),
    ]);
    setNights((old) => ({ ...old, ...Object.fromEntries(list.map((n) => [n.date, n.available])) }));
    const ids = mine.read();
    if (mineNow.includes("gone")) mine.write(ids.filter((_, i) => mineNow[i] !== "gone"));
    setStays((old) => mineNow.map((b, i) => (b && b !== "gone" ? b : b === null ? old.find((o) => o.id === ids[i]) : null)).filter((b): b is Booking => !!b).reverse());
  }, [month]);

  useEffect(() => { api.room().then(setRoom).catch(() => undefined); }, []);
  useEffect(() => {
    if (!open) return;
    let stop = false;
    const go = () => refresh().catch((e) => { if (!stop) setNote({ bad: true, text: e.message }); });
    void go();
    const poll = setInterval(go, 4000), clock = setInterval(() => setNow(Date.now()), 500);
    return () => { stop = true; clearInterval(poll); clearInterval(clock); };
  }, [open, refresh]);
  useEffect(() => {
    if (open) { const t = setTimeout(() => panel.current?.focus({ preventScroll: true }), 60); return () => clearTimeout(t); }
  }, [open]);
  useEffect(() => {
    if (!pickDate) return;
    setMonth(monthOf(pickDate.date)); setIn(pickDate.date); setOut(addDays(pickDate.date, 1)); setMoving(null); setNote(null); picked.current = true;
    panel.current?.scrollTo({ top: 0 });
  }, [pickDate]);

  const own = useMemo(() => new Set(moving ? nightsBetween(moving.checkIn, moving.checkOut) : []), [moving]);
  const free = useCallback((d: string) => own.has(d) || nights[d] !== false, [nights, own]);
  const count = checkIn && checkOut ? daysBetween(checkIn, checkOut) : 0;
  const taken = checkIn && checkOut ? nightsBetween(checkIn, checkOut).filter((d) => !free(d)) : [];
  const total = count * (room?.pricePerNight ?? 0);

  const choose = (d: string) => {
    onSound("page"); setNote(null);
    // The first press picks a night; a later day extends the stay to it.
    if (picked.current && checkIn && d > checkIn && daysBetween(checkIn, d) <= MAX_NIGHTS) { setOut(d); picked.current = false; }
    else { setIn(d); setOut(addDays(d, 1)); picked.current = true; }
  };

  const act = async (work: () => Promise<Booking>, say: (b: Booking) => string) => {
    if (busy) return;
    setBusy(true); setNote(null);
    try {
      const b = await work();
      const ids = mine.read();
      if (!ids.includes(b.id)) mine.write([...ids, b.id]);
      setNote({ bad: false, text: say(b) }); setAsking(null);
      onSound(b.status === "confirmed" ? "good" : "soft");
      return b;
    } catch (e) {
      setNote({ bad: true, text: (e as Error).message }); onSound("bad");
    } finally {
      setBusy(false); onChanged(); await refresh().catch(() => undefined);
    }
  };

  const submit = async (mode: "book" | "hold" | "waitlist") => {
    if (!checkIn || !checkOut) return;
    if (!name.trim()) { setNote({ bad: true, text: "Please write your name on the line first." }); nameBox.current?.focus(); return; }
    const b = await act(() => api.book({ guestName: name, checkIn, checkOut, ...(mode === "book" ? {} : { [mode]: true }) }), (r) =>
      r.status === "confirmed" ? `Booked. We will keep the sea warm for you from ${short(r.checkIn)}. Your reference is ${r.id}.`
        : r.status === "held" ? "Held for you. Confirm it below before the time runs out."
          : "You are on the waiting list. If the nights come free, they become yours automatically.");
    if (b) { setIn(null); setOut(null); picked.current = false; }
  };

  const startMove = (b: Booking) => { setMoving(b); setMonth(monthOf(b.checkIn < today ? today : b.checkIn)); setIn(b.checkIn); setOut(b.checkOut); picked.current = false; setNote(null); panel.current?.scrollTo({ top: 0, behavior: "smooth" }); };
  const stopMove = () => { setMoving(null); setIn(null); setOut(null); picked.current = false; };
  const doMove = async () => {
    if (!moving || !checkIn || !checkOut) return;
    if (await act(() => api.move(moving.id, checkIn, checkOut), (b) => `Moved to ${short(b.checkIn)} – ${short(b.checkOut)}. The new total is ${money(b.totalPrice)}.`)) stopMove();
  };
  const lookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = find.trim().toUpperCase();
    if (id && (await act(() => api.get(id), (b) => `Found it: ${b.guestName}, ${short(b.checkIn)} – ${short(b.checkOut)}.`))) setFind("");
  };

  const refund = (b: Booking) => {
    if (b.status !== "confirmed") return "Nothing was charged.";
    const d = daysBetween(today, b.checkIn);
    return d >= 7 ? `You get all of it back: ${money(b.totalPrice)}.` : d >= 2 ? `It is less than 7 days away, so you get half back: ${money(Math.floor(b.totalPrice / 2))}.` : "It is less than 2 days away, so there is no refund.";
  };
  const left = (iso: string) => { const s = Math.max(0, Math.ceil((Date.parse(iso) - now) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

  const lead = (new Date(`${month}T00:00:00Z`).getUTCDay() + 6) % 7;
  const days = nightsBetween(month, nextMonth(month, 1));

  return (
    <aside ref={panel} className={`table ${open ? "is-open" : ""}`} aria-label="Tide table: book this room" aria-hidden={!open} inert={!open} tabIndex={-1}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); if (moving) stopMove(); else onClose(); } }}>
      <header>
        <div>
          <h2>Tide Table</h2>
          <p>Room 05, Low Tide{room ? <> · <b>{money(room.pricePerNight)}</b> a night</> : null}</p>
        </div>
        <button className="plain" onClick={onClose}>Close</button>
      </header>

      {moving && <div className="moving"><span>Moving {moving.guestName}&rsquo;s stay of {short(moving.checkIn)} – {short(moving.checkOut)}. Pick the new dates.</span><button className="plain" onClick={stopMove}>Keep as it is</button></div>}

      <div className="month">
        <button className="plain" disabled={month <= monthOf(today)} onClick={() => { setMonth(nextMonth(month, -1)); onSound("page"); }} aria-label="Earlier month">←</button>
        <h3 aria-live="polite">{new Date(`${month}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</h3>
        <button className="plain" onClick={() => { setMonth(nextMonth(month, 1)); onSound("page"); }} aria-label="Later month">→</button>
      </div>
      <div className="days" role="group" aria-label="Nights">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d} className="dow" aria-hidden="true">{d}</span>)}
        {days.map((d, i) => {
          const past = d < today, ok = free(d), inside = !!checkIn && !!checkOut && d >= checkIn && d < checkOut, end = d === checkOut;
          return (
            <button key={d} disabled={past} style={i === 0 ? { gridColumnStart: lead + 1 } : undefined} onClick={() => choose(d)} aria-pressed={inside}
              className={`day ${past ? "past" : ok ? "" : "flooded"} ${inside ? "inside" : ""} ${d === checkIn ? "first" : ""} ${end ? "end" : ""}`}
              aria-label={`${long(d)}, ${past ? "past" : ok ? "free" : "taken"}, ${moonName(moonPhase(d)).toLowerCase()}${end ? ", check-out day" : ""}`} title={`${moonName(moonPhase(d))}${past ? "" : ok ? ", free" : ", taken"}`}>
              <span className="num">{Number(d.slice(8))}</span>
              <Moon date={d} />
              {!past && !ok && <svg className="wave" viewBox="0 0 40 24" preserveAspectRatio="none" aria-hidden="true"><path d="M0 5Q5 0 10 5T20 5T30 5T40 5V24H0Z" /></svg>}
            </button>
          );
        })}
      </div>
      <p className="legend"><i className="key" /> free <i className="key flooded" /> under water (taken) <i className="key inside" /> your nights</p>

      <section className="stay">
        {count > 0 && checkIn && checkOut ? (
          <>
            <dl>
              <div><dt>Check in</dt><dd>{short(checkIn)}</dd></div>
              <div><dt>Check out</dt><dd>{short(checkOut)}</dd></div>
              <div><dt>{plural(count, "night")}</dt><dd>{money(total)}</dd></div>
            </dl>
            {taken.length > 0 && <p className="hint">{taken.length === count ? (count === 1 ? "That night is taken." : "Those nights are taken.") : `${taken.length} of these nights ${taken.length === 1 ? "is" : "are"} taken: ${taken.slice(0, 3).map(short).join(", ")}${taken.length > 3 ? "…" : ""}.`} {moving ? "Pick other dates." : "Join the waiting list and the stay becomes yours, in order, as soon as every night is free."}</p>}
            {moving ? (
              <div className="row"><button className="go" disabled={busy || taken.length > 0 || (checkIn === moving.checkIn && checkOut === moving.checkOut)} onClick={doMove}>Move the stay</button></div>
            ) : (
              <form onSubmit={(e) => { e.preventDefault(); void submit(taken.length ? "waitlist" : "book"); }}>
                <label>Guest name<input ref={nameBox} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="name" /></label>
                <div className="row">
                  {taken.length ? <button className="go" disabled={busy}>Join the waiting list</button> : (
                    <><button className="go" disabled={busy}>Book now</button><button type="button" disabled={busy} onClick={() => submit("hold")}>Hold for now</button></>
                  )}
                </div>
              </form>
            )}
          </>
        ) : <p className="hint">Pick your first night, then the day you leave.</p>}
        <div role="status" aria-live="polite">{note && <p className={note.bad ? "note bad" : "note"}>{note.text}</p>}</div>
      </section>

      <section className="mine">
        <h3>Your stays</h3>
        {stays.length === 0 && <p className="hint">Nothing yet. Stays you make here are kept in this list.</p>}
        <ul>
          {stays.map((b) => (
            <li key={b.id} className={b.status}>
              <div className="line"><b>{short(b.checkIn)} – {short(b.checkOut)}</b><span className="status">{b.status === "held" && b.holdExpiresAt ? `held, ${left(b.holdExpiresAt)} left` : b.status === "waiting" ? "on the waiting list" : b.status}</span></div>
              <div className="line small"><span>{b.guestName} · {money(b.totalPrice)}{b.status === "cancelled" && b.refundAmount ? ` · ${money(b.refundAmount)} refunded` : ""}</span><code>{b.id}</code></div>
              {asking === b.id ? (
                <div className="ask"><p>{b.status === "waiting" ? "Leave the waiting list?" : b.status === "held" ? "Let this hold go?" : "Cancel this stay?"} {refund(b)}</p>
                  <div className="row"><button className="danger" disabled={busy} onClick={() => act(() => api.cancel(b.id), (r) => (r.refundAmount ? `Cancelled. ${money(r.refundAmount)} is on its way back to you.` : "Cancelled."))}>{b.status === "waiting" ? "Leave the list" : b.status === "held" ? "Let it go" : "Cancel the stay"}</button><button onClick={() => setAsking(null)}>Keep it</button></div></div>
              ) : (b.status === "held" || b.status === "confirmed" || b.status === "waiting") && (
                <div className="row">
                  {b.status === "held" && <button className="go" disabled={busy} onClick={() => act(() => api.confirm(b.id), () => "Confirmed. The room is yours.")}>Confirm</button>}
                  {b.status === "confirmed" && <button disabled={busy} onClick={() => startMove(b)}>Change dates</button>}
                  <button disabled={busy} onClick={() => setAsking(b.id)}>{b.status === "waiting" ? "Leave the list" : b.status === "held" ? "Let it go" : "Cancel"}</button>
                </div>
              )}
            </li>
          ))}
        </ul>
        <form className="find" onSubmit={lookup}><label>Booked elsewhere? Enter your reference<input value={find} onChange={(e) => setFind(e.target.value)} placeholder="TIDE-XXXX-XXXX-XXXX" spellCheck={false} /></label><button disabled={busy || !find.trim()}>Find</button></form>
      </section>
      <p className="terms">Full refund up to 7 days before check-in, half up to 2 days before, none after that. Days are counted in UTC.</p>
    </aside>
  );
}
