"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, api, type Booking, money, nice, type Night, nightsBetween, RequestError, savedStays, saveStay, today } from "@/lib/client";

const MAX = 30;
const STATUS: Record<Booking["status"], string> = {
  held: "On hold", confirmed: "Confirmed", waiting: "Waiting list", cancelled: "Cancelled", expired: "Hold ran out",
};
const plural = (n: number) => `${n} ${n === 1 ? "night" : "nights"}`;
const range = (b: { checkIn: string; checkOut: string }) => `${nice(b.checkIn)} to ${nice(b.checkOut)}`;
const refund = (b: Booking) => {
  const d = nightsBetween(today(), b.checkIn);
  return d >= 7 ? b.totalPrice : d >= 2 ? Math.floor(b.totalPrice / 2) : 0;
};

interface Props {
  room: { name: string; pricePerNight: number };
  onClose(): void;
  onChange(): void;
}

export function GuestBook({ room, onClose, onChange }: Props) {
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [nights, setNights] = useState<Map<string, boolean>>(new Map());
  const [stays, setStays] = useState<Booking[]>([]);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [moving, setMoving] = useState<Booking | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [reference, setReference] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const dialog = useRef<HTMLDivElement>(null);

  const first = `${month}-01`;
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const cells = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(first, i - lead)), [first, lead]);

  const reload = useCallback(async () => {
    const mine = savedStays();
    try {
      // A selection can run on past the visible month, so look a little further ahead.
      const [n, all] = await Promise.all([api.availability(addDays(first, -31), addDays(first, 42 + MAX)), mine.length ? api.bookings() : []]);
      setNights((old) => new Map([...old, ...n.map((x: Night) => [x.date, x.available] as const)]));
      setStays(all.filter((b) => mine.includes(b.id)).reverse());
    } catch (e) {
      setNote({ text: (e as Error).message, bad: true });
    }
  }, [first]);

  useEffect(() => {
    // The subscription to the server's state: once now, then every few seconds.
    const run = setTimeout(reload, 0), every = setInterval(reload, 6000);
    return () => { clearTimeout(run); clearInterval(every); };
  }, [reload]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    dialog.current?.focus();
    return () => clearInterval(t);
  }, []);
  const due = stays.some((s) => s.status === "held" && Date.parse(s.holdExpiresAt!) <= now);
  useEffect(() => {
    if (due) void reload().then(onChange);
  }, [due, reload, onChange]);

  const act = async (work: () => Promise<string>) => {
    setBusy(true);
    setNote(null);
    try {
      setNote({ text: await work() });
    } catch (e) {
      setNote({ text: (e as RequestError).message, bad: true });
    }
    await reload();
    onChange();
    setAsking(null);
    setBusy(false);
  };

  const free = (d: string) => nights.get(d) !== false || (!!moving && d >= moving.checkIn && d < moving.checkOut);
  const count = from && to ? nightsBetween(from, to) : 0;
  const taken = from && to ? Array.from({ length: count }, (_, i) => addDays(from, i)).filter((d) => !free(d)) : [];

  const pick = (d: string) => {
    setNote(null);
    if (!from || to || d <= from) {
      setFrom(d);
      setTo(null);
    } else if (nightsBetween(from, d) > MAX) setNote({ text: `A stay can be at most ${MAX} nights long.`, bad: true });
    else setTo(d);
  };
  const clear = () => {
    setFrom(null);
    setTo(null);
    setMoving(null);
  };
  const book = (extra: { hold?: boolean; waitlist?: boolean }) => {
    if (!name.trim()) {
      setNote({ text: "Please write your name first.", bad: true });
      return;
    }
    void act(async () => {
      const b = await api.book({ guestName: name, checkIn: from!, checkOut: to!, ...extra });
      saveStay(b.id);
      clear();
      if (b.status === "held") return `The room is held for you. Confirm it before ${new Date(b.holdExpiresAt!).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}.`;
      if (b.status === "waiting") return "You are on the waiting list. If the nights become free, they are yours at once.";
      return `Booked. We look forward to seeing you on ${nice(b.checkIn)}.`;
    });
  };

  const clock = (b: Booking) => {
    const s = Math.max(0, Math.ceil((Date.parse(b.holdExpiresAt!) - now) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  const shift = (n: number) => {
    const [y, m] = month.split("-").map(Number);
    setMonth(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7));
  };

  return (
    <div className="desk" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="book" role="dialog" aria-modal="true" aria-label="Guest book" tabIndex={-1} ref={dialog}>
        <button className="close" onClick={onClose} aria-label="Close the guest book">
          ✕
        </button>

        <div className="page left">
          <header>
            <h2>{moving ? "Choose new dates" : "The guest book"}</h2>
            <p>{moving ? `for ${moving.guestName}, now ${range(moving)}` : `${room.name}, ${money(room.pricePerNight)} a night`}</p>
          </header>
          <div className="month">
            <button onClick={() => shift(-1)} disabled={month <= today().slice(0, 7)} aria-label="Previous month">‹</button>
            <h3 aria-live="polite">{nice(first, { month: "long", year: "numeric" })}</h3>
            <button onClick={() => shift(1)} aria-label="Next month">›</button>
          </div>
          <div className="days">
            {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => <span key={d}>{d}</span>)}
            {cells.map((d) => {
              if (d.slice(0, 7) !== month) return <i key={d} />;
              const past = d < today(), full = !free(d);
              const cls = [
                full && !past && "full", d === from && "from", d === to && "to", from && to && d > from && d < to && "in", d === today() && "today",
              ].filter(Boolean).join(" ");
              return (
                <button key={d} className={cls} disabled={past} onClick={() => pick(d)} aria-pressed={d === from || d === to}
                  aria-label={`${nice(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}, ${full ? "taken" : "free"}`}>
                  {Number(d.slice(8))}
                </button>
              );
            })}
          </div>
          <p className="legend"><b /> free <b className="full" /> taken <b className="in" /> your stay</p>
          <p className="legend">The day you leave is free for the next guest.</p>
        </div>

        <div className="page right">
          <section>
            <h2>{moving ? "The change" : "Your stay"}</h2>
            <dl>
              <div><dt>Arrive</dt><dd>{from ? nice(from) : "choose a day"}</dd></div>
              <div><dt>Leave</dt><dd>{to ? nice(to) : from ? "choose a later day" : "–"}</dd></div>
              <div><dt>{count ? plural(count) : "Nights"}</dt><dd>{count ? money(count * room.pricePerNight) : "–"}</dd></div>
            </dl>
            {!moving && (
              <label>
                Name
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} autoComplete="name" placeholder="Ada Lovelace" />
              </label>
            )}
            {taken.length > 0 && <p className="warn">{taken.length === count ? "These nights are taken." : `${plural(taken.length)} of this stay ${taken.length === 1 ? "is" : "are"} taken.`}{moving ? " Choose other dates." : " Join the waiting list, or choose other dates."}</p>}
            <div className="row">
              {moving ? (
                <>
                  <button className="ink" disabled={busy || !count || !!taken.length} onClick={() => act(async () => {
                    const b = await api.move(moving.id, from!, to!);
                    clear();
                    return `Moved. You now stay ${range(b)}, ${money(b.totalPrice)}.`;
                  })}>Move my stay</button>
                  <button disabled={busy} onClick={clear}>Keep it as it is</button>
                </>
              ) : taken.length ? (
                <button className="ink" disabled={busy} onClick={() => book({ waitlist: true })}>Join the waiting list</button>
              ) : (
                <>
                  <button className="ink" disabled={busy || !count} onClick={() => book({})}>Book it</button>
                  <button disabled={busy || !count} onClick={() => book({ hold: true })}>Hold it for now</button>
                </>
              )}
            </div>
            <p className={`note ${note?.bad ? "bad" : ""}`} role="status">{note?.text}</p>
          </section>

          <section className="stays">
            <h2>Your bookings</h2>
            {stays.length === 0 && <p className="empty">Nothing here yet. Stays you book in this browser appear here.</p>}
            <ul>
              {stays.map((b) => (
                <li key={b.id} className={b.status}>
                  <p>
                    <strong>{b.guestName}</strong>
                    <em>{STATUS[b.status]}{b.status === "held" && `, ${clock(b)} left`}</em>
                  </p>
                  <p>
                    <span>{range(b)}, {plural(nightsBetween(b.checkIn, b.checkOut))}</span>
                    <span>{b.status === "cancelled" && b.refundAmount ? `${money(b.refundAmount)} refunded` : money(b.totalPrice)}</span>
                  </p>
                  <p className="ref">Reference <code>{b.id}</code></p>
                  {asking === b.id ? (
                    <div className="row">
                      <span>{b.status !== "confirmed" ? "Give this up?" : refund(b) ? `You get ${money(refund(b))} back.` : "This close to arrival there is no refund."}</span>
                      <button className="ink" disabled={busy} onClick={() => act(async () => {
                        const c = await api.cancel(b.id);
                        return c.refundAmount ? `Cancelled. ${money(c.refundAmount)} is on its way back to you.` : "Cancelled.";
                      })}>Yes, cancel</button>
                      <button onClick={() => setAsking(null)}>Keep it</button>
                    </div>
                  ) : ["held", "confirmed", "waiting"].includes(b.status) && (
                    <div className="row">
                      {b.status === "held" && <button className="ink" disabled={busy} onClick={() => act(async () => { await api.confirm(b.id); return "Confirmed. The room is yours."; })}>Confirm</button>}
                      {b.status === "confirmed" && <button disabled={busy} onClick={() => { setMoving(b); setFrom(null); setTo(null); setNote(null); setMonth((b.checkIn < today() ? today() : b.checkIn).slice(0, 7)); }}>Change dates</button>}
                      <button disabled={busy} onClick={() => setAsking(b.id)}>{b.status === "waiting" ? "Leave the list" : "Cancel"}</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <form className="find" onSubmit={(e) => {
              e.preventDefault();
              const id = reference.trim();
              if (id) void act(async () => { const b = await api.booking(id); saveStay(b.id); setReference(""); return `Found the booking for ${b.guestName}.`; });
            }}>
              <label>Booked elsewhere?<input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Booking reference" /></label>
              <button disabled={busy || !reference.trim()}>Find</button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
