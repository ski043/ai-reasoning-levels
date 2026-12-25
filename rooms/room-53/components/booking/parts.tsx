// Small pieces shared by the pages of the ledger.

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Booking, Status } from "./api.ts";
import { clock, money, nightsBetween, plural, shortDate, dateParts } from "./format.ts";
import { Candle, Icon, Snowflake } from "./ornaments.tsx";
import s from "./booking.module.css";

export function Button({
  tone = "plain",
  busy = false,
  icon,
  children,
  ...props
}: React.ComponentProps<"button"> & {
  tone?: "wax" | "pine" | "moon" | "plain" | "link";
  busy?: boolean;
  icon?: ReactNode;
}) {
  const toneClass = {
    wax: s.wax,
    pine: s.pine,
    moon: s.moon,
    plain: s.plain,
    link: s.link,
  }[tone];
  return (
    <button type="button" {...props} className={`${s.button} ${toneClass}`} aria-busy={busy || undefined}>
      {busy ? <Snowflake spin /> : icon}
      <span>{children}</span>
    </button>
  );
}

/** A slip of paper tucked into the page: an error, a hint or a piece of news. */
export function Note({
  tone = "error",
  children,
}: {
  tone?: "error" | "info" | "good";
  children: ReactNode;
}) {
  return (
    <div
      className={`${s.note} ${tone === "error" ? s.noteError : tone === "good" ? s.noteGood : s.noteInfo}`}
      role={tone === "error" ? "alert" : "status"}
    >
      <span className={s.noteIcon}>
        {tone === "error" ? <Icon name="alert" /> : tone === "good" ? <Icon name="check" /> : <Snowflake />}
      </span>
      <div>{children}</div>
    </div>
  );
}

const STAMPS: Record<Status, { word: string; icon: "check" | "hourglass" | "moon" | "cross" | "ash"; tone: string }> = {
  confirmed: { word: "Confirmed", icon: "check", tone: s.stampConfirmed },
  held: { word: "Held", icon: "hourglass", tone: s.stampHeld },
  waiting: { word: "Waiting list", icon: "moon", tone: s.stampWaiting },
  cancelled: { word: "Cancelled", icon: "cross", tone: s.stampCancelled },
  expired: { word: "Expired", icon: "ash", tone: s.stampExpired },
};

export function Stamp({ status }: { status: Status }) {
  const stamp = STAMPS[status];
  return (
    <span className={`${s.stamp} ${stamp.tone}`} data-status={status}>
      <Icon name={stamp.icon} size={13} />
      {stamp.word}
    </span>
  );
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Sandboxed frames often forbid the clipboard API.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    const back = document.activeElement as HTMLElement | null;
    (back?.parentElement ?? document.body).appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    back?.focus();
    return ok;
  } catch {
    return false;
  }
}

export function Reference({ id }: { id: string }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const code = useRef<HTMLElement>(null);
  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 2600);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <span className={s.reference}>
      <span className={s.smallCaps}>Ref.</span>
      <code ref={code}>{id}</code>
      <button
        type="button"
        className={s.copy}
        aria-label={`Copy reference ${id}`}
        title="Copy reference"
        onClick={async () => {
          if (await copy(id)) {
            setState("copied");
          } else {
            const selection = window.getSelection();
            if (code.current && selection) selection.selectAllChildren(code.current);
            setState("manual");
          }
        }}
      >
        <Icon name={state === "copied" ? "check" : "copy"} size={14} />
      </button>
      <span className={s.copyHint} role="status">
        {state === "copied" ? "Copied" : state === "manual" ? "Selected, press copy" : ""}
      </span>
    </span>
  );
}

/** Arrival and departure side by side, with the nights and total beneath. */
export function Dates({ booking }: { booking: Booking }) {
  const nights = nightsBetween(booking.checkIn, booking.checkOut);
  return (
    <div className={s.dates}>
      <div className={s.datePair}>
        <span>
          {shortDate(booking.checkIn)}
        </span>
        <span aria-label="to" className={s.arrow}>
          →
        </span>
        <span>{shortDate(booking.checkOut)}</span>
        <span className={s.year}>{dateParts(booking.checkOut).year}</span>
      </div>
      <div className={s.dateMeta}>
        {plural(nights, "night")} · <strong>{money(booking.totalPrice)}</strong>
      </div>
    </div>
  );
}

// How long each hold had left when first seen: the height of a fresh candle.
const candles = new Map<string, number>();

export function Countdown({ expiresAt, now }: { expiresAt: string; now: number }) {
  const left = Math.max(0, Date.parse(expiresAt) - now);
  const [whole] = useState(() => {
    const first = candles.get(expiresAt) ?? Math.max(1000, left);
    candles.set(expiresAt, first);
    return first;
  });
  return (
    <div className={s.countdown} data-urgent={left < 60_000 || undefined}>
      <Candle left={left / whole} />
      <div>
        <div className={s.countdownTime} role="timer">
          {clock(left)}
        </div>
        <div className={s.countdownText}>
          {left > 0 ? "until this hold burns out" : "The candle is out. Checking the book…"}
        </div>
      </div>
    </div>
  );
}
