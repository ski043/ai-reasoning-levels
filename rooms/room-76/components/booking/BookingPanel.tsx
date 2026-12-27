'use client';
// The Night Porter's Ledger: the in-room booking desk, docked beside the 3D suite.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import './booking.css';
import type { Booking, Result } from './api';
import { DeskContext, type Desk, type StampMark } from './desk';
import { addDays, addMonths, daysBetween, money, monthOf, stayLabel } from './format';
import { DeskTab, StaysTab } from './Lists';
import MoveSheet from './MoveSheet';
import { Rule } from './ornaments';
import { EMPTY, MAX_NIGHTS, type Selection } from './picking';
import ReserveTab, { type BookMode } from './ReserveTab';
import Slip from './Slip';
import { KEYS, load, save } from './storage';
import { useLedger } from './useLedger';

export type BookingEvent = 'booked' | 'held' | 'waitlisted' | 'confirmed' | 'changed' | 'cancelled' | 'error';

type Tab = 'reserve' | 'mine' | 'desk';
const TABS: [Tab, string][] = [
  ['reserve', 'Reserve'],
  ['mine', 'My stays'],
  ['desk', 'Front desk'],
];

interface Toast {
  id: number;
  tone: 'good' | 'news' | 'bad';
  text: string;
  go?: Tab;
}

const EXIT_MS = 260;
const LOST =
  'The line dropped before the front desk answered. Please look at the Front desk before trying again.';
const message = (result: Result<unknown>) => (result.ok ? null : result.lost ? LOST : result.error);

export default function BookingPanel({
  open,
  onClose,
  onEvent,
}: {
  open: boolean;
  onClose: () => void;
  onEvent?: (e: BookingEvent) => void;
}) {
  // Stay on screen for a moment after `open` turns false, to slide away.
  const [wasOpen, setWasOpen] = useState(open);
  const [leaving, setLeaving] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    setLeaving(!open);
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(false), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  const present = open || leaving;

  const [tab, setTab] = useState<Tab>('reserve');
  const [selection, setSelection] = useState<Selection>(EMPTY);
  const [month, setMonth] = useState<string | null>(null);
  const [count, setCount] = useState(2);
  const [name, setName] = useState('');
  const [slip, setSlip] = useState<Booking | null>(null);
  const [moving, setMoving] = useState<{ booking: Booking; selection: Selection; month: string } | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [stamps, setStamps] = useState<Record<string, StampMark>>({});
  const [highlight, setHighlight] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState(false);

  const root = useRef<HTMLElement>(null);
  const serial = useRef(0);
  const timers = useRef(new Set<number>());
  const escapes = useRef<(() => void)[]>([]);
  const byKeyboard = useRef(false);
  const eventRef = useRef(onEvent);
  const closeRef = useRef(onClose);
  useEffect(() => {
    eventRef.current = onEvent;
    closeRef.current = onClose;
  });

  const later = useCallback((ms: number, run: () => void) => {
    const id = window.setTimeout(() => {
      timers.current.delete(id);
      run();
    }, ms);
    timers.current.add(id);
  }, []);
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((id) => window.clearTimeout(id));
  }, []);

  const emit = useCallback((event: BookingEvent) => eventRef.current?.(event), []);

  const toast = useCallback(
    (tone: Toast['tone'], text: string, go?: Tab) => {
      const id = ++serial.current;
      setToasts((list) => [...list.slice(-2), { id, tone, text, go }]);
      later(tone === 'news' ? 12_000 : 5500, () => setToasts((list) => list.filter((t) => t.id !== id)));
    },
    [later],
  );

  const ledger = useLedger(open, (risen) => {
    for (const b of risen) {
      toast('news', `Good news: your waiting-list request for ${stayLabel(b.checkIn, b.checkOut)} is now confirmed.`, 'mine');
    }
    emit('confirmed');
  });
  const { today, watch } = ledger;

  useEffect(() => setName(load<string>(KEYS.name, '')), []);
  const rename = (value: string) => {
    setName(value);
    save(KEYS.name, value);
  };

  // If the date rolls over while the panel is open, a chosen arrival may become the past.
  useEffect(() => {
    if (today && selection.checkIn && selection.checkIn < today) setSelection(EMPTY);
  }, [today, selection.checkIn]);

  const shownMonth = today ? (month && month >= monthOf(today) ? month : monthOf(today)) : null;

  // Ask the server about exactly the nights that matter right now.
  const view = moving ?? (shownMonth ? { month: shownMonth, selection } : null);
  let from = view?.month;
  let to = view ? addMonths(view.month, count) : undefined;
  if (view?.selection.checkIn && from && to) {
    const { checkIn } = view.selection;
    const reach = addDays(checkIn, MAX_NIGHTS + 1);
    const low = checkIn < from ? checkIn : from;
    const high = reach > to ? reach : to;
    // Browsing years away from the chosen nights: ask for the visible months only.
    if (daysBetween(low, high) <= 400) {
      from = low;
      to = high;
    }
  }
  useEffect(() => {
    if (from && to) watch(from, to);
  }, [from, to, watch]);

  // Keys typed in the ledger must not walk the guest about the room.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const keep = (event: Event) => event.stopPropagation();
    element.addEventListener('keydown', keep);
    element.addEventListener('keypress', keep);
    return () => {
      element.removeEventListener('keydown', keep);
      element.removeEventListener('keypress', keep);
    };
  }, [present]);

  // Escape also works when the focus is out in the room.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      byKeyboard.current = true;
      closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // Take the focus when opened; give it back when closed from the keyboard.
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const element = root.current;
    byKeyboard.current = false;
    if (document.pointerLockElement) document.exitPointerLock();
    element?.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement as HTMLElement | null;
      if (byKeyboard.current && before?.isConnected && before !== document.body) before.focus({ preventScroll: true });
      else if (active && element?.contains(active)) active.blur();
    };
  }, [open]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setCount(element.clientWidth >= 480 ? 2 : 1));
    observer.observe(element);
    return () => observer.disconnect();
  }, [present]);

  // A button that disappears takes the focus with it; keep it inside the panel.
  const refocus = () =>
    later(60, () => {
      if (document.activeElement === document.body) root.current?.focus({ preventScroll: true });
    });

  const mark = (id: string, word: string) => {
    const n = ++serial.current;
    setStamps((all) => ({ ...all, [id]: { word, n } }));
    later(3200, () =>
      setStamps((all) => {
        if (all[id]?.n !== n) return all;
        const next = { ...all };
        delete next[id];
        return next;
      }),
    );
  };

  const spotlight = (id: string) => {
    setHighlight(id);
    later(2600, () => setHighlight((current) => (current === id ? null : current)));
  };

  const book = async (mode: BookMode): Promise<string | null> => {
    const { checkIn, checkOut } = selection;
    if (!checkIn || !checkOut) return null;
    const result = await ledger.create({
      guestName: name.trim(),
      checkIn,
      checkOut,
      ...(mode === 'hold' && { hold: true }),
      ...(mode === 'wait' && { waitlist: true }),
    });
    if (!result) return null;
    if (!result.ok) {
      emit('error');
      return message(result);
    }
    const { status } = result.data;
    emit(status === 'held' ? 'held' : status === 'waiting' ? 'waitlisted' : 'booked');
    setSlip(result.data);
    setSelection(EMPTY);
    return null;
  };

  const pushEscape = useCallback((dismiss: () => void) => {
    escapes.current.push(dismiss);
    return () => {
      escapes.current = escapes.current.filter((d) => d !== dismiss);
    };
  }, []);

  const desk: Desk = {
    ledger,
    today: today ?? '',
    stamps,
    highlight,
    async confirm(booking) {
      const result = await ledger.confirm(booking.id);
      if (!result) return null;
      refocus();
      if (!result.ok) {
        emit('error');
        return message(result);
      }
      emit('confirmed');
      mark(booking.id, 'CONFIRMED');
      spotlight(booking.id);
      toast('good', `Confirmed: ${booking.guestName}, ${stayLabel(booking.checkIn, booking.checkOut)}.`);
      return null;
    },
    async cancel(booking) {
      const result = await ledger.cancel(booking.id);
      if (!result) return null;
      refocus();
      if (!result.ok) {
        emit('error');
        return message(result);
      }
      emit('cancelled');
      mark(booking.id, 'CANCELLED');
      spotlight(booking.id);
      ledger.acknowledge(booking.id);
      const refund = result.data.refundAmount;
      toast(
        'good',
        booking.status === 'waiting'
          ? 'Struck from the waiting list.'
          : booking.status === 'held'
            ? 'The hold is released.'
            : refund
              ? `Stay cancelled. ${money(refund)} will be refunded.`
              : 'Stay cancelled. No refund was due.',
      );
      return null;
    },
    openMove(booking) {
      if (!today) return;
      const current = booking.checkIn >= today;
      setMoving({
        booking,
        selection: current ? { checkIn: booking.checkIn, checkOut: booking.checkOut, stage: 'start' } : EMPTY,
        month: monthOf(current ? booking.checkIn : today),
      });
    },
    rebook(booking) {
      setSelection({ checkIn: booking.checkIn, checkOut: booking.checkOut, stage: 'start' });
      setMonth(monthOf(booking.checkIn));
      // Keep whoever is signing here; only fill an empty line.
      if (!name.trim()) rename(booking.guestName);
      setSlip(null);
      setHighlight(null);
      setTab('reserve');
      refocus();
    },
    async copy(text) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Iframes are often denied the clipboard API; try the old way.
      }
      const holder = root.current;
      if (!holder) return false;
      const before = document.activeElement as HTMLElement | null;
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.className = 'nl-offscreen';
      holder.appendChild(area);
      area.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      area.remove();
      before?.focus({ preventScroll: true });
      return ok;
    },
    pushEscape,
  };

  const saveMove = async (booking: Booking, checkIn: string, checkOut: string) => {
    const result = await ledger.move(booking.id, checkIn, checkOut);
    if (!result) return null;
    if (!result.ok) {
      emit('error');
      return message(result);
    }
    emit('changed');
    setMoving(null);
    mark(booking.id, 'AMENDED');
    spotlight(booking.id);
    toast('good', `Dates changed to ${stayLabel(checkIn, checkOut)}. New total ${money(result.data.totalPrice)}.`);
    refocus();
    return null;
  };

  const show = (next: Tab) => {
    setTab(next);
    setSlip(null);
    setMoving(null);
    // Ink and spotlight belong to the page they were made on.
    setHighlight(null);
    setStamps({});
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (event.repeat) return;
    const dismiss = escapes.current[escapes.current.length - 1];
    if (dismiss) {
      dismiss();
      refocus();
    } else {
      byKeyboard.current = true;
      onClose();
    }
  };

  const onTabKey = (event: KeyboardEvent) => {
    const at = TABS.findIndex(([key]) => key === tab);
    const to =
      event.key === 'ArrowRight' ? at + 1 : event.key === 'ArrowLeft' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? 2 : null;
    if (to === null) return;
    event.preventDefault();
    const [key] = TABS[(to + TABS.length) % TABS.length];
    show(key);
    root.current?.querySelector<HTMLButtonElement>(`#nl-tab-${key}`)?.focus();
  };

  if (!present) return null;

  const { room } = ledger;
  const [title, subtitle] = (room?.name ?? 'Suite 365').split(/\s+[—–]\s+/);
  const active = (ledger.bookings ?? []).filter(
    (b) =>
      ledger.mine.includes(b.id) &&
      (b.status === 'held' || (b.status === 'confirmed' && b.checkOut > (today ?? '')) || (b.status === 'waiting' && b.checkIn >= (today ?? ''))),
  ).length;
  const news = (ledger.bookings ?? []).some((b) => ledger.mine.includes(b.id) && ledger.promoted.includes(b.id) && b.status === 'confirmed');
  const covered = !!slip || !!moving;
  const slipBooking = slip && (ledger.bookings?.find((b) => b.id === slip.id) ?? slip);
  const moveBooking = moving && (ledger.bookings?.find((b) => b.id === moving.booking.id) ?? moving.booking);

  return (
    <DeskContext.Provider value={desk}>
      <aside
        ref={root}
        className={`nl-root${open ? '' : ' nl-root--leaving'}`}
        data-booking-panel
        role="dialog"
        aria-modal="false"
        aria-labelledby="nl-title"
        inert={!open}
        tabIndex={-1}
        onKeyDownCapture={onKeyDown}
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        <header className={`nl-header${unfolded ? ' nl-header--unfolded' : ''}`}>
          <span className="nl-medal" aria-hidden><b>365</b></span>
          <button
            type="button"
            className="nl-close"
            aria-label="Close the ledger"
            title="Close (Esc)"
            onClick={(e: MouseEvent) => {
              byKeyboard.current = e.detail === 0;
              onClose();
            }}
          >
            <span aria-hidden>✕</span>
          </button>
          <p className="nl-eyebrow">The Night Porter’s Ledger</p>
          <h1 id="nl-title">{title}</h1>
          {subtitle && <p className="nl-subtitle">{subtitle}</p>}
          {room && (
            <p className="nl-desc" title={room.description}>
              {room.description}
            </p>
          )}
          {room && room.description.length > 110 && (
            <button type="button" className="nl-more" aria-expanded={unfolded} onClick={() => setUnfolded(!unfolded)}>
              {unfolded ? 'less' : 'about the suite'}
            </button>
          )}
          <Rule>
            <p className="nl-price">
              {room ? (
                <>
                  <strong>{money(room.pricePerNight)}</strong> a night
                </>
              ) : (
                <em>Opening the ledger…</em>
              )}
            </p>
          </Rule>
          <div className="nl-toasts" aria-live="polite">
            {toasts.map((t) => (
              <div key={t.id} className={`nl-toast nl-toast--${t.tone}`}>
                <span>{t.text}</span>
                {t.go && t.go !== tab && (
                  <button type="button" className="nl-toast-go" onClick={() => show(t.go!)}>Show me</button>
                )}
                <button
                  type="button"
                  className="nl-toast-x"
                  aria-label="Dismiss"
                  onClick={() => setToasts((list) => list.filter((x) => x.id !== t.id))}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </header>

        <div className="nl-tabs" role="tablist" aria-label="Ledger sections" onKeyDownCapture={onTabKey}>
          {TABS.map(([key, label]) => (
            <button
              key={key}
              id={`nl-tab-${key}`}
              type="button"
              role="tab"
              className="nl-tab"
              data-tab={key}
              aria-selected={tab === key}
              aria-controls="nl-view"
              tabIndex={tab === key ? 0 : -1}
              onClick={() => show(key)}
            >
              <span>{label}</span>
              {key === 'mine' && active > 0 && <em className={news ? 'nl-count nl-count--news' : 'nl-count'}>{active}</em>}
            </button>
          ))}
        </div>

        {ledger.trouble && (
          <div className="nl-offline" role="status">
            <span>{ledger.trouble}</span>
            <button type="button" onClick={() => void ledger.refresh()}>Try now</button>
          </div>
        )}

        <div className="nl-view" id="nl-view" role="tabpanel" aria-labelledby={`nl-tab-${tab}`}>
          <div className="nl-page" key={tab} inert={covered}>
            {tab === 'reserve' &&
              (shownMonth && today ? (
                <ReserveTab
                  month={shownMonth}
                  count={count}
                  selection={selection}
                  onSelection={setSelection}
                  onMonth={setMonth}
                  name={name}
                  onName={rename}
                  onBook={book}
                />
              ) : (
                <p className="nl-empty">Opening the ledger…</p>
              ))}
            {tab === 'mine' && today && <StaysTab onFound={spotlight} onReserve={() => show('reserve')} />}
            {tab === 'desk' && today && <DeskTab />}
          </div>

          {moving && moveBooking && (
            <MoveSheet
              booking={moveBooking}
              month={moving.month}
              count={count}
              selection={moving.selection}
              onSelection={(next) => setMoving((m) => m && { ...m, selection: next })}
              onMonth={(next) => setMoving((m) => m && { ...m, month: next })}
              onClose={() => {
                setMoving(null);
                refocus();
              }}
              onSave={saveMove}
            />
          )}

          {slipBooking && (
            <Slip
              booking={slipBooking}
              onClose={() => {
                setSlip(null);
                refocus();
              }}
              onStays={() => {
                show('mine');
                spotlight(slipBooking.id);
                refocus();
              }}
            />
          )}
        </div>
      </aside>
    </DeskContext.Provider>
  );
}
