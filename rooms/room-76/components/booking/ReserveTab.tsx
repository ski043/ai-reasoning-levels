'use client';
// Choose the nights, sign your name.
import { useRef, useState, type KeyboardEvent } from 'react';
import Calendar, { DateFields, isTaken, Legend, useChoiceInView } from './Calendar';
import { useDesk } from './desk';
import { daysBetween, eachNight, longDate, money, monthOf, nightList, plural } from './format';
import { pick, type Selection } from './picking';

export type BookMode = 'book' | 'hold' | 'wait';

// What cancelling returns, for an arrival a week or more away, within a week, or within two days.
const TERMS = [
  'Free cancellation until seven days before arrival; half until two.',
  'Arriving within a week: cancelling refunds half.',
  'Arriving within two days: no refund on cancelling.',
];
// The same for a place on the waiting list, where the booking does not exist yet.
const WAITING_TERMS = [
  'Once confirmed: free cancellation until seven days before arrival; half until two.',
  'Once confirmed, cancelling refunds half until two days before arrival, then nothing.',
  'Once confirmed, cancelling this close to arrival refunds nothing.',
];

interface Props {
  month: string;
  count: number;
  selection: Selection;
  onSelection(selection: Selection): void;
  onMonth(month: string): void;
  name: string;
  onName(name: string): void;
  /** Resolves to an error message, or null when it worked (or was already on its way). */
  onBook(mode: BookMode): Promise<string | null>;
}

const LABELS: Record<BookMode, string> = {
  book: 'Book now',
  hold: 'Hold for a few minutes',
  wait: 'Join the waiting list',
};

export default function ReserveTab({ month, count, selection, onSelection, onMonth, name, onName, onBook }: Props) {
  const { ledger, today } = useDesk();
  const [note, setNote] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<{ text: string; stay: string } | null>(null);
  const [sending, setSending] = useState<BookMode | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const page = useChoiceInView();

  const { checkIn, checkOut, stage } = selection;
  const complete = !!checkIn && !!checkOut;
  const stayKey = `${checkIn}/${checkOut}`;
  const nights = complete ? eachNight(checkIn, checkOut) : [];
  const taken = nights.filter((night) => isTaken(night, ledger.nights));
  const unknown = nights.some((night) => ledger.nights[night] === undefined);
  const clash = taken.length > 0;
  const price = ledger.room?.pricePerNight;
  const lead = checkIn ? daysBetween(today, checkIn) : 0;
  const busy = ledger.busy.has('create');

  const enabled: Record<BookMode, boolean> = {
    book: complete && !clash && !unknown && !busy,
    hold: complete && !clash && !unknown && !busy,
    wait: complete && clash && !busy,
  };

  const submit = async (mode: BookMode) => {
    if (!enabled[mode]) return;
    const trimmed = name.trim();
    const problem = !trimmed
      ? 'Please sign the ledger with your name first.'
      : [...trimmed].length > 100
        ? 'A name can be at most 100 characters.'
        : null;
    setNameError(problem);
    if (problem) {
      nameInput.current?.focus();
      return;
    }
    setError(null);
    setSending(mode);
    const message = await onBook(mode);
    setSending(null);
    if (message) setError({ text: message, stay: stayKey });
  };

  const onNameKey = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void submit(clash ? 'wait' : 'book');
  };

  const onPick = (date: string) => {
    const next = pick(selection, date);
    setNote(next.note);
    setError(null);
    onSelection(next.selection);
  };

  let hint: string;
  if (note) hint = note;
  else if (!checkIn) hint = 'Choose the night you arrive.';
  else if (!checkOut || stage === 'depart') {
    hint = isTaken(checkIn, ledger.nights)
      ? 'That night is spoken for. Choose a departure to join the waiting list.'
      : 'Now choose the morning you leave.';
  } else hint = 'Press Arrival or Departure to change one, or simply start again.';

  const button = (mode: BookMode, style: string) => (
    <button
      type="button"
      className={`nl-btn ${style}`}
      data-act={mode}
      aria-disabled={!enabled[mode]}
      data-busy={(busy && sending === mode) || undefined}
      title={mode === 'wait' && complete && !clash && !unknown ? 'Every night is free: there is nothing to wait for.' : undefined}
      onClick={() => submit(mode)}
    >
      {busy && sending === mode ? 'Writing it down…' : LABELS[mode]}
    </button>
  );

  return (
    <>
      <div ref={page} className="nl-body nl-reserve">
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
          selection={selection}
          onPick={onPick}
          onMonth={onMonth}
        />
        <Legend />
        <div className="nl-hint">
          <p aria-live="polite">{hint}</p>
          {(checkIn || month !== monthOf(today)) && (
            <button
              type="button"
              className="nl-link"
              data-act="clear"
              onClick={() => {
                setNote(null);
                setError(null);
                onSelection({ checkIn: null, checkOut: null, stage: 'start' });
                onMonth(monthOf(today));
              }}
            >
              Start over
            </button>
          )}
        </div>
      </div>

      <div className="nl-dock">
        <div className="nl-sum" aria-live="polite">
          {complete ? (
            price !== undefined ? (
              <>
                <span className="nl-sum-formula">
                  {plural(nights.length, 'night')} × {money(price)}
                </span>
                <span className="nl-sum-eq">=</span>
                <span className="nl-sum-total">{money(nights.length * price)}</span>
              </>
            ) : (
              <span className="nl-sum-formula">{plural(nights.length, 'night')}</span>
            )
          ) : (
            <span className="nl-sum-idle">
              {checkIn ? `Arriving ${longDate(checkIn)}` : price !== undefined ? `${money(price)} a night, up to thirty nights` : 'Up to thirty nights'}
            </span>
          )}
        </div>

        {clash && (
          <p className="nl-clash" role="status">
            {taken.length === 1 ? (
              <>
                The night of <strong>{nightList(taken)}</strong> is already taken
              </>
            ) : (
              <>
                {taken.length} of these nights are already taken (<strong>{nightList(taken)}</strong>)
              </>
            )}
            , so this stay cannot be booked or held. Join the waiting list and it confirms itself the moment{' '}
            {nights.length === 1 ? 'the night is' : `all ${nights.length} nights are`} free.
          </p>
        )}
        {complete && unknown && !clash && <p className="nl-wait">Checking the ledger for those nights…</p>}

        <label className="nl-name">
          <span className="nl-label">Guest name</span>
          <input
            ref={nameInput}
            className="nl-input nl-input--sign"
            value={name}
            placeholder="Sign here"
            autoComplete="name"
            maxLength={120}
            aria-invalid={!!nameError}
            onChange={(e) => {
              onName(e.target.value);
              setNameError(null);
            }}
            onKeyDownCapture={onNameKey}
          />
        </label>
        {nameError && <p className="nl-error" role="alert">{nameError}</p>}
        {error && error.stay === stayKey && <p className="nl-error" role="alert">{error.text}</p>}

        <div className={`nl-buttons${clash ? ' nl-buttons--clash' : ''}`}>
          {button('book', 'nl-btn--primary')}
          {button('hold', 'nl-btn--brass')}
          {button('wait', clash ? 'nl-btn--wine' : 'nl-btn--ghost')}
        </div>
        {price !== undefined && complete && lead >= 0 && (
          <p className="nl-terms">{(clash ? WAITING_TERMS : TERMS)[lead >= 7 ? 0 : lead >= 2 ? 1 : 2]}</p>
        )}
      </div>
    </>
  );
}
