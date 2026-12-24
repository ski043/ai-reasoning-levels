"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { type Month, daysUntil, longDate, money, monthEnd, monthOf, monthStart, nightsOf, shift, span } from "../lib/client/calendar.ts";
import { type Desk, type DeskState, Refusal } from "../lib/client/desk.ts";
import { refundFor } from "../lib/shared/refund.ts";
import { MAX_NAME_LENGTH, MAX_NIGHTS } from "../lib/shared/room.ts";
import type { Booking } from "../lib/shared/types.ts";
import { Calendar, type Range } from "./Calendar.tsx";

export type Noise = "page" | "pen" | "bell" | "no";

type Props = {
  desk: Desk;
  state: DeskState;
  holdSeconds: number;
  onClose: () => void;
  onNoise: (noise: Noise) => void;
};

/**
 * `at` is the stay a note belongs to. Without it the note stands at the top of the page.
 * `when` is the status it speaks of: once that has changed, the note is out of date.
 */
type Note = { kind: "good" | "bad"; text: string; at?: string; when?: Booking["status"]; conflict?: boolean };

/** What the keeper wrote on the page below the calendar. */
const LOG = ["7 Nov 1911. Sank at four bells. Lamp lit.", "8 Nov. Still down. Lamp lit.", "9 Nov. Found the cat. Lamp lit."];

function Line({ note }: { note: Note }) {
  return <p className={`note ${note.kind}`} role={note.kind === "bad" ? "alert" : "status"}>{note.text}</p>;
}

const nightsText = (n: number) => `${n} ${n === 1 ? "night" : "nights"}`;
const lasting = (seconds: number) => {
  if (seconds < 120) return `${Math.round(seconds)} seconds`;
  if (seconds < 7200) return `${Math.round(seconds / 60)} minutes`;
  return `${Math.round(seconds / 3600)} hours`;
};

/** The time that is left, by the clock of the hotel. */
function Left({ until, now }: { until: string; now: () => number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.ceil((Date.parse(until) - now()) / 1000));
  const h = Math.floor(s / 3600);
  return <span className="remaining" role="timer">{h > 0 ? `${h}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}` : Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</span>;
}

/** The number of a stay, with a button that copies it. */
function Reference({ id }: { id: string }) {
  const code = useRef<HTMLElement>(null);
  const [label, setLabel] = useState("copy");
  const copy = async () => {
    if (code.current) getSelection()?.selectAllChildren(code.current);
    // The old command comes first: it also works inside the frame of another page, where the new one is closed.
    const done = document.execCommand("copy") || (await navigator.clipboard?.writeText(id).then(() => true, () => false));
    setLabel(done ? "copied" : "selected, now copy it with the keyboard");
  };
  return (
    <p className="reference">
      <span>Reference</span> <code ref={code}>{id}</code>
      <button type="button" onClick={copy}>{label}</button>
    </p>
  );
}

function Entry({ stay, today, now, busy, note, onConfirm, onMove, onCancel, onForget }: {
  stay: Booking;
  today: string;
  now: () => number;
  busy: boolean;
  note: Note | null;
  onConfirm: () => void;
  onMove: () => void;
  onCancel: () => void;
  onForget: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const n = nightsOf(stay.checkIn, stay.checkOut).length;
  const ahead = daysUntil(today, stay.checkIn);
  const back = refundFor(stay.totalPrice, ahead);
  const over = stay.checkOut <= today;
  const open = stay.status === "held" || stay.status === "confirmed" || stay.status === "waiting";
  const mark = over && stay.status === "confirmed" ? "Slept here" : { held: "On hold", confirmed: "Booked", waiting: "Waiting", cancelled: "Cancelled", expired: "Ran out" }[stay.status];
  return (
    <li className="entry" data-stay={stay.id} data-status={stay.status} data-fresh={note?.kind === "good" || undefined} tabIndex={-1}>
      <div className="entry-head">
        <p className="hand">{stay.guestName}</p>
        <span className="stamp">{mark}</span>
      </div>
      <p>{span(stay.checkIn, stay.checkOut)}</p>
      <p className="quiet">{nightsText(n)}, {money(stay.totalPrice)}</p>
      {note && <Line note={note} />}
      {stay.status === "held" && stay.holdExpiresAt && <p>Kept for you for another <Left until={stay.holdExpiresAt} now={now} />, as long as the candle on the desk burns.</p>}
      {stay.status === "waiting" && <p>{stay.checkIn < today ? "The day of arrival has passed. This place will not be served any more." : "Some of these nights are taken. When they come free, whoever has waited longest gets them, without having to ask again."}</p>}
      {stay.status === "cancelled" && <p>{stay.refundAmount > 0 ? `${money(stay.refundAmount)} goes back to you.` : "Nothing was paid back."}</p>}
      {stay.status === "expired" && <p>The candle went out before this stay was confirmed. The nights are free for others.</p>}
      {asking ? (
        <div className="asking" role="group" aria-label="Cancel this stay?">
          <p>
            {stay.status === "confirmed"
              ? back === stay.totalPrice
                ? `Arrival is ${ahead} days away, so you get all of it back: ${money(back)}.`
                : back > 0
                  ? `Arrival is ${ahead} days away, so you get half of it back: ${money(back)}.`
                  : `Arrival is ${ahead <= 0 ? "today or past" : "tomorrow"}, so nothing is paid back.`
              : stay.status === "held"
                ? "The nights will be free for others at once."
                : "You will lose your place in the line."}
          </p>
          <button type="button" className="ink red" disabled={busy} onClick={() => { setAsking(false); onCancel(); }}>{stay.status === "waiting" ? "Leave the waiting list" : stay.status === "held" ? "Let it go" : "Cancel the stay"}</button>
          <button type="button" className="ink" autoFocus onClick={() => setAsking(false)}>Keep it</button>
        </div>
      ) : (
        <div className="deeds">
          {stay.status === "held" && <button type="button" className="ink strong" disabled={busy} onClick={onConfirm}>Confirm the stay</button>}
          {stay.status === "confirmed" && !over && <button type="button" className="ink" disabled={busy} onClick={onMove}>Change dates</button>}
          {open && !over && <button type="button" className="ink" disabled={busy} onClick={() => setAsking(true)}>{stay.status === "waiting" ? "Leave the waiting list" : stay.status === "held" ? "Let it go" : "Cancel"}</button>}
          {(!open || over) && <button type="button" className="ink" onClick={onForget}>Take it off this page</button>}
        </div>
      )}
      <Reference id={stay.id} />
    </li>
  );
}

/** The open logbook: the calendar on the left page, the guest's business on the right. */
export function Logbook({ desk, state, holdSeconds, onClose, onNoise }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const today = desk.today();
  const [tab, setTab] = useState<"book" | "stays">("book");
  const [month, setMonth] = useState<Month>(() => monthOf(today));
  const [range, setRange] = useState<Range>({ from: null, to: null });
  const [moving, setMoving] = useState<Booking | null>(null);
  const [name, setName] = useState(() => state.stays[0]?.guestName ?? "");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [reference, setReference] = useState("");
  const nameField = useRef<HTMLInputElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const { nights, stays, room } = state;

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  // The nights of the page that is open, and of the next one.
  useEffect(() => { void desk.show(monthStart(month), monthEnd(shift(month, 1))); }, [desk, month]);
  useEffect(() => { right.current?.scrollTo({ top: 0 }); }, [tab, moving]);
  useEffect(() => {
    if (!note?.at) return;
    const entry = right.current?.querySelector<HTMLElement>(`[data-stay="${note.at}"]`);
    entry?.scrollIntoView({ block: "nearest" });
    entry?.focus({ preventScroll: true });
  }, [note]);
  // Buttons come and go. Whoever uses the keyboard should not have to start from the top each time.
  useEffect(() => {
    if (!dialog.current?.contains(document.activeElement)) right.current?.focus({ preventScroll: true });
  });

  const own = useMemo(() => {
    const map = new Map<string, "confirmed" | "held">();
    for (const s of stays) if (s.status === "confirmed" || s.status === "held") for (const n of nightsOf(s.checkIn, s.checkOut)) map.set(n, s.status);
    return map;
  }, [stays]);
  const old = useMemo(() => (moving ? new Set(nightsOf(moving.checkIn, moving.checkOut)) : null), [moving]);
  const chosen = range.from && range.to ? nightsOf(range.from, range.to) : [];
  const taken = chosen.filter((n) => nights[n] === false && !old?.has(n));
  const yours = taken.length > 0 && taken.every((n) => own.has(n));
  const price = room ? chosen.length * room.pricePerNight : 0;

  const pick = (date: string) => {
    setNote(null);
    onNoise("page");
    if (!range.from || range.to || date <= range.from) {
      setRange({ from: date, to: null });
      return;
    }
    if (daysUntil(range.from, date) > MAX_NIGHTS) {
      setNote({ kind: "bad", text: `A stay can be at most ${MAX_NIGHTS} nights. Please choose an earlier day of departure.` });
      onNoise("no");
      return;
    }
    setRange({ from: range.from, to: date });
  };

  const run = async (work: () => Promise<Note | null>, at?: string) => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      const said = await work();
      setNote(said);
    } catch (e) {
      setNote({ kind: "bad", text: e instanceof Refusal ? e.message : "Something went wrong on our side. Please look at your stays before you try again.", at, conflict: e instanceof Refusal && e.status === 409 });
      onNoise("no");
    } finally {
      setBusy(false);
    }
  };

  const enter = (how: "book" | "hold" | "wait") => {
    const guestName = name.trim();
    const { from, to } = range;
    if (!from || !to) return;
    if (!guestName) {
      setNote({ kind: "bad", text: "Please write your name in the log." });
      onNoise("no");
      nameField.current?.focus();
      return;
    }
    void run(async () => {
      const stay = await desk.book({ guestName, checkIn: from, checkOut: to, ...(how === "hold" ? { hold: true } : how === "wait" ? { waitlist: true } : {}) });
      setRange({ from: null, to: null });
      setTab("stays");
      onNoise("pen");
      if (stay.status === "confirmed") onNoise("bell");
      return {
        kind: "good",
        at: stay.id,
        when: stay.status,
        text: stay.status === "held"
          ? "These nights are yours for now. Confirm the stay to keep them."
          : stay.status === "waiting"
            ? "You are on the waiting list."
            : how === "wait"
              ? "The nights were free after all. Your stay is booked."
              : "Your stay is booked. We leave the light on.",
      };
    });
  };

  const move = () => {
    const { from, to } = range;
    if (!moving || !from || !to) return;
    void run(async () => {
      const stay = await desk.move(moving.id, from, to);
      setMoving(null);
      setRange({ from: null, to: null });
      onNoise("pen");
      return { kind: "good", at: stay.id, when: "confirmed", text: `Your stay has moved to ${span(stay.checkIn, stay.checkOut)}. The price is now ${money(stay.totalPrice)}.` };
    });
  };

  const startMoving = (stay: Booking) => {
    setMoving(stay);
    setNote(null);
    setRange({ from: null, to: null });
    setMonth(monthOf(stay.checkIn < today ? today : stay.checkIn));
    onNoise("page");
    dialog.current?.querySelector<HTMLElement>('.calendar td button[tabindex="0"]')?.focus({ preventScroll: true });
  };

  const open = (which: "book" | "stays") => {
    if (which === tab && !moving) return;
    setTab(which);
    setMoving(null);
    setNote(null);
    setRange({ from: null, to: null });
    onNoise("page");
  };

  const summary = (
    <dl className="dates">
      <div><dt>Arrival</dt><dd>{range.from ? longDate(range.from) : <em>choose a day</em>}</dd></div>
      <div><dt>Departure</dt><dd>{range.to ? longDate(range.to) : <em>{range.from ? "now the day you leave" : "then the day you leave"}</em>}</dd></div>
    </dl>
  );
  // Stays to come first, in the order of arrival. What is over follows, newest first.
  const isOpen = (s: Booking) => (s.status === "held" || s.status === "confirmed" || s.status === "waiting") && s.checkOut > today;
  const coming = stays.filter(isOpen).sort((a, b) => (a.checkIn < b.checkIn ? -1 : a.checkIn > b.checkIn ? 1 : 0));
  const entries = [...coming, ...stays.filter((s) => !isOpen(s))];
  // Somebody took the nights at the last moment. The page says so itself as soon as it knows which ones.
  const quicker = !!note?.conflict && !note.at && taken.length > 0;
  const line = note && !quicker && !(tab === "stays" && !moving && entries.some((s) => s.id === note.at)) && <Line note={note} />;

  return (
    <dialog ref={dialog} className="logbook" aria-label="Logbook of the Vesper Rock" onCancel={(e) => { e.preventDefault(); onClose(); }} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="book">
        <button type="button" className="shut" onClick={onClose} aria-label="Close the logbook">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 5 L19 19 M19 5 L5 19" stroke="currentColor" strokeWidth="1.6" fill="none" /></svg>
        </button>
        <section className="leaf left" aria-label="Calendar">
          <Calendar month={month} today={today} nights={nights} own={own} moving={old} range={range} onMonth={(m) => { setMonth(m); onNoise("page"); }} onPick={pick} />
          <ul className="legend">
            <li><i data-state="free" />Free</li>
            <li><i data-state="taken" />Taken</li>
            <li><i data-state="confirmed" />Yours</li>
          </ul>
          <p className="small">The hotel keeps Greenwich time. You can arrive on the day somebody else leaves.</p>
          <div className="log" aria-hidden="true">{LOG.map((l) => <p key={l} className="hand">{l}</p>)}</div>
        </section>
        <section className="leaf right">
          <div className="tabs" role="tablist" aria-label="Pages">
            <button type="button" role="tab" id="tab-book" aria-controls="page" aria-selected={tab === "book" && !moving} onClick={() => open("book")}>Book a stay</button>
            <button type="button" role="tab" id="tab-stays" aria-controls="page" aria-selected={tab === "stays" || !!moving} onClick={() => open("stays")}>Your stays{coming.length > 0 && <span className="count">{coming.length}</span>}</button>
          </div>
          <div className="page" id="page" role="tabpanel" tabIndex={-1} aria-labelledby={tab === "book" && !moving ? "tab-book" : "tab-stays"} ref={right}>
            {!state.reachable && <p className="note bad" role="alert">The hotel does not answer at the moment. We keep trying.</p>}
            {moving ? (
              <>
                <h2>Change the dates</h2>
                <p><span className="hand">{moving.guestName}</span> stays {span(moving.checkIn, moving.checkOut)} for {money(moving.totalPrice)}. Choose the new days in the calendar.</p>
                {summary}
                {chosen.length > 0 && room && <p className="sum"><span>{nightsText(chosen.length)} at {money(room.pricePerNight)}</span><b>{money(price)}</b></p>}
                {taken.length > 0 && <p className="note bad">Not possible: {taken.length === 1 ? `the night of ${longDate(taken[0], false)} is taken` : `${taken.length} of these nights are taken`}.</p>}
                {line}
                <div className="deeds">
                  <button type="button" className="ink strong" disabled={busy || !range.to || taken.length > 0} onClick={move}>Move the stay</button>
                  <button type="button" className="ink" onClick={() => { setMoving(null); setNote(null); setRange({ from: null, to: null }); }}>Leave it as it is</button>
                </div>
              </>
            ) : tab === "book" ? (
              <form onSubmit={(e) => { e.preventDefault(); enter(taken.length ? "wait" : "book"); }}>
                <h2>{room?.name ?? "The Drowned Light"}</h2>
                <p className="quiet">{room ? `${money(room.pricePerNight)} a night, for the whole lighthouse.` : "One moment, the page is being opened."}</p>
                {summary}
                <label className="name">
                  <span>Name</span>
                  <input ref={nameField} type="text" value={name} onChange={(e) => setName([...e.target.value].slice(0, MAX_NAME_LENGTH).join(""))} autoComplete="name" spellCheck={false} placeholder="Write it here" />
                </label>
                {chosen.length > 0 && room && <p className="sum"><span>{nightsText(chosen.length)} at {money(room.pricePerNight)}</span><b>{money(price)}</b></p>}
                {taken.length > 0 && (
                  <p className={quicker ? "note bad" : "note"} role={quicker ? "alert" : undefined}>
                    {quicker && "Somebody was quicker. "}
                    {taken.length === 1 ? `The night of ${longDate(taken[0], false)} is ` : taken.length === chosen.length ? "These nights are " : `${taken.length} of these nights are `}
                    {yours
                      ? `yours already. ${taken.length < chosen.length ? "To stay longer, change the dates of that stay. " : ""}If you are asking for somebody else, put their name on the waiting list, and the stay is booked for them as soon as all its nights are free.`
                      : "taken. Put your name on the waiting list, and the stay is booked for you as soon as all its nights are free."}
                  </p>
                )}
                {line}
                <div className="deeds">
                  {taken.length > 0 ? (
                    <>
                      <button type="submit" className="ink strong" disabled={busy}>Join the waiting list</button>
                      {yours && <button type="button" className="ink" onClick={() => open("stays")}>Go to your stays</button>}
                    </>
                  ) : (
                    <>
                      <button type="submit" className="ink strong" disabled={busy || !range.to}>Book the stay</button>
                      <button type="button" className="ink" disabled={busy || !range.to} onClick={() => enter("hold")}>Hold it for {lasting(holdSeconds)}</button>
                    </>
                  )}
                </div>
                <p className="small">If you cancel seven days or more before you arrive, you get everything back. Two to six days before, half of it. After that, nothing.</p>
              </form>
            ) : (
              <>
                <h2>Your stays</h2>
                {line}
                {entries.length === 0 ? (
                  <p>Nothing is written here yet. Stays you book in this browser are kept on this page.</p>
                ) : (
                  <ol className="entries">
                    {entries.map((s) => (
                      <Entry key={s.id} stay={s} today={today} now={() => desk.now()} busy={busy} note={note?.at === s.id && (!note.when || note.when === s.status) ? note : null}
                        onConfirm={() => void run(async () => { await desk.confirm(s.id); onNoise("pen"); onNoise("bell"); return { kind: "good", at: s.id, when: "confirmed", text: "Your stay is booked. We leave the light on." }; }, s.id)}
                        onMove={() => startMoving(s)}
                        onCancel={() => void run(async () => {
                          const gone = await desk.cancel(s.id);
                          onNoise("pen");
                          return { kind: "good", at: s.id, when: "cancelled", text: s.status === "confirmed" ? "Your stay is cancelled." : s.status === "held" ? "The nights are free again." : "You are off the waiting list." };
                        }, s.id)}
                        onForget={() => desk.forget(s.id)} />
                    ))}
                  </ol>
                )}
                <form className="find" onSubmit={(e) => {
                  e.preventDefault();
                  if (!reference.trim()) return;
                  void run(async () => {
                    const stay = await desk.find(reference);
                    setReference("");
                    onNoise("pen");
                    return { kind: "good", at: stay.id, text: "Here it is." };
                  });
                }}>
                  <label>
                    <span>Booked somewhere else? Find a stay by its reference</span>
                    <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} spellCheck={false} autoComplete="off" />
                  </label>
                  <button type="submit" className="ink" disabled={busy || !reference.trim()}>Find it</button>
                </form>
              </>
            )}
          </div>
        </section>
      </div>
    </dialog>
  );
}
