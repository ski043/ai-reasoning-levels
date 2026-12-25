// One entry under "Your stays".

import { useEffect, useRef } from "react";
import { addDays, dayMonth, money, refundQuote } from "./format.ts";
import { Button, Countdown, Dates, Note, Reference, Stamp } from "./parts.tsx";
import type { Stay } from "./useLedger.ts";
import s from "./booking.module.css";

export type StayHandlers = {
  onConfirm(id: string): void;
  onChangeDates(id: string): void;
  onAskCancel(id: string | null): void;
  onCancel(id: string): void;
  onRebook(checkIn: string, checkOut: string): void;
  onForget(id: string): void;
};

/** What the guest gets back, said plainly before they decide. */
function CancelTerms({ stay, today }: { stay: Stay; today: string }) {
  const { status, checkIn, totalPrice } = stay.booking;
  if (status === "held") {
    return <p>This lets go of your hold. Nothing has been charged.</p>;
  }
  if (status === "waiting") {
    return <p>This takes you off the waiting list. Nothing has been charged.</p>;
  }
  const { days, amount } = refundQuote(checkIn, totalPrice, today);
  const when =
    days > 1 ? `Check-in is in ${days} days` : days === 1 ? "Check-in is tomorrow" : days === 0 ? "Check-in is today" : "Check-in has passed";
  return (
    <>
      <p className={s.refundLine}>
        Your refund: <strong data-testid="refund-quote">{money(amount)}</strong>
      </p>
      <p>
        {when}, so{" "}
        {amount === totalPrice
          ? "you are refunded in full."
          : amount > 0
            ? `you get half of ${money(totalPrice)} back.`
            : "this stay can no longer be refunded."}
      </p>
    </>
  );
}

export function StayCard({
  stay,
  today,
  now,
  busy,
  error,
  asking,
  highlighted,
  ...on
}: {
  stay: Stay;
  today: string;
  now: number;
  busy: string | null;
  error: string | null;
  asking: boolean;
  highlighted: boolean;
} & StayHandlers) {
  const { booking } = stay;
  const { id, status, checkIn, checkOut } = booking;
  const card = useRef<HTMLLIElement>(null);
  const keep = useRef<HTMLDivElement>(null);
  const locked = busy !== null;
  const over = status === "cancelled" || status === "expired";

  useEffect(() => {
    if (highlighted) card.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [highlighted]);
  useEffect(() => {
    if (!asking) return;
    keep.current?.querySelector("button")?.focus({ preventScroll: true });
    keep.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [asking]);

  return (
    <li
      ref={card}
      className={`${s.card} ${over ? s.cardOver : ""} ${highlighted ? s.cardFound : ""}`}
      data-booking={id}
    >
      <div className={s.cardHead}>
        <Stamp status={status} />
        {stay.mine && <span className={s.signed}>{booking.guestName}</span>}
      </div>
      <Dates booking={booking} />
      <Reference id={id} />

      {status === "held" && booking.holdExpiresAt && (
        <Countdown expiresAt={booking.holdExpiresAt} now={now} />
      )}
      {status === "waiting" && (
        <p className={s.cardText}>
          {checkIn < today
            ? "The arrival date has passed, so this request can no longer be confirmed."
            : "We’ll confirm it by itself as soon as these nights come free."}
        </p>
      )}
      {status === "cancelled" && (
        <p className={s.cardText} data-testid="refund-paid">
          {booking.refundAmount > 0 ? (
            <>
              Refunded <strong>{money(booking.refundAmount)}</strong>.
            </>
          ) : (
            "No refund was due."
          )}
        </p>
      )}
      {status === "expired" && (
        <p className={s.cardText}>The hold ran out and the nights were released.</p>
      )}
      {status === "confirmed" && !asking && checkIn >= today && (
        <p className={s.cardFine}>
          {refundQuote(checkIn, booking.totalPrice, today).days >= 7
            ? `Full refund if cancelled by ${dayMonth(addDays(checkIn, -7))}.`
            : refundQuote(checkIn, booking.totalPrice, today).days >= 2
              ? `Half refund if cancelled by ${dayMonth(addDays(checkIn, -2))}.`
              : "Too close to arrival for a refund."}
        </p>
      )}

      {error && <Note>{error}</Note>}

      {asking && !over ? (
        <div className={s.confirmBox} role="group" aria-label="Confirm cancellation">
          <p className={s.confirmTitle}>Cancel this stay?</p>
          <CancelTerms stay={stay} today={today} />
          <div className={s.actions} ref={keep}>
            <Button tone="plain" disabled={locked} onClick={() => on.onAskCancel(null)}>
              Keep my stay
            </Button>
            <Button tone="wax" disabled={locked} busy={busy === `cancel:${id}`} onClick={() => on.onCancel(id)}>
              Yes, cancel it
            </Button>
          </div>
        </div>
      ) : (
        <div className={s.actions}>
          {status === "held" && (
            <Button tone="wax" disabled={locked} busy={busy === `confirm:${id}`} onClick={() => on.onConfirm(id)}>
              Confirm
            </Button>
          )}
          {status === "confirmed" && (
            <Button tone="pine" disabled={locked} onClick={() => on.onChangeDates(id)}>
              Change dates
            </Button>
          )}
          {!over && (
            <Button tone="plain" disabled={locked} onClick={() => on.onAskCancel(id)}>
              Cancel
            </Button>
          )}
          {status === "expired" && checkIn >= today && (
            <Button tone="pine" disabled={locked} onClick={() => on.onRebook(checkIn, checkOut)}>
              Choose these dates again
            </Button>
          )}
          {over && (
            <Button tone="link" onClick={() => on.onForget(id)}>
              Remove from my list
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
