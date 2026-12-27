'use client';
// One entry in the ledger, with whatever can still be done about it.
import { useEffect, useRef, useState } from 'react';
import { serverNow, type Booking, type BookingStatus } from './api';
import { useDesk, useEscape } from './desk';
import { clockFace, dayOfMonth, daysBetween, eachNight, money, plural, refundIfCancelled, shortDate, shortMonth, yearOf } from './format';
import { Reference, Stamp } from './ornaments';

export const STATUS_WORDS: Record<BookingStatus, string> = {
  held: 'Held',
  confirmed: 'Confirmed',
  waiting: 'Waiting list',
  cancelled: 'Cancelled',
  expired: 'Hold lapsed',
};

export function StatusBadge({ status }: { status: BookingStatus }) {
  return <span className={`nl-badge nl-badge--${status}`}>{STATUS_WORDS[status]}</span>;
}

/** Counts a hold down, and asks the server for news the moment it runs out. */
export function HoldClock({ until }: { until: string }) {
  const { ledger } = useDesk();
  const [now, setNow] = useState(serverNow);
  const asked = useRef(0);
  const refresh = ledger.refresh;
  const end = Date.parse(until);

  useEffect(() => {
    const tick = () => {
      const time = serverNow();
      setNow(time);
      if (time >= end && time - asked.current > 1500) {
        asked.current = time;
        void refresh();
      }
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [end, refresh]);

  const left = end - now;
  return (
    <span className={`nl-clock${left < 60_000 ? ' nl-clock--urgent' : ''}`}>
      <span className="nl-hourglass" aria-hidden />
      {left > 0 ? (
        <>
          Held for <time role="timer">{clockFace(left)}</time> more
        </>
      ) : (
        'The hold is running out…'
      )}
    </span>
  );
}

function cancelTerms(booking: Booking, today: string): { text: string; yes: string; no: string } {
  if (booking.status === 'held') {
    return { text: 'The hold will be released and its nights returned to the ledger.', yes: 'Yes, release it', no: 'Keep holding' };
  }
  if (booking.status === 'waiting') {
    return { text: 'This place in the queue will be given up.', yes: 'Yes, leave the list', no: 'Stay in line' };
  }
  const days = daysBetween(today, booking.checkIn);
  const refund = refundIfCancelled(booking.totalPrice, booking.checkIn, today);
  const when =
    days > 1 ? `Check-in is ${days} days away` : days === 1 ? 'Check-in is tomorrow' : days === 0 ? 'Check-in is today' : 'Check-in has passed';
  const what =
    days >= 7
      ? `so all ${money(refund)} will be refunded.`
      : days >= 2
        ? `so half will be refunded: ${money(refund)}.`
        : 'so nothing will be refunded.';
  return { text: `${when}, ${what}`, yes: 'Yes, cancel the stay', no: 'Keep the stay' };
}

/** Where a waiting request stands, worked out from the whole ledger. */
function queueNote(booking: Booking, all: Booking[], today: string): string {
  if (booking.checkIn < today) return 'Its arrival date has passed, so this request can no longer be confirmed.';
  const nights = eachNight(booking.checkIn, booking.checkOut);
  const covers = (other: Booking, night: string) => night >= other.checkIn && night < other.checkOut;
  const blocked = nights.filter((night) =>
    all.some((o) => (o.status === 'held' || o.status === 'confirmed') && covers(o, night)),
  ).length;
  const position = all.findIndex((o) => o.id === booking.id);
  const ahead = all
    .slice(0, Math.max(0, position))
    .filter((o) => o.status === 'waiting' && o.checkIn >= today && nights.some((n) => covers(o, n))).length;
  const taken = blocked
    ? `${blocked} of ${plural(nights.length, 'night')} ${blocked === 1 ? 'is' : 'are'} taken at present. `
    : '';
  const line = ahead
    ? `${plural(ahead, 'earlier request')} ${ahead === 1 ? 'wants' : 'want'} some of the same nights. `
    : 'No earlier request wants these nights. ';
  return `${taken}${line}The porter confirms it automatically as soon as every night is free, oldest request first.`;
}

export default function StayCard({ booking, entry }: { booking: Booking; entry?: number }) {
  const desk = useDesk();
  const { ledger, today } = desk;
  const { id, status } = booking;
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const card = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLButtonElement>(null);

  const nights = daysBetween(booking.checkIn, booking.checkOut);
  const promoted = status === 'confirmed' && ledger.promoted.includes(id);
  const departed = status === 'confirmed' && booking.checkOut <= today;
  const lapsed = status === 'waiting' && booking.checkIn < today;
  const stamp = desk.stamps[id];
  const confirming = ledger.busy.has(`confirm:${id}`);
  const cancelling = ledger.busy.has(`cancel:${id}`);

  // A question about the old state is moot once the state changes. (A refusal message stays:
  // it usually explains why the state just changed.)
  useEffect(() => setAsking(false), [status]);

  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);

  useEffect(() => {
    if (desk.highlight === id) card.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [desk.highlight, id]);

  const dismiss = () => {
    setAsking(false);
    requestAnimationFrame(() => trigger.current?.focus());
  };
  useEscape(asking, dismiss);

  const confirm = async () => {
    setError(null);
    setError(await desk.confirm(booking));
  };
  const cancel = async () => {
    setError(null);
    const message = await desk.cancel(booking);
    setError(message);
    if (!message) setAsking(false);
  };

  const cancellable = status === 'confirmed' || status === 'held' || status === 'waiting';
  const terms = asking && cancellable ? cancelTerms(booking, today) : null;
  const cancelLabel = status === 'confirmed' ? 'Cancel stay' : status === 'held' ? 'Release hold' : 'Leave the list';
  const again = (status === 'cancelled' || status === 'expired') && booking.checkIn >= today;

  return (
    <article
      ref={card}
      className={`nl-card nl-card--${status}${promoted ? ' nl-card--promoted' : ''}${desk.highlight === id ? ' nl-card--found' : ''}${departed || lapsed ? ' nl-card--past' : ''}`}
      data-booking={id}
      data-status={status}
      aria-label={`${booking.guestName}, ${shortDate(booking.checkIn)} to ${shortDate(booking.checkOut)}, ${STATUS_WORDS[status]}`}
    >
      {promoted && (
        <div className="nl-ribbon">
          <span>✦ Off the waiting list — {ledger.mine.includes(id) ? 'the room is yours' : 'now confirmed'}</span>
          <button type="button" onClick={() => ledger.acknowledge(id)}>Noted</button>
        </div>
      )}

      <div className="nl-tile" aria-hidden>
        <span className="nl-tile-month">{shortMonth(booking.checkIn)}</span>
        <span className="nl-tile-day">{dayOfMonth(booking.checkIn)}</span>
        <span className="nl-tile-year">{yearOf(booking.checkIn)}</span>
      </div>

      <div className="nl-card-main">
        <div className="nl-card-head">
          <h3 title={booking.guestName}>{booking.guestName}</h3>
          <StatusBadge status={status} />
        </div>
        <p className="nl-card-dates">
          {shortDate(booking.checkIn)} <span aria-label="to">→</span> {shortDate(booking.checkOut)}
          {yearOf(booking.checkOut) !== yearOf(booking.checkIn) && ` ${yearOf(booking.checkOut)}`}
          <span className="nl-dot">·</span>
          {plural(nights, 'night')}
        </p>
        <p className="nl-card-total">
          <span>{money(booking.totalPrice)}</span>
          {departed && <em>Departed</em>}
          {entry !== undefined && <em className="nl-entry">Entry No. {entry}</em>}
        </p>
      </div>

      <div className="nl-card-foot">
        {status === 'held' && booking.holdExpiresAt && (
          <p className="nl-note">
            <HoldClock until={booking.holdExpiresAt} />
          </p>
        )}
        {status === 'waiting' && <p className="nl-note">{queueNote(booking, ledger.bookings ?? [], today)}</p>}
        {status === 'cancelled' && (
          <p className={`nl-note nl-refund${booking.refundAmount ? '' : ' nl-refund--none'}`}>
            {booking.refundAmount ? (
              <>
                Refunded <strong>{money(booking.refundAmount)}</strong>
                {booking.refundAmount === booking.totalPrice ? ' — in full' : ` of ${money(booking.totalPrice)}`}
              </>
            ) : (
              'No refund was due.'
            )}
          </p>
        )}
        {status === 'expired' && <p className="nl-note">The hold ran out and its nights went back into the ledger.</p>}

        <Reference id={id} />

        {error && <p className="nl-error" role="alert">{error}</p>}

        {terms ? (
          <div className="nl-ask" role="group" aria-label="Please confirm">
            <p>{terms.text}</p>
            <div className="nl-actions">
              <button type="button" className="nl-btn nl-btn--wine" data-act="cancel-yes" aria-disabled={cancelling} data-busy={cancelling || undefined} onClick={cancel}>
                {cancelling ? 'Striking it out…' : terms.yes}
              </button>
              <button type="button" className="nl-btn nl-btn--brass" data-act="cancel-no" ref={keep} onClick={dismiss}>
                {terms.no}
              </button>
            </div>
          </div>
        ) : (
          (cancellable || again) && (
            <div className="nl-actions">
              {status === 'held' && (
                <button type="button" className="nl-btn nl-btn--primary" data-act="confirm" aria-disabled={confirming} data-busy={confirming || undefined} onClick={confirm}>
                  {confirming ? 'Confirming…' : 'Confirm'}
                </button>
              )}
              {status === 'confirmed' && !departed && (
                <button type="button" className="nl-btn nl-btn--brass" data-act="move" onClick={() => desk.openMove(booking)}>
                  Change dates
                </button>
              )}
              {cancellable && (
                <button type="button" className="nl-btn nl-btn--ghost" data-act="cancel" ref={trigger} onClick={() => setAsking(true)}>
                  {cancelLabel}
                </button>
              )}
              {again && (
                <button type="button" className="nl-btn nl-btn--brass" data-act="again" onClick={() => desk.rebook(booking)}>
                  Choose these nights again
                </button>
              )}
            </div>
          )
        )}
      </div>

      {stamp && <Stamp key={stamp.n} word={stamp.word} date={shortDate(today)} className="nl-card-stamp" />}
    </article>
  );
}
