"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { hotel, longDay, money, shortDay, type Booking, type RoomDetails } from "@/lib/booking/client";
import { addDays, dateAt, daysBetween, nightsBetween } from "@/lib/booking/dates";
import { Calendar, firstOfMonth, nextMonth } from "./calendar";
import { countNights, StayCard } from "./stay-card";
import type { useStays } from "./use-stays";

const LONGEST = 30;
type Props = {
  open: boolean;
  onClose: () => void;
  room: RoomDetails | null;
  stays: ReturnType<typeof useStays>;
  onChange: () => void;
  onSound: (sound: "bell" | "refuse" | "page") => void;
};
type Message = { bad: boolean; text: string; stay?: Booking } | null;

/** The open book on the desk: see which nights are free, and take, hold, move, cancel or wait for them. */
export function Logbook({ open, onClose, room, stays, onChange, onSound }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [month, setMonth] = useState(() => firstOfMonth(dateAt(Date.now())));
  const [known, setKnown] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [checkIn, setCheckIn] = useState<string | null>(null);
  const [checkOut, setCheckOut] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false); // the next day picked is the day of leaving
  const [name, setName] = useState("");
  const [number, setNumber] = useState("");
  const [moving, setMoving] = useState<Booking | null>(null);
  const [busy, setBusy] = useState(false);
  const [told, setMessage] = useState<Message>(null);
  const { put, forget, refresh } = stays;
  // What was said about a stay is no longer true once the stay changes by itself: a hold runs out, a place comes free.
  const message = told?.stay && stays.stays.find((s) => s.id === told.stay?.id)?.status !== told.stay.status ? null : told;

  useEffect(() => {
    const box = dialog.current!;
    if (open && !box.open) box.showModal();
    if (!open && box.open) box.close();
  }, [open]);

  const load = useCallback(async () => {
    const today = dateAt(Date.now()), from = month < today ? today : month;
    const ranges = [[from, nextMonth(month)]];
    if (checkIn && checkOut && checkIn >= today && (checkIn < from || checkOut > nextMonth(month))) ranges.push([checkIn, checkOut]);
    try {
      const nights = (await Promise.all(ranges.map(([a, b]) => hotel.nights(a, b)))).flat();
      setKnown((before) => new Map([...before, ...nights.map((n) => [n.date, n.available] as const)]));
    } catch {
      // The calendar keeps what it knew. Whatever the guest does next will say what is wrong.
    }
  }, [month, checkIn, checkOut]);

  useEffect(() => {
    if (!open) return;
    void load();
    const timer = setInterval(() => { void load(); void refresh(); }, 5000);
    return () => clearInterval(timer);
  }, [open, load, refresh]);

  // A stay may keep its own nights when it moves.
  const own = moving ? new Set(nightsBetween(moving.checkIn, moving.checkOut)) : null;
  const free = (night: string) => (own?.has(night) ? true : known.get(night));
  const nights = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : [];
  const taken = nights.filter((n) => free(n) === false).length;
  const total = room ? nights.length * room.pricePerNight : 0;

  const choose = (from: string, to: string) => { setCheckIn(from); setCheckOut(to); setMessage(null); };
  const pick = (date: string) => {
    if (leaving && checkIn && date > checkIn) {
      choose(checkIn, date > addDays(checkIn, LONGEST) ? addDays(checkIn, LONGEST) : date);
      setLeaving(false);
    } else {
      choose(date, addDays(date, 1));
      setLeaving(true);
    }
  };
  const lengthen = (by: number) => {
    if (!checkIn || !checkOut) return;
    const n = Math.min(LONGEST, Math.max(1, daysBetween(checkIn, checkOut) + by));
    choose(checkIn, addDays(checkIn, n));
    setLeaving(false);
  };
  const clear = () => { setCheckIn(null); setCheckOut(null); setLeaving(false); setMoving(null); };

  const act = async (work: () => Promise<Booking>, says: (stay: Booking) => string, quiet = false) => {
    setBusy(true);
    setMessage(null);
    try {
      const stay = await work();
      put(stay);
      setMessage({ bad: false, text: says(stay), stay });
      onSound(quiet ? "page" : "bell");
      return true;
    } catch (error) {
      setMessage({ bad: true, text: error instanceof Error ? error.message : "Something went wrong. Try again." });
      onSound("refuse");
      return false;
    } finally {
      setBusy(false);
      void load();
      void refresh();
      onChange();
    }
  };

  const signed = () => {
    if (name.trim()) return true;
    setMessage({ bad: true, text: "Sign your name first." });
    onSound("refuse");
    dialog.current?.querySelector<HTMLInputElement>("#guest-name")?.focus();
    return false;
  };
  const dates = (stay: Booking) => `${shortDay(stay.checkIn)} to ${shortDay(stay.checkOut)}`;
  const make = async (how: "book" | "hold" | "wait") => {
    if (!checkIn || !checkOut || !signed()) return;
    const done = await act(() => hotel[how](name.trim(), { checkIn, checkOut }), (stay) =>
      stay.status === "confirmed" ? `The room is yours, ${dates(stay)}. The lamp will be lit.`
        : stay.status === "held" ? `Held for you, ${dates(stay)}. Book it before the time runs out.`
        : `You are on the waiting list for ${dates(stay)}.`);
    if (done) clear();
  };
  const move = async () => {
    if (!moving || !checkIn || !checkOut) return;
    if (await act(() => hotel.move(moving.id, { checkIn, checkOut }), (stay) => `Moved. You now stay ${dates(stay)}.`)) clear();
  };
  const find = async () => {
    const id = number.trim();
    if (id && (await act(() => hotel.find(id), () => "Found it. It is on this page now.", true))) setNumber("");
  };

  const startMove = (stay: Booking) => {
    setMoving(stay);
    choose(stay.checkIn, stay.checkOut);
    setLeaving(false);
    setMonth(firstOfMonth(stay.checkIn < dateAt(Date.now()) ? dateAt(Date.now()) : stay.checkIn));
    dialog.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <dialog ref={dialog} className="book" aria-labelledby="book-title" onClose={onClose} onClick={(e) => { if (e.target === dialog.current) onClose(); }}>
      <div className="spread">
        <button type="button" className="close" onClick={onClose}>Close the book</button>

        <section className="page left">
          <h2 id="book-title">{moving ? "Change your dates" : "The nights ahead"}</h2>
          <p className="lede">
            {moving ? `Now ${dates(moving)}. Pick the new day you arrive, then the day you leave.`
              : `One guest at a time.${room ? ` ${money(room.pricePerNight)} a night.` : ""} Pick the day you arrive, then the day you leave.`}
          </p>
          <Calendar month={month} onMonth={(m) => { setMonth(m); onSound("page"); }} checkIn={checkIn} checkOut={checkOut} free={free} onPick={pick} />
          <p className="legend"><span className="key-taken" aria-hidden="true">14</span> taken <span className="key-chosen" aria-hidden="true">15</span> your stay</p>
        </section>

        <section className="page right">
          <div className="sign">
            {checkIn && checkOut ? (
              <>
                <dl className="dates">
                  <div><dt>Arrive</dt><dd>{longDay(checkIn)}</dd></div>
                  <div><dt>Leave</dt><dd>{longDay(checkOut)}</dd></div>
                </dl>
                <div className="sum">
                  <span className="stepper">
                    <button type="button" onClick={() => lengthen(-1)} disabled={nights.length <= 1} aria-label="One night less">−</button>
                    <output aria-live="polite">{countNights(nights.length)}</output>
                    <button type="button" onClick={() => lengthen(1)} disabled={nights.length >= LONGEST} aria-label="One night more">+</button>
                  </span>
                  {room && <strong>{money(total)}</strong>}
                </div>
                {moving ? (
                  <>
                    {taken > 0 && <p className="note red">{taken === nights.length ? "These nights are taken." : `${taken} of these nights ${taken === 1 ? "is" : "are"} taken.`}</p>}
                    <div className="actions">
                      <button type="button" className="button" disabled={busy || taken > 0} onClick={move}>Move the stay</button>
                      <button type="button" className="button plain" onClick={() => { clear(); setMessage(null); }}>Keep the old dates</button>
                    </div>
                  </>
                ) : (
                  <form onSubmit={(e) => { e.preventDefault(); void make(taken ? "wait" : "book"); }}>
                    <label htmlFor="guest-name">Your name</label>
                    <input id="guest-name" name="name" autoComplete="name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
                    {taken > 0 && (
                      <p className="note red">
                        {taken === nights.length ? "Someone has " + (taken === 1 ? "this night" : "these nights") : `${taken} of these nights ${taken === 1 ? "is" : "are"} taken`}. Join the waiting list, and if they come free the stay is booked for you at once.
                      </p>
                    )}
                    <div className="actions">
                      <button type="submit" className="button" disabled={busy}>{taken ? "Join the waiting list" : "Book this stay"}</button>
                      {!taken && <button type="button" className="button plain" disabled={busy} onClick={() => make("hold")}>Hold it while I think</button>}
                    </div>
                  </form>
                )}
              </>
            ) : (
              !message && <p className="empty">Pick the day you arrive, and the rest appears here.</p>
            )}
            <p className="message" role="status" data-bad={message?.bad ? "" : undefined}>{message?.text}</p>
          </div>

          <h3>Your stays</h3>
          {stays.stays.length ? (
            <ul className="stays">
              {stays.stays.map((stay) => (
                <StayCard
                  key={stay.id}
                  stay={stay}
                  busy={busy}
                  moving={moving?.id === stay.id}
                  onConfirm={() => act(() => hotel.confirm(stay.id), (s) => `The room is yours, ${dates(s)}. The lamp will be lit.`)}
                  onMove={() => startMove(stay)}
                  onCancel={() => { if (moving?.id === stay.id) clear(); void act(() => hotel.cancel(stay.id), (s) => (s.refundAmount ? `Cancelled. ${money(s.refundAmount)} is paid back to you.` : "Cancelled."), true); }}
                  onForget={() => forget(stay.id)}
                  onOver={() => { void refresh(); void load(); onChange(); }}
                />
              ))}
            </ul>
          ) : (
            <p className="empty">Nothing here yet. Stays you make in this browser are listed here.</p>
          )}
          <form className="find" onSubmit={(e) => { e.preventDefault(); void find(); }}>
            <label htmlFor="booking-number">Booked somewhere else? Enter the booking number.</label>
            <input id="booking-number" autoComplete="off" spellCheck={false} value={number} onChange={(e) => setNumber(e.target.value)} />
            <button type="submit" className="button plain" disabled={busy || !number.trim()}>Find it</button>
          </form>
        </section>
      </div>
    </dialog>
  );
}
