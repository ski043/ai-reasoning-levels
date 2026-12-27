// The pieces that the big registration card and the small slips under "Your stays" have in common.

import { useEffect, useId, useRef, useState } from "react";
import { isClosed, nameLength, type Booking, type BookingStatus } from "@/lib/client/bookings";
import { useMillisecondsUntil } from "./hooks";
import type { FrontDesk } from "./useFrontDesk";
import { cancelQuestion, clock, nextInLine, STATUS_WORDS } from "./wording";
import paper from "./Paper.module.css";
import styles from "./StayParts.module.css";

/** A rubber stamp. `lands` makes it come down on the paper. */
export function Stamp({ status, lands, className = "" }: { status: BookingStatus; lands?: boolean; className?: string }) {
  const word = STATUS_WORDS[status].toUpperCase();
  const width = 34 + word.length * 25;
  return (
    <svg
      key={status}
      className={`${styles.stamp} ${lands ? styles.landing : ""} ${className}`}
      data-status={status}
      viewBox={`0 0 ${width} 62`}
      style={{ aspectRatio: `${width} / 62` }}
      aria-hidden="true"
    >
      <g filter="url(#reservations-ink)">
        <rect x="3.5" y="3.5" width={width - 7} height="55" rx="7" strokeWidth="4" />
        <rect x="9.5" y="9.5" width={width - 19} height="43" rx="3" strokeWidth="1.4" />
        <text x={width / 2} y="43.5" textAnchor="middle" textLength={width - 40} lengthAdjust="spacing">
          {word}
        </text>
      </g>
    </svg>
  );
}

/** Worn ink for the stamps; rendered once per dialog. */
export function StampInk() {
  return (
    <svg className={styles.ink} aria-hidden="true">
      <filter id="reservations-ink" x="-4%" y="-8%" width="108%" height="116%">
        <feTurbulence type="fractalNoise" baseFrequency="0.05 0.07" numOctaves="4" seed="4" result="noise" />
        <feColorMatrix in="noise" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  6 0 0 0 -1.35" result="wear" />
        <feDisplacementMap in="SourceGraphic" in2="noise" scale="2.4" result="rough" />
        <feComposite in="rough" in2="wear" operator="in" />
      </filter>
    </svg>
  );
}

/** The guest's name in ink. It is there to be checked, so it wraps and gets smaller instead of being cut off. */
export function GuestName({ name, className }: { name: string; className: string }) {
  return (
    <p className={className} style={lettersOf(name)} title={name}>
      {name}
    </p>
  );
}

/** Tells the style sheet how long a name is, so that it can write it smaller. */
export const lettersOf = (name: string) => ({ "--letters": Math.max(1, nameLength(name)) }) as React.CSSProperties;

/** The time that is left of a hold, for places where screen readers should not hear it. It is gone once the time is up. */
export function HoldTime({ until, className, children }: { until: string; className: string; children?: React.ReactNode }) {
  const left = useMillisecondsUntil(until);
  if (left <= 0) return null;
  return (
    <span className={className} aria-hidden="true">
      <b>{clock(left)}</b> left{children}
    </span>
  );
}

/** The time that is left of a hold. `announces`: tells screen readers when it gets tight. */
export function HoldClock({ until, announces }: { until: string; announces?: boolean }) {
  const left = useMillisecondsUntil(until);
  const isTight = left <= 60_000;
  if (left <= 0) return <p className={styles.hold}>The time is up. One moment, please.</p>;
  return (
    <p className={styles.hold} data-tight={isTight || undefined}>
      <span role="timer" className={styles.time}>
        {clock(left)}
      </span>{" "}
      left to confirm
      {announces && (
        <span role="status" className={paper.hidden}>
          {isTight && "Less than a minute is left to confirm your hold."}
        </span>
      )}
    </p>
  );
}

export function BookingNumber({ id }: { id: string }) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const number = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2500);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <p className={styles.number}>
      <span className={styles.numberLabel}>Booking number</span>
      <span ref={number} className={styles.numberValue}>
        {id}
      </span>{" "}
      <button
        type="button"
        className={paper.textButton}
        aria-label={`Copy the booking number ${id}`}
        onClick={async () => setCopied((await copyText(id, number.current!)) ? "yes" : "no")}
      >
        {copied === "yes" ? "Copied" : copied === "no" ? "Marked, now copy it" : "Copy"}
      </button>
      <span role="status" className={paper.hidden}>
        {copied === "yes" && "Booking number copied."}
      </span>
    </p>
  );
}

/** Inside an iframe the clipboard may be blocked. Then the text is at least left selected. */
async function copyText(text: string, element: HTMLElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    getSelection()?.selectAllChildren(element);
    return document.execCommand("copy");
  }
}

/** What went wrong or right, next to where it happened. The dialog reads it out. */
export function NoteLine({ desk, place }: { desk: FrontDesk; place: string }) {
  if (desk.note?.place !== place) return null;
  return (
    <p className={styles.note} data-tone={desk.note.tone} id={`reservations-note-${place}`}>
      {desk.note.text}
    </p>
  );
}

/** Something the guest should know before going on. It stays as long as it is true. */
export function Remark({ children, isSerious }: { children: React.ReactNode; isSerious?: boolean }) {
  return (
    <p className={styles.note} data-tone={isSerious ? "bad" : "mild"}>
      {children}
    </p>
  );
}

export function ForgetButton({ desk, id }: { desk: FrontDesk; id: string }) {
  return (
    <div className={styles.actions}>
      <button type="button" className={paper.textButton} onClick={() => desk.forget(id)}>
        Take it off this list
      </button>
    </div>
  );
}

/** Everything that can still be done with a stay. Cancelling asks once more and states the refund first. */
export function StayActions({ desk, booking }: { desk: FrontDesk; booking: Booking }) {
  const [isAsking, setAsking] = useState(false);
  const questionId = useId();
  const question = useRef<HTMLDivElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const isMissing = desk.store.isMissing(booking.id);
  const isOver = isClosed(booking) || booking.checkOut <= desk.today;
  const isBusy = desk.busy !== null;

  // The question belongs to the status it was asked for: a hold may run out while it is open.
  useEffect(() => setAsking(false), [booking.status, isMissing]);

  useEffect(() => {
    if (isAsking) question.current?.focus();
  }, [isAsking]);

  if (isOver || isMissing) return <ForgetButton desk={desk} id={booking.id} />;

  if (isAsking) {
    const words = CANCEL_WORDS[booking.status as keyof typeof CANCEL_WORDS];
    const next = nextInLine(desk.nextInLine(booking));
    return (
      <div ref={question} className={styles.question} role="group" aria-labelledby={questionId} tabIndex={-1}>
        <div id={questionId}>
          <p>
            <strong>{words.question}</strong> {cancelQuestion(booking, desk.today)}
          </p>
          {next && <Remark isSerious>{next}</Remark>}
        </div>
        <div className={styles.actions}>
          <button type="button" className={paper.primaryButton} aria-disabled={isBusy} onClick={() => desk.cancel(booking)}>
            {desk.busy === `cancel ${booking.id}` ? "One moment" : words.yes}
          </button>
          <button
            type="button"
            className={paper.button}
            onClick={() => {
              setAsking(false);
              requestAnimationFrame(() => cancelButton.current?.focus());
            }}
          >
            {words.no}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.actions}>
      {booking.status === "held" && (
        <button type="button" className={paper.primaryButton} aria-disabled={isBusy} onClick={() => desk.confirm(booking)}>
          {desk.busy === `confirm ${booking.id}` ? "Confirming" : "Confirm the booking"}
        </button>
      )}
      {booking.status === "confirmed" && (
        <button type="button" className={paper.button} aria-disabled={isBusy} onClick={() => desk.startMoving(booking)}>
          Change dates
        </button>
      )}
      <button ref={cancelButton} type="button" className={paper.button} aria-disabled={isBusy} onClick={() => setAsking(true)}>
        {CANCEL_WORDS[booking.status as keyof typeof CANCEL_WORDS].start}
      </button>
    </div>
  );
}

const CANCEL_WORDS = {
  confirmed: { start: "Cancel the stay", question: "Cancel this stay?", yes: "Yes, cancel it", no: "Keep the stay" },
  held: { start: "Let it go", question: "Let the hold go?", yes: "Yes, let it go", no: "Keep the hold" },
  waiting: { start: "Leave the waiting list", question: "Leave the waiting list?", yes: "Yes, leave it", no: "Stay on it" },
};
