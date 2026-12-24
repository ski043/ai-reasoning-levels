"use client";

/** One entry of the booking book, with whatever can still be done to it. */
import { useEffect, useRef, useState } from "react";
import { refundIfCancelled, type Booking } from "@/lib/booking/client";
import { dollars, longDate, nightsBetween } from "@/lib/room/dates";

/** Time left on a hold. Calls `onOut` once when it reaches zero. */
export function Countdown({ until, onOut }: { until: string; onOut?: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const seconds = Math.max(0, Math.ceil((Date.parse(until) - now) / 1000));
  const out = useRef(onOut);
  out.current = onOut;
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (seconds === 0) out.current?.();
  }, [seconds]);
  return (
    <time className="countdown">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </time>
  );
}

const BADGE: Record<Booking["status"], string> = {
  held: "Held",
  confirmed: "Confirmed",
  waiting: "Waiting list",
  cancelled: "Cancelled",
  expired: "Hold ran out",
};

export type StayActions = {
  confirm: (booking: Booking) => void;
  move: (booking: Booking) => void;
  cancel: (booking: Booking) => void;
  refresh: () => void;
};

export function Stay({
  booking,
  today,
  place,
  busy,
  actions,
}: {
  booking: Booking;
  today: string;
  /** Position in the waiting line, for a waiting booking. */
  place: number | null;
  busy: boolean;
  actions: StayActions;
}) {
  const [sure, setSure] = useState(false);
  const { status } = booking;
  const nights = nightsBetween(booking.checkIn, booking.checkOut);
  const days = nightsBetween(today, booking.checkIn);
  const over = booking.checkOut <= today;
  const missed = status === "waiting" && booking.checkIn < today;
  const open = (status === "confirmed" && !over) || status === "held" || status === "waiting";
  const refund = status === "confirmed" ? refundIfCancelled(booking.totalPrice, days) : 0;

  const warning =
    status === "waiting"
      ? "Leave the waiting list?"
      : status === "held"
        ? "Let these nights go?"
        : refund === booking.totalPrice
          ? `Cancel this stay? You get all of ${dollars(refund)} back.`
          : refund > 0
            ? `Cancel this stay? With fewer than 7 days to go you get half back: ${dollars(refund)}.`
            : "Cancel this stay? With fewer than 2 days to go nothing is refunded.";

  return (
    <article className={`stay is-${status}`} data-booking={booking.id}>
      <header>
        <h4>{booking.guestName}</h4>
        <span className={`badge ${status}`}>{status === "confirmed" && over ? "Stayed" : BADGE[status]}</span>
      </header>
      <p className="stay-dates">
        {longDate(booking.checkIn)} <span aria-label="to">→</span> {longDate(booking.checkOut)}
      </p>
      <p className="stay-sum">
        {nights} {nights === 1 ? "night" : "nights"} · {dollars(booking.totalPrice)}
        <span className="stay-ref" title={booking.id}>
          ref {booking.id.slice(0, 8)}
        </span>
      </p>

      {status === "held" && booking.holdExpiresAt && (
        <p className="stay-note">
          Yours for another <Countdown until={booking.holdExpiresAt} onOut={actions.refresh} />. Confirm to keep it.
        </p>
      )}
      {status === "waiting" && (
        <p className="stay-note">
          {missed
            ? "The arrival date has passed, so this request can no longer be served."
            : `Number ${place ?? 1} in line for these nights. It confirms by itself when they come free.`}
        </p>
      )}
      {status === "cancelled" && (
        <p className="stay-note">{booking.refundAmount > 0 ? `Refunded ${dollars(booking.refundAmount)}.` : "Nothing was refunded."}</p>
      )}

      {open &&
        (sure ? (
          <div className="stay-sure" role="alert">
            <p>{warning}</p>
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() => {
                setSure(false);
                actions.cancel(booking);
              }}
            >
              Yes, cancel
            </button>
            <button type="button" onClick={() => setSure(false)}>
              No, keep it
            </button>
          </div>
        ) : (
          <div className="stay-actions">
            {status === "held" && (
              <button type="button" className="primary" disabled={busy} onClick={() => actions.confirm(booking)}>
                Confirm
              </button>
            )}
            {status === "confirmed" && (
              <button type="button" disabled={busy} onClick={() => actions.move(booking)}>
                Change dates
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => setSure(true)}>
              {status === "waiting" ? "Leave the list" : status === "held" ? "Release" : "Cancel stay"}
            </button>
          </div>
        ))}
    </article>
  );
}
