'use client';
// "My stays" (what this browser has written) and the "Front desk" (the whole ledger).
import { Fragment, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Booking, BookingStatus } from './api';
import { useDesk, useEscape } from './desk';
import { longDate } from './format';
import { Rule } from './ornaments';
import StayCard from './StayCard';

/** Runs `go` on Enter; forms are avoided so that sandboxed iframes behave too. */
const onEnter = (go: () => void) => (event: KeyboardEvent) => {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
  event.preventDefault();
  go();
};

function Waiting() {
  return <p className="nl-empty">Opening the ledger…</p>;
}

function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="nl-empty">
      <span className="nl-bell" aria-hidden />
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export function StaysTab({ onFound, onReserve }: { onFound(id: string): void; onReserve(): void }) {
  const { ledger, today } = useDesk();
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);
  const finding = ledger.busy.has('find');

  const find = async () => {
    const id = reference.trim();
    if (!id) return setError('Enter the reference from your confirmation.');
    // "." and ".." would be swallowed by the address itself.
    if (/^\.+$/.test(id)) return setError('No entry in the ledger bears that reference.');
    setError(null);
    const result = await ledger.find(id);
    if (!result) return;
    if (result.ok) {
      setReference('');
      onFound(result.data.id);
    } else {
      setError(result.status === 404 ? 'No entry in the ledger bears that reference.' : result.error);
    }
  };

  const mine = (ledger.bookings ?? []).filter((b) => ledger.mine.includes(b.id));

  // Promoted first, then what needs attention, then what is coming, then history.
  const rank = (b: Booking) => {
    if (b.status === 'confirmed' && ledger.promoted.includes(b.id)) return 0;
    if (b.status === 'held') return 1;
    if (b.status === 'confirmed') return b.checkOut > today ? 2 : 4;
    if (b.status === 'waiting') return b.checkIn >= today ? 3 : 4;
    return 5;
  };
  const sorted = [...mine].sort(
    (a, b) => rank(a) - rank(b) || (rank(a) < 4 ? a.checkIn.localeCompare(b.checkIn) : b.checkIn.localeCompare(a.checkIn)),
  );
  const firstPast = sorted.find((b) => rank(b) >= 4)?.id;

  return (
    <div className="nl-body">
      <div className="nl-find">
        <label className="nl-label" htmlFor="nl-reference">Find a booking by reference</label>
        <div className="nl-find-row">
          <input
            id="nl-reference"
            className="nl-input"
            value={reference}
            placeholder="Paste a reference"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setReference(e.target.value)}
            onKeyDownCapture={onEnter(find)}
          />
          <button type="button" className="nl-btn nl-btn--brass" data-act="find" aria-disabled={finding} data-busy={finding || undefined} onClick={find}>
            {finding ? 'Searching…' : 'Find'}
          </button>
        </div>
        {error && <p className="nl-error" role="alert">{error}</p>}
      </div>

      <Rule />

      {!ledger.bookings ? (
        <Waiting />
      ) : !sorted.length ? (
        <Empty title="No entries yet">
          <p>Stays you book from this browser are written here.</p>
          <button type="button" className="nl-btn nl-btn--primary" onClick={onReserve}>Reserve a night</button>
        </Empty>
      ) : (
        // One flat list, so a card keeps its identity when it changes section.
        <div className="nl-list">
          {sorted.map((booking) => (
            <Fragment key={booking.id}>
              {booking.id === firstPast && <h2 className="nl-section">Earlier entries</h2>}
              <StayCard booking={booking} />
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

type Filter = 'all' | BookingStatus;
const FILTERS: Filter[] = ['all', 'confirmed', 'held', 'waiting', 'cancelled', 'expired'];
const CHIP_WORDS: Record<Filter, string> = {
  all: 'All',
  confirmed: 'Confirmed',
  held: 'Held',
  waiting: 'Waiting',
  cancelled: 'Cancelled',
  expired: 'Lapsed',
};

export function DeskTab() {
  const { ledger, today } = useDesk();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const all = ledger.bookings;
  // Escape clears a search before it closes the panel.
  useEscape(query !== '', () => setQuery(''));

  const needle = query.trim().toLowerCase();
  const shown = (all ?? [])
    .map((booking, index) => ({ booking, entry: index + 1 }))
    .filter(({ booking }) => filter === 'all' || booking.status === filter)
    .filter(
      ({ booking }) =>
        !needle ||
        [booking.guestName, booking.id, booking.checkIn, booking.checkOut, longDate(booking.checkIn)].some((text) =>
          text.toLowerCase().includes(needle),
        ),
    )
    .reverse();

  return (
    <div className="nl-body">
      <p className="nl-lede">
        Every entry in the hotel’s book, newest first. Today is {today && longDate(today)} (UTC).
      </p>
      <input
        className="nl-input nl-search"
        type="search"
        value={query}
        placeholder="Search by guest, date or reference"
        aria-label="Search the ledger"
        autoComplete="off"
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="nl-chips" role="group" aria-label="Show">
        {FILTERS.map((name) => {
          const count = (all ?? []).filter((b) => name === 'all' || b.status === name).length;
          return (
            <button
              key={name}
              type="button"
              className="nl-chip"
              data-filter={name}
              aria-pressed={filter === name}
              onClick={() => setFilter(name)}
            >
              {CHIP_WORDS[name]} <span>{count}</span>
            </button>
          );
        })}
      </div>

      {!all ? (
        <Waiting />
      ) : !shown.length ? (
        <Empty title={all.length ? 'Nothing matches' : 'The book is blank'}>
          <p>{all.length ? 'Try another name, date or filter.' : 'No one has reserved the suite yet.'}</p>
        </Empty>
      ) : (
        <div className="nl-list">
          {shown.map(({ booking, entry }) => (
            <StayCard key={booking.id} booking={booking} entry={entry} />
          ))}
        </div>
      )}
    </div>
  );
}
