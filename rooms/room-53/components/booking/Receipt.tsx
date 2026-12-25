// The page the guest sees after booking, holding, queueing or moving.

import { useEffect, useRef } from "react";
import type { Booking } from "./api.ts";
import { Snowflake, WaxSeal } from "./ornaments.tsx";
import { Button, Countdown, Dates, Note, Reference } from "./parts.tsx";
import s from "./booking.module.css";

export type ReceiptKind = "booked" | "held" | "waiting" | "moved";

function words(booking: Booking, kind: ReceiptKind) {
  if (booking.status === "expired") {
    return ["The candle burned out", "The hold ran out and the nights were released."] as const;
  }
  if (booking.status === "held") {
    return ["Held by candlelight", "These nights are yours for a few minutes. Confirm before the candle burns out."] as const;
  }
  if (booking.status === "waiting") {
    return ["You’re on the waiting list", "If these nights come free, your stay is confirmed by itself. Nothing is charged while you wait."] as const;
  }
  return kind === "moved"
    ? (["Your stay has moved", "The ledger has been amended. Your reference stays the same."] as const)
    : (["Inscribed in the ledger", "Your stay is confirmed. The fire will be lit when you arrive."] as const);
}

export function Receipt({
  booking,
  kind,
  signature,
  terms,
  now,
  busy,
  error,
  onConfirm,
  onStays,
  onDone,
}: {
  booking: Booking;
  kind: ReceiptKind;
  signature: string;
  /** The cancellation rule for this stay, in words. */
  terms: string;
  now: number;
  busy: string | null;
  error: string | null;
  onConfirm(): void;
  onStays(): void;
  onDone(): void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [title, text] = words(booking, kind);
  const tone = booking.status === "waiting" ? "moon" : booking.status === "held" ? "pine" : "red";

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section className={s.receipt} data-testid="receipt" data-status={booking.status}>
      <div className={s.sealDrop} key={booking.status}>
        <WaxSeal tone={tone} size={96} />
      </div>
      <h3 className={s.receiptTitle} ref={heading} tabIndex={-1}>
        {title}
      </h3>
      <p className={s.receiptText}>{text}</p>
      <div className={s.receiptBody}>
        <Dates booking={booking} />
        <Reference id={booking.id} />
        {signature && <p className={s.signature}>{signature}</p>}
      </div>
      {booking.status === "confirmed" && <p className={s.fine}>{terms}</p>}
      {booking.status === "held" && booking.holdExpiresAt && (
        <Countdown expiresAt={booking.holdExpiresAt} now={now} />
      )}
      {error && <Note>{error}</Note>}
      <div className={s.stack}>
        {booking.status === "held" && (
          <Button tone="wax" disabled={busy !== null} busy={busy === `confirm:${booking.id}`} onClick={onConfirm}>
            Confirm my stay
          </Button>
        )}
        <div className={s.actions}>
          <Button tone="plain" onClick={onStays}>
            See your stays
          </Button>
          <Button tone="plain" onClick={onDone}>
            Back to the calendar
          </Button>
        </div>
      </div>
      <div className={s.flourish} aria-hidden="true">
        <Snowflake size={15} />
      </div>
    </section>
  );
}
