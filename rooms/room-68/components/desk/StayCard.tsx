"use client";
import { useEffect, useRef, useState } from "react";
import { daysBetween, eachDay } from "@/lib/booking/dates";
import { refundFor } from "@/lib/booking/refund";
import type { Booking } from "@/lib/booking/types";
import { Calendar, type Range } from "./Calendar";
import { desk, hotelNow } from "./client";
import { countdown, money, nightsText, stayDates } from "./format";
import type { Availability } from "./useAvailability";

interface Props {
  booking: Booking;
  fresh: boolean;
  availability: Availability;
  today: string;
  price: number | null;
  onChange: (booking: Booking, what: "confirmed" | "moved" | "cancelled" | "seen") => void;
  onForget: (id: string) => void;
}

const STAMP = { held: "On hold", confirmed: "Confirmed", waiting: "Waiting", cancelled: "Cancelled", expired: "Expired" } as const;

/** One stay, with everything the guest can still do about it. */
export function StayCard({ booking, fresh, availability, today, price, onChange, onForget }: Props) {
  const [mode, setMode] = useState<"rest" | "moving" | "leaving">("rest");
  const [range, setRange] = useState<Range>({ checkIn: null, checkOut: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const card = useRef<HTMLElement>(null);
  const { id, status, checkIn, checkOut } = booking;
  const nights = daysBetween(checkIn, checkOut);

  useEffect(() => {
    if (fresh) card.current?.scrollIntoView({ block: "nearest" });
  }, [fresh, status]);

  const act = async (work: () => Promise<Booking>, what: "confirmed" | "moved" | "cancelled") => {
    setBusy(true);
    setError(null);
    try {
      const next = await work();
      setMode("rest");
      onChange(next, what);
    } catch (e) {
      setError((e as Error).message);
      // Something changed behind our back; show how it is now.
      desk.find(id).then((b) => onChange(b, "seen"), () => {});
    }
    setBusy(false);
    void availability.refresh();
  };

  const target = range.checkIn && range.checkOut ? { from: range.checkIn, to: range.checkOut } : null;
  const own = (night: string) => night >= checkIn && night < checkOut;
  const blocked = target !== null && eachDay(target.from, target.to).some((n) => availability.isFree(n) === false && !own(n));
  const same = target?.from === checkIn && target.to === checkOut;
  const refund = refundFor(booking.totalPrice, today, checkIn);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // The reference can still be selected by hand.
    }
  };

  return (
    <article className={`stay ${status}${fresh ? " fresh" : ""}`} ref={card}>
      <header>
        <div>
          <h3>{stayDates(checkIn, checkOut)}</h3>
          <p>{booking.guestName}</p>
        </div>
        <span className="stamp" key={status}>{STAMP[status]}</span>
      </header>
      <dl>
        <div><dt>{nightsText(nights)}</dt><dd>{money(booking.totalPrice)}</dd></div>
        {status === "cancelled" && <div><dt>Refund</dt><dd>{money(booking.refundAmount)}</dd></div>}
      </dl>

      {status === "held" && booking.holdExpiresAt && <Hold until={booking.holdExpiresAt} onOver={() => desk.find(id).then((b) => { onChange(b, "seen"); void availability.refresh(); }, () => {})} />}
      {status === "waiting" && <p className="note">{checkIn < today ? "The arrival day has passed, so this place on the list can no longer turn into a stay." : "You are on the waiting list. The moment all these nights are free, the stay is confirmed for you."}</p>}
      {status === "expired" && <p className="note">The hold ran out, and the nights went back to the hotel.</p>}

      {mode === "rest" && (
        <div className="actions">
          {status === "held" && <button type="button" className="button main" disabled={busy} onClick={() => void act(() => desk.confirm(id), "confirmed")}>Confirm the stay</button>}
          {status === "confirmed" && <button type="button" className="button" disabled={busy} onClick={() => { setRange({ checkIn: null, checkOut: null }); setError(null); setMode("moving"); }}>Change dates</button>}
          {status === "confirmed" && <button type="button" className="button" disabled={busy} onClick={() => { setError(null); setMode("leaving"); }}>Cancel stay</button>}
          {status === "held" && <button type="button" className="button" disabled={busy} onClick={() => void act(() => desk.cancel(id), "cancelled")}>Let it go</button>}
          {status === "waiting" && <button type="button" className="button" disabled={busy} onClick={() => void act(() => desk.cancel(id), "cancelled")}>Leave the waiting list</button>}
          {(status === "cancelled" || status === "expired") && <button type="button" className="button" onClick={() => onForget(id)}>Remove from this list</button>}
        </div>
      )}

      {mode === "leaving" && (
        <div className="ask">
          <p>
            {refund === booking.totalPrice ? `You get everything back: ${money(refund)}.` : refund > 0 ? `Arrival is less than a week away, so you get half back: ${money(refund)}.` : "Arrival is today or tomorrow, so there is no refund."}
          </p>
          <div className="actions">
            <button type="button" className="button main" disabled={busy} onClick={() => void act(() => desk.cancel(id), "cancelled")}>Cancel the stay</button>
            <button type="button" className="button" disabled={busy} onClick={() => setMode("rest")}>Keep it</button>
          </div>
        </div>
      )}

      {mode === "moving" && (
        <div className="ask">
          <p>{!range.checkIn ? "Choose the new day of arrival." : !range.checkOut ? "Now choose the day you leave." : stayDates(range.checkIn, range.checkOut)}</p>
          <Calendar range={range} onChange={(r) => { setRange(r); setError(null); }} availability={availability} today={today} own={{ checkIn, checkOut }} />
          {target && price !== null && <dl><div><dt>{nightsText(daysBetween(target.from, target.to))} at {money(price)}</dt><dd>{money(daysBetween(target.from, target.to) * price)}</dd></div></dl>}
          {blocked && <p className="note">Another guest has at least one of these nights. Your stay remains as it is.</p>}
          <div className="actions">
            <button type="button" className="button main" disabled={busy || !target || blocked || same} onClick={() => void act(() => desk.move(id, target!.from, target!.to), "moved")}>Move my stay</button>
            <button type="button" className="button" disabled={busy} onClick={() => setMode("rest")}>Keep my dates</button>
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <footer>
        <span>Reference</span>
        <code>{id}</code>
        <button type="button" className="link" onClick={() => void copy()}>{copied ? "Copied" : "Copy"}</button>
      </footer>
    </article>
  );
}

function Hold({ until, onOver }: { until: string; onOver: () => void }) {
  const end = Date.parse(until);
  const [left, setLeft] = useState(() => end - hotelNow());
  const over = useRef(onOver);
  useEffect(() => {
    over.current = onOver;
  });
  useEffect(() => {
    let asked = 0;
    const timer = setInterval(() => {
      const rest = end - hotelNow();
      setLeft(rest);
      // Ask the hotel once the time is up; it decides.
      if (rest <= 0 && Date.now() - asked > 1500) {
        asked = Date.now();
        over.current();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [end]);
  return (
    <p className="hold" role="timer">
      These nights are held for you for another <strong>{countdown(left)}</strong>
    </p>
  );
}
