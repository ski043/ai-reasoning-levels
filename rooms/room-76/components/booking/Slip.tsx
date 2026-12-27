'use client';
// The porter's receipt: what appears, freshly stamped, after a new entry is written.
import { useEffect, useRef, useState } from 'react';
import type { Booking } from './api';
import { useDesk, useEscape } from './desk';
import { daysBetween, longDate, money, plural, shortDate } from './format';
import { Reference, Stamp } from './ornaments';
import { HoldClock } from './StayCard';

const COPY = {
  confirmed: { word: 'CONFIRMED', title: 'The suite is yours', text: 'The porter has written you into the ledger.' },
  held: { word: 'HELD', title: 'The nights are held', text: 'Confirm before the hourglass empties, or they return to the ledger.' },
  waiting: {
    word: 'WAITING',
    title: 'You are on the list',
    text: 'The moment every one of your nights falls free, the porter confirms them for you.',
  },
  cancelled: { word: 'CANCELLED', title: 'This entry was cancelled', text: '' },
  expired: { word: 'LAPSED', title: 'The hold has lapsed', text: 'Its nights went back into the ledger.' },
};

export default function Slip({ booking, onClose, onStays }: { booking: Booking; onClose(): void; onStays(): void }) {
  const desk = useDesk();
  const { ledger, today } = desk;
  const [error, setError] = useState<string | null>(null);
  const main = useRef<HTMLButtonElement>(null);
  const copy = COPY[booking.status];
  const nights = daysBetween(booking.checkIn, booking.checkOut);
  const confirming = ledger.busy.has(`confirm:${booking.id}`);
  useEscape(true, onClose);
  useEffect(() => main.current?.focus({ preventScroll: true }), [booking.status]);

  return (
    <div className="nl-slip" role="dialog" aria-labelledby="nl-slip-title" data-status={booking.status}>
      <div className="nl-slip-paper">
        <div className="nl-slip-seal">
          <Stamp key={copy.word} word={copy.word} date={shortDate(today)} />
          <span className="nl-sparks" key={`s${copy.word}`} aria-hidden>
            {Array.from({ length: 14 }, (_, i) => (
              <i key={i} style={{ '--a': `${(i * 360) / 14 + 8}deg`, '--d': `${86 + ((i * 37) % 46)}px` } as React.CSSProperties} />
            ))}
          </span>
        </div>
        <h2 id="nl-slip-title">{copy.title}</h2>
        {copy.text && <p className="nl-slip-text">{copy.text}</p>}

        <dl className="nl-slip-facts">
          <div><dt>Guest</dt><dd>{booking.guestName}</dd></div>
          <div><dt>Arrival</dt><dd>{longDate(booking.checkIn)}</dd></div>
          <div><dt>Departure</dt><dd>{longDate(booking.checkOut)}</dd></div>
          <div>
            <dt>{booking.status === 'waiting' ? 'Price' : 'Total'}</dt>
            <dd>{money(booking.totalPrice)} <small>for {plural(nights, 'night')}</small></dd>
          </div>
        </dl>

        {booking.status === 'held' && booking.holdExpiresAt && (
          <p className="nl-note">
            <HoldClock until={booking.holdExpiresAt} />
          </p>
        )}
        <Reference id={booking.id} />
        {error && <p className="nl-error" role="alert">{error}</p>}

        <div className="nl-actions nl-actions--centre">
          {booking.status === 'held' ? (
            <>
              <button
                ref={main}
                type="button"
                className="nl-btn nl-btn--primary"
                data-act="slip-confirm"
                aria-disabled={confirming}
                data-busy={confirming || undefined}
                onClick={async () => setError(await desk.confirm(booking))}
              >
                {confirming ? 'Confirming…' : 'Confirm now'}
              </button>
              <button type="button" className="nl-btn nl-btn--brass" data-act="slip-stays" onClick={onStays}>
                Decide later
              </button>
            </>
          ) : (
            <>
              <button ref={main} type="button" className="nl-btn nl-btn--primary" data-act="slip-stays" onClick={onStays}>
                See my stays
              </button>
              <button type="button" className="nl-btn nl-btn--brass" data-act="slip-close" onClick={onClose}>
                Another booking
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
