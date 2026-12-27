/** One stay as it stands in the register, with everything that can still be done about it. */
import { useCallback, useEffect, useRef, useState } from "react";
import { desk, type Booking } from "../api";
import { Countdown } from "../Countdown";
import { stays } from "../stays";
import { clock, daysBetween, longDate, money, nights, refund, today } from "../words";
import type { Stretch } from "./Calendar";
import type { Play } from "./Desk";
import css from "./Desk.module.css";

export const STATUS: Record<Booking["status"], string> = { held: "On hold", confirmed: "Confirmed", waiting: "Waiting list", cancelled: "Cancelled", expired: "Ran out" };

type Props = {
  stay: Booking;
  /** Written a moment ago: the name is still being signed. */
  fresh?: boolean;
  onChanged: () => void;
  onMove: () => void;
  onAgain: (dates: Stretch) => void;
  play: Play;
  children?: React.ReactNode;
};

export function Entry({ stay, fresh = false, onChanged, onMove, onAgain, play, children }: Props) {
  const { id, status, checkIn, checkOut } = stay;
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState("");
  const [copied, setCopied] = useState(false);
  const [first] = useState(status);
  const changed = status !== first, signing = fresh && !changed;
  const article = useRef<HTMLElement>(null);

  // the button that was just used may be gone, and then the keyboard would go on behind the book
  useEffect(() => {
    if (document.activeElement === document.body) article.current?.focus({ preventScroll: true });
  }, [asking, status]);

  // the stamp is heard when it comes down on the page, not when one only turns to it
  useEffect(() => {
    if (!signing && !changed) return;
    const stamp = setTimeout(() => play("stamp"), signing ? 1150 : 60);
    return () => clearTimeout(stamp);
  }, [status, signing, changed, play]);

  const over = useCallback(() => void setTimeout(() => { void stays.refresh(); onChanged(); }, 250), [onChanged]);

  async function act(work: (id: string) => Promise<Booking>) {
    setBusy(true);
    setRefused("");
    try {
      stays.keep(await work(id));
    } catch (error) {
      setRefused((error as Error).message);
      void stays.refresh();
    } finally {
      setBusy(false);
      setAsking(false);
      onChanged();
    }
  }
  const copy = () => navigator.clipboard?.writeText(id).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }, () => {});

  const back = refund(stay), days = daysBetween(today(), checkIn);
  return (
    <article ref={article} tabIndex={-1} className={css.entry} data-fresh={signing} data-changed={changed} aria-label={`Stay of ${stay.guestName}`}>
      <p key={status} className={css.stamp} data-status={status} role="status">{STATUS[status]}</p>
      <h2 className={css.signed}>{stay.guestName}</h2>
      <dl className={css.lines}>
        <div><dt>Arrival</dt><dd>{longDate(checkIn)}</dd></div>
        <div><dt>Departure</dt><dd>{longDate(checkOut)}</dd></div>
        <div><dt>{nights(daysBetween(checkIn, checkOut))}</dt><dd className={css.sum}>{money(stay.totalPrice)}</dd></div>
        {status === "cancelled" && <div><dt>Refund</dt><dd className={css.sum}>{money(stay.refundAmount)}</dd></div>}
        <div>
          <dt>Reference</dt>
          <dd className={css.reference}><span>{id}</span>{"clipboard" in globalThis.navigator && <button type="button" onClick={copy}>{copied ? "Copied" : "Copy"}</button>}</dd>
        </div>
      </dl>

      {status === "held" && stay.holdExpiresAt && (
        <p className={css.aside}>Nobody else can have these nights until {clock(stay.holdExpiresAt)}. You have <b><Countdown until={stay.holdExpiresAt} onOver={over} /></b> left to decide.</p>
      )}
      {status === "waiting" && <p className={css.aside}>{checkIn < today() ? "The day of arrival has passed, so nothing can come free any more." : "You are on the waiting list. As soon as all your nights are free, the stay is confirmed for you."}</p>}
      {status === "expired" && <p className={css.aside}>The hold has run out, and the nights are open to everyone again.</p>}
      {asking && (
        <p className={css.aside} role="alert">
          {status === "waiting" ? "You would lose your place in the list." : back === stay.totalPrice ? `You arrive in ${days} days, so you would get everything back: ${money(back)}.`
            : back > 0 ? `You arrive in ${days} days, so you would get half of it back: ${money(back)}.` : `You arrive ${days <= 0 ? "today" : "tomorrow"}, so you would get nothing back.`}
        </p>
      )}
      {refused && <p className={css.alarm} role="alert">{refused}</p>}

      <div className={css.acts}>
        {asking ? (
          <>
            <button type="button" data-grave disabled={busy} onClick={() => act(desk.cancel)}>{status === "waiting" ? "Leave the list" : "Cancel the stay"}</button>
            <button type="button" data-second disabled={busy} onClick={() => setAsking(false)}>Keep it</button>
          </>
        ) : (
          <>
            {status === "held" && <button type="button" disabled={busy} onClick={() => act(desk.confirm)}>Confirm the stay</button>}
            {status === "held" && <button type="button" data-second disabled={busy} onClick={() => act(desk.cancel)}>Let it go</button>}
            {status === "confirmed" && <button type="button" disabled={busy} onClick={onMove}>Change the dates</button>}
            {status === "confirmed" && <button type="button" data-second disabled={busy} onClick={() => setAsking(true)}>Cancel the stay</button>}
            {status === "waiting" && <button type="button" data-second disabled={busy} onClick={() => setAsking(true)}>Leave the waiting list</button>}
            {(status === "expired" || status === "cancelled") && <button type="button" onClick={() => onAgain(checkIn >= today() ? { from: checkIn, to: checkOut } : { from: null, to: null })}>Book {checkIn >= today() ? "these nights" : "a stay"} again</button>}
          </>
        )}
        {children}
      </div>
    </article>
  );
}
