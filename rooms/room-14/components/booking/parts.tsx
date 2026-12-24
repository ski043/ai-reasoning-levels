/* Small pieces shared by both pages of the ledger. */
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { serverNow, type BookingStatus } from "./api";
import type { Note } from "./useLedger";
import styles from "./Ledger.module.css";

/** False while the book is shut, so nothing keeps ticking. */
export const OpenContext = createContext(true);

function useCountdown(until: string): number {
  const open = useContext(OpenContext);
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    if (!open) return;
    setNow(serverNow());
    const timer = setInterval(() => setNow(serverNow()), 250);
    return () => clearInterval(timer);
  }, [open]);
  return Math.max(0, Math.ceil((Date.parse(until) - now) / 1000));
}

export function Countdown({ until, className }: { until: string; className?: string }) {
  const left = useCountdown(until);
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  const s = String(left % 60).padStart(2, "0");
  return (
    <span className={className} role="timer" data-urgent={left <= 60 || undefined}>
      {h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`}
    </span>
  );
}

const STAMPS: Record<BookingStatus, string> = {
  held: "Held",
  confirmed: "Confirmed",
  waiting: "Waiting list",
  cancelled: "Cancelled",
  expired: "Expired",
};

export function Stamp({ status, label }: { status: BookingStatus; label?: string }) {
  return (
    <span key={status} className={styles.stamp} data-status={status}>
      {label ?? STAMPS[status] ?? status}
    </span>
  );
}

export function Reference({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  const code = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
    } catch {
      /* Clipboard blocked (sandboxed frame): select it, so the guest can copy by hand. */
      const node = code.current;
      if (!node) return;
      const range = document.createRange();
      range.selectNodeContents(node);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      try {
        if (document.execCommand("copy")) setCopied(true);
      } catch {
        /* the text is selected, which is enough */
      }
    }
  };

  return (
    <div className={styles.reference}>
      <span className={styles.label}>Reference</span>
      <code ref={code}>{id}</code>
      <button type="button" className={styles.textButton} onClick={copy} aria-label={`Copy reference ${id}`}>
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

export function NoteLine({ note }: { note?: Note }) {
  if (!note) return null;
  return (
    <p className={styles.note} data-tone={note.tone} role={note.tone === "error" ? "alert" : "status"}>
      {note.text}
    </p>
  );
}
