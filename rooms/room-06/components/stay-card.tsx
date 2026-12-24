"use client";
import { useEffect, useState } from "react";
import { money, shortDay, type Booking } from "@/lib/booking/client";
import { dateAt, daysBetween } from "@/lib/booking/dates";
import { refundFor } from "@/lib/booking/refund";

const TITLES = { confirmed: "Booked", held: "Held for you", waiting: "On the waiting list", cancelled: "Cancelled", expired: "Hold ran out" } as const;

export const countNights = (n: number) => `${n} ${n === 1 ? "night" : "nights"}`;

function TimeLeft({ until, onOver }: { until: string; onOver: () => void }) {
  const [left, setLeft] = useState(() => Date.parse(until) - Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.parse(until) - Date.now();
      setLeft(now);
      if (now <= 0) { clearInterval(timer); onOver(); }
    }, 250);
    return () => clearInterval(timer);
  }, [until, onOver]);
  const s = Math.max(0, Math.ceil(left / 1000));
  return <span className="time-left">{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")} left</span>;
}

type Props = {
  stay: Booking;
  busy: boolean;
  moving: boolean;
  onConfirm: () => void;
  onMove: () => void;
  onCancel: () => void;
  onForget: () => void;
  onOver: () => void;
};

/** One entry in the guest's own list, with everything that can still be done about it. */
export function StayCard({ stay, busy, moving, onConfirm, onMove, onCancel, onForget, onOver }: Props) {
  const [asking, setAsking] = useState(false);
  const nights = daysBetween(stay.checkIn, stay.checkOut), days = daysBetween(dateAt(Date.now()), stay.checkIn);
  const back = refundFor(stay.totalPrice, days), over = stay.status === "cancelled" || stay.status === "expired";

  return (
    <li className="stay" data-status={stay.status} data-moving={moving ? "" : undefined}>
      <p className="stay-status">
        {TITLES[stay.status]}
        {stay.status === "held" && stay.holdExpiresAt && <TimeLeft key={stay.holdExpiresAt} until={stay.holdExpiresAt} onOver={onOver} />}
      </p>
      <p className="stay-name">{stay.guestName}</p>
      <p>{shortDay(stay.checkIn)} to {shortDay(stay.checkOut)}, {countNights(nights)}, {money(stay.totalPrice)}</p>
      <p className="stay-id">Booking number <code>{stay.id}</code></p>
      {stay.status === "waiting" && <p className="note">If these nights come free, this stay is booked at once.</p>}
      {stay.status === "cancelled" && <p className="note">{stay.refundAmount ? `${money(stay.refundAmount)} is paid back to you.` : "Nothing is paid back for this one."}</p>}
      {stay.status === "expired" && <p className="note">The nights are open to everyone again.</p>}

      {asking && !over ? (
        <div className="ask" role="group" aria-label="Cancel this stay?">
          <p>
            {stay.status === "confirmed"
              ? back === stay.totalPrice ? `Cancel now and all of it is paid back: ${money(back)}.`
                : back ? `Cancel now and half is paid back: ${money(back)} of ${money(stay.totalPrice)}.`
                : "It is too close to your arrival for a refund. Cancel anyway?"
              : stay.status === "held" ? "Give the nights back? You have paid nothing yet." : "Leave the waiting list? You would lose your place."}
          </p>
          <button type="button" className="button danger" disabled={busy} onClick={() => { setAsking(false); onCancel(); }}>
            {stay.status === "confirmed" ? "Cancel the stay" : stay.status === "held" ? "Give them back" : "Leave the list"}
          </button>
          <button type="button" className="button plain" onClick={() => setAsking(false)}>Keep it</button>
        </div>
      ) : (
        <div className="stay-actions">
          {stay.status === "held" && <button type="button" className="button" disabled={busy} onClick={onConfirm}>Book it</button>}
          {stay.status === "confirmed" && <button type="button" className="button" disabled={busy || moving} onClick={onMove}>Change dates</button>}
          {!over && <button type="button" className="button plain" disabled={busy} onClick={() => setAsking(true)}>{stay.status === "waiting" ? "Leave the list" : stay.status === "held" ? "Let it go" : "Cancel"}</button>}
          {over && <button type="button" className="button plain" onClick={onForget}>Remove from this page</button>}
        </div>
      )}
    </li>
  );
}
