import { useEffect, useRef, useState } from "react";
import { isLive, type Booking } from "./api";
import { daysBetween, formatRange, money, plural, refundPreview } from "./dates";
import { Countdown, NoteLine, Reference, Stamp } from "./parts";
import { reveal } from "./reveal";
import type { LedgerState } from "./useLedger";
import styles from "./Ledger.module.css";

export default function StaysPage({ s, active }: { s: LedgerState; active: boolean }) {
  const [reference, setReference] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const known = s.entries.map((e) => ({ id: e.id, booking: s.books[e.id] }));
  const found = known.flatMap((k) => (k.booking ? [k.booking] : []));
  const current = found
    .filter((b) => isLive(b, s.today))
    .sort((a, b) => Number(b.status === "held") - Number(a.status === "held") || a.checkIn.localeCompare(b.checkIn));
  const closed = found.filter((b) => !isLive(b, s.today)).reverse();
  const unread = known.filter((k) => !k.booking);
  const highlighted = s.highlight && s.books[s.highlight.id];

  useEffect(() => {
    if (!active || !s.highlight || !highlighted) return;
    const selector = `[data-booking="${CSS.escape(s.highlight.id)}"]`;
    const timer = setTimeout(() => reveal(list.current?.querySelector(selector) ?? null), 60);
    return () => clearTimeout(timer);
  }, [active, s.highlight, !!highlighted]); // eslint-disable-line react-hooks/exhaustive-deps

  const find = () => s.lookup(reference, () => setReference(""));

  return (
    <div ref={list}>
      {s.entries.length === 0 && (
        <div className={styles.blankPage}>
          <p>No entries yet.</p>
          <p>Stays booked from this browser are written here.</p>
          <button type="button" className={styles.secondary} onClick={() => s.showTab("reserve")}>
            Choose your nights
          </button>
        </div>
      )}

      {current.map((b) => (
        <StayCard key={b.id} s={s} booking={b} />
      ))}

      {unread.map(({ id, booking }) => (
        <article key={id} className={styles.card} data-missing={booking === null || undefined}>
          {booking === null ? (
            <>
              <p className={styles.cardText}>The hotel’s register has no booking with this reference any more.</p>
              <button type="button" className={styles.textButton} onClick={() => s.forget(id)}>
                Remove from my page
              </button>
            </>
          ) : (
            <p className={styles.cardText}>{s.trouble ? "Waiting for the front desk…" : "Turning to your entry…"}</p>
          )}
          <Reference id={id} />
        </article>
      ))}

      {closed.length > 0 && (
        <>
          <h3 className={styles.rule}>Closed entries</h3>
          {closed.map((b) => (
            <StayCard key={b.id} s={s} booking={b} />
          ))}
        </>
      )}

      <div className={styles.lookup}>
        <h3 className={styles.rule}>Booked elsewhere?</h3>
        <label htmlFor="ledger-lookup">Enter a booking reference to add that stay to this page.</label>
        <div className={styles.lookupRow}>
          <input
            id="ledger-lookup"
            value={reference}
            autoComplete="off"
            spellCheck={false}
            placeholder="Reference"
            onChange={(e) => {
              setReference(e.target.value);
              s.clearNote("lookup");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.repeat) {
                e.preventDefault();
                find();
              }
            }}
          />
          <button type="button" className={styles.secondary} disabled={s.busy !== null} onClick={find}>
            {s.busy === "lookup" ? "Searching…" : "Find stay"}
          </button>
        </div>
        <NoteLine note={s.notes.lookup} />
      </div>
    </div>
  );
}

function StayCard({ s, booking }: { s: LedgerState; booking: Booking }) {
  const { id, status, checkIn, checkOut } = booking;
  const [asking, setAsking] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const question = useRef<HTMLDivElement>(null);
  const nights = daysBetween(checkIn, checkOut);
  const working = s.busy !== null;
  const stayed = status === "confirmed" && checkOut <= s.today;
  /* Whether there is still something to call off. */
  const open = status === "held" || status === "waiting" || (status === "confirmed" && !stayed);
  const live = isLive(booking, s.today);

  useEffect(() => {
    if (!asking) return;
    keepButton.current?.focus({ preventScroll: true });
    reveal(question.current);
  }, [asking]);

  /* The question no longer applies if the booking closed in the meantime. */
  useEffect(() => {
    if (!open) setAsking(false);
  }, [open]);

  const keep = () => {
    setAsking(false);
    requestAnimationFrame(() => cancelButton.current?.focus({ preventScroll: true }));
  };

  const cancelLabel = status === "waiting" ? "Leave the waiting list" : status === "held" ? "Release the hold" : "Cancel stay";

  return (
    <article className={styles.card} data-booking={id} data-status={status} data-highlight={s.highlight?.id === id || undefined}>
      <div className={styles.slipHead}>
        <div>
          <p className={styles.dates}>{formatRange(checkIn, checkOut)}</p>
          <p className={styles.sub}>
            {plural(nights, "night")} · {booking.guestName}
          </p>
        </div>
        <Stamp status={status} label={stayed ? "Stayed" : undefined} />
      </div>

      <dl className={styles.ledgerLines}>
        <div>
          <dt>{status === "confirmed" ? "Total" : status === "held" || status === "waiting" ? "Price" : "Was"}</dt>
          <dd>{money(booking.totalPrice)}</dd>
        </div>
        {status === "cancelled" && (
          <div className={styles.totalLine}>
            <dt>Refunded</dt>
            <dd>{money(booking.refundAmount)}</dd>
          </div>
        )}
      </dl>

      {status === "waiting" && (
        <p className={styles.cardText}>
          {checkIn < s.today
            ? "Its check-in day has passed, so it can no longer be confirmed."
            : "You are on the waiting list. It turns to Confirmed by itself the moment all these nights are free."}
        </p>
      )}
      {status === "expired" && <p className={styles.cardText}>The hold ran out. Nothing was charged.</p>}
      {stayed && <p className={styles.cardText}>You have slept these nights. She remembers you.</p>}

      {status === "held" && booking.holdExpiresAt && (
        <div className={styles.holdRow}>
          <p>
            <span className={styles.label}>Held for another</span>
            <Countdown until={booking.holdExpiresAt} className={styles.clock} />
          </p>
          <button type="button" className={styles.primary} disabled={working} onClick={() => s.confirm(id)}>
            {s.busy === `confirm:${id}` ? "Writing…" : "Confirm"}
          </button>
        </div>
      )}

      {!asking && (
        <div className={styles.cardActions}>
          {status === "confirmed" && !stayed && (
            <button
              type="button"
              className={styles.secondary}
              disabled={working}
              data-active={s.changing === id || undefined}
              onClick={() => s.startChange(booking)}
            >
              Change dates
            </button>
          )}
          {open && (
            <button
              ref={cancelButton}
              type="button"
              className={styles.quietDanger}
              disabled={working}
              onClick={() => setAsking(true)}
            >
              {cancelLabel}
            </button>
          )}
          {!live && (
            <>
              <button type="button" className={styles.secondary} onClick={() => s.bookAgain(booking)}>
                {checkIn >= s.today ? "Try these nights again" : "Book again"}
              </button>
              <button type="button" className={styles.textButton} onClick={() => s.forget(id)}>
                Remove from my page
              </button>
            </>
          )}
        </div>
      )}

      {asking && open && (
        <div
          ref={question}
          className={styles.question}
          role="alertdialog"
          aria-label={cancelLabel}
          aria-describedby={`cancel-${id}`}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              keep();
            }
          }}
        >
          <CancelTerms id={`cancel-${id}`} booking={booking} today={s.today} />
          <div className={styles.cardActions}>
            <button
              type="button"
              className={styles.danger}
              disabled={working}
              onClick={() => s.cancel(id, () => setAsking(false))}
            >
              {s.busy === `cancel:${id}` ? "Writing…" : status === "waiting" ? "Yes, leave the list" : "Yes, cancel it"}
            </button>
            <button ref={keepButton} type="button" className={styles.secondary} onClick={keep}>
              {status === "waiting" ? "Stay on the list" : "Keep it"}
            </button>
          </div>
        </div>
      )}

      <Reference id={id} />
      <NoteLine note={s.notes[id]} />
    </article>
  );
}

function CancelTerms({ id, booking, today }: { id: string; booking: Booking; today: string }) {
  if (booking.status === "waiting") {
    return (
      <p id={id}>
        <strong>Give up your place on the waiting list?</strong> Nothing has been charged, so there is nothing to refund.
      </p>
    );
  }
  if (booking.status === "held") {
    return (
      <p id={id}>
        <strong>Let this hold go?</strong> Nothing has been charged. The nights return to the calendar.
      </p>
    );
  }
  const { days, amount } = refundPreview(booking.totalPrice, booking.checkIn, today);
  const why =
    days >= 7
      ? `Check-in is ${days} days away (7 or more), so all of it comes back.`
      : days >= 2
        ? `Check-in is ${days} days away (2 to 6), so half comes back.`
        : days === 1
          ? "Check-in is tomorrow, so nothing is refunded."
          : days === 0
            ? "Check-in is today, so nothing is refunded."
            : "This stay has already begun, so nothing is refunded.";
  return (
    <div id={id}>
      <p>
        <strong>Cancel this stay?</strong> {why}
      </p>
      <p className={styles.refund}>
        <span>Your refund</span>
        <span>
          {money(amount)} <small>of {money(booking.totalPrice)}</small>
        </span>
      </p>
    </div>
  );
}
