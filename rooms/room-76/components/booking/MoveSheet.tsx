'use client';
// Change the dates of a confirmed stay. Its own nights count as free.
import { useEffect, useRef, useState } from 'react';
import type { Booking } from './api';
import Calendar, { DateFields, isTaken, Legend, useChoiceInView } from './Calendar';
import { useDesk, useEscape } from './desk';
import { eachNight, money, nightList, plural, stayLabel } from './format';
import { pick, type Selection } from './picking';

interface Props {
  /** The live entry: it may change while the sheet is open. */
  booking: Booking;
  month: string;
  count: number;
  selection: Selection;
  onSelection(selection: Selection): void;
  onMonth(month: string): void;
  onClose(): void;
  onSave(booking: Booking, checkIn: string, checkOut: string): Promise<string | null>;
}

export default function MoveSheet({ booking, month, count, selection, onSelection, onMonth, onClose, onSave }: Props) {
  const { ledger, today } = useDesk();
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const page = useChoiceInView();
  useEscape(true, onClose);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  const own = { from: booking.checkIn, to: booking.checkOut };
  const { checkIn, checkOut, stage } = selection;
  const complete = !!checkIn && !!checkOut;
  const nights = complete ? eachNight(checkIn, checkOut) : [];
  const taken = nights.filter((n) => isTaken(n, ledger.nights, own));
  const unknown = nights.some((n) => ledger.nights[n] === undefined && !(n >= own.from && n < own.to));
  const same = checkIn === booking.checkIn && checkOut === booking.checkOut;
  const movable = booking.status === 'confirmed';
  const busy = ledger.busy.has(`move:${booking.id}`);
  const ready = movable && complete && !same && !taken.length && !unknown && !busy;

  const price = ledger.room?.pricePerNight;
  const total = price !== undefined && complete ? nights.length * price : null;
  const difference = total === null ? 0 : total - booking.totalPrice;
  const before = eachNight(booking.checkIn, booking.checkOut).length;

  const save = async () => {
    if (!ready) return;
    setError(null);
    setError(await onSave(booking, checkIn, checkOut));
  };

  return (
    <section className="nl-sheet" aria-labelledby="nl-move-title">
      <div className="nl-sheet-head">
        <button type="button" className="nl-back" data-act="move-back" aria-label="Back to the ledger" title="Back (Esc)" onClick={onClose}>
          ‹
        </button>
        <h2 id="nl-move-title" ref={heading} tabIndex={-1}>Change dates</h2>
        <p>
          {booking.guestName} · now {stayLabel(booking.checkIn, booking.checkOut)} · {plural(before, 'night')} ·{' '}
          {money(booking.totalPrice)}
        </p>
      </div>

      <div ref={page} className="nl-body">
        <DateFields
          selection={selection}
          onStage={(next) => {
            setNote(null);
            onSelection({ ...selection, stage: next });
          }}
        />
        <Calendar
          month={month}
          count={count}
          today={today}
          nights={ledger.nights}
          own={own}
          selection={selection}
          onPick={(date) => {
            const next = pick(selection, date);
            setNote(next.note);
            setError(null);
            onSelection(next.selection);
          }}
          onMonth={onMonth}
        />
        <Legend own />
        <div className="nl-hint">
          <p aria-live="polite">
            {note ??
              (stage === 'depart' && checkIn
                ? 'Now choose the morning you leave.'
                : 'Choose a new arrival, or press Departure to move only that.')}
          </p>
        </div>
      </div>

      <div className="nl-dock">
        <div className="nl-sum" aria-live="polite">
          {complete && total !== null && price !== undefined ? (
            <>
              <span className="nl-sum-formula">
                {plural(nights.length, 'night')} × {money(price)}
              </span>
              <span className="nl-sum-eq">=</span>
              <span className="nl-sum-total">{money(total)}</span>
              {!same && difference !== 0 && (
                <span className={`nl-sum-diff${difference > 0 ? ' nl-sum-diff--more' : ''}`}>
                  {difference > 0 ? '+' : '−'}
                  {money(Math.abs(difference))}
                </span>
              )}
            </>
          ) : (
            <span className="nl-sum-idle">Choose the new nights</span>
          )}
        </div>
        {taken.length > 0 && (
          <p className="nl-clash" role="status">
            Someone else has <strong>{nightList(taken)}</strong>. Your present dates stay as they are until you pick
            free nights.
          </p>
        )}
        {!movable && <p className="nl-error" role="alert">This stay is no longer confirmed, so it cannot be moved.</p>}
        {error && <p className="nl-error" role="alert">{error}</p>}
        <div className="nl-buttons nl-buttons--two">
          <button type="button" className="nl-btn nl-btn--primary" data-act="move-save" aria-disabled={!ready} data-busy={busy || undefined} onClick={save}>
            {busy ? 'Amending…' : 'Save new dates'}
          </button>
          <button type="button" className="nl-btn nl-btn--brass" data-act="move-keep" onClick={onClose}>
            Keep current dates
          </button>
        </div>
      </div>
    </section>
  );
}
