'use client';
// The panel's view of the server: polled while open, refreshed after every action,
// and protected against slow responses overwriting newer ones.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, todayUTC, type Booking, type BookingStatus, type Result, type RoomInfo } from './api';
import { KEYS, load, save } from './storage';

const POLL_MS = 4000;

const sameList = (a: Booking[] | null, b: Booking[]) => a !== null && JSON.stringify(a) === JSON.stringify(b);

export function useLedger(active: boolean, onPromoted: (bookings: Booking[]) => void) {
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [nights, setNights] = useState<Record<string, boolean>>({});
  const [trouble, setTrouble] = useState<string | null>(null);
  const [today, setToday] = useState<string | null>(null);
  const [mine, setMine] = useState<string[]>([]);
  const [promoted, setPromoted] = useState<string[]>([]);
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());

  // Request tickets. A response is used only if nothing asked later has already been
  // applied, and only if it was asked after the last action finished (`floor`).
  const ticket = useRef(0);
  const floor = useRef(0);
  const newestList = useRef(0);
  const newestNight = useRef<Record<string, number>>({});
  const span = useRef<[string, string] | null>(null);
  const hasRoom = useRef(false);
  const inFlight = useRef(new Set<string>());
  const promotedCallback = useRef(onPromoted);
  useEffect(() => {
    promotedCallback.current = onPromoted;
  });

  const report = useCallback((result: Result<unknown>) => {
    if (result.ok) setTrouble(null);
    else setTrouble(result.lost ? 'Lost the line to the front desk. Trying again…' : result.error);
  }, []);

  const loadRoom = useCallback(async () => {
    if (hasRoom.current) return;
    const result = await api.room();
    if (result.ok) {
      hasRoom.current = true;
      setRoom(result.data);
    }
  }, []);

  const loadList = useCallback(async () => {
    const mineTicket = ++ticket.current;
    const result = await api.list();
    if (mineTicket <= floor.current || mineTicket <= newestList.current) return;
    newestList.current = mineTicket;
    report(result);
    if (result.ok) setBookings((old) => (sameList(old, result.data.bookings) ? old : result.data.bookings));
  }, [report]);

  const loadNights = useCallback(async () => {
    if (!span.current) return;
    const [from, to] = span.current;
    const mineTicket = ++ticket.current;
    const result = await api.availability(from, to);
    if (!result.ok || mineTicket <= floor.current) return;
    const updates: [string, boolean][] = [];
    for (const night of result.data.nights) {
      if (mineTicket <= (newestNight.current[night.date] ?? 0)) continue;
      newestNight.current[night.date] = mineTicket;
      updates.push([night.date, night.available]);
    }
    setNights((old) => {
      if (updates.every(([date, free]) => old[date] === free)) return old;
      const next = { ...old };
      for (const [date, free] of updates) next[date] = free;
      return next;
    });
  }, []);

  const refresh = useCallback(async () => {
    setToday(todayUTC());
    await Promise.all([loadRoom(), loadList(), loadNights()]);
    setToday(todayUTC());
  }, [loadRoom, loadList, loadNights]);

  /** Tell the ledger which nights are on screen. */
  const watch = useCallback(
    (from: string, to: string) => {
      if (span.current?.[0] === from && span.current[1] === to) return;
      span.current = [from, to];
      void loadNights();
    },
    [loadNights],
  );

  // What this browser remembers, kept in step with other tabs.
  useEffect(() => {
    const read = () => {
      setMine(load<string[]>(KEYS.mine, []));
      setPromoted(load<string[]>(KEYS.promoted, []));
    };
    read();
    setToday(todayUTC());
    window.addEventListener('storage', read);
    return () => window.removeEventListener('storage', read);
  }, []);

  // Poll while open.
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer = 0;
    const loop = async () => {
      await refresh();
      if (!stopped) timer = window.setTimeout(loop, POLL_MS);
    };
    void loop();
    const wake = () => void (document.visibilityState === 'visible' && refresh());
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [active, refresh]);

  const remember = useCallback((id: string) => {
    const ids = load<string[]>(KEYS.mine, []);
    if (!ids.includes(id)) ids.push(id);
    save(KEYS.mine, ids);
    setMine(ids);
  }, []);

  // A waiting request that has since been confirmed deserves a fanfare.
  useEffect(() => {
    if (!bookings) return;
    const seen = load<Record<string, BookingStatus>>(KEYS.seen, {});
    const risen: Booking[] = [];
    let changed = false;
    for (const booking of bookings) {
      if (seen[booking.id] === 'waiting' && booking.status === 'confirmed') risen.push(booking);
      if (seen[booking.id] !== booking.status) {
        seen[booking.id] = booking.status;
        changed = true;
      }
    }
    if (changed) save(KEYS.seen, seen);
    if (!risen.length) return;
    const ids = load<string[]>(KEYS.promoted, []);
    for (const booking of risen) if (!ids.includes(booking.id)) ids.push(booking.id);
    save(KEYS.promoted, ids);
    setPromoted(ids);
    const own = load<string[]>(KEYS.mine, []);
    const ours = risen.filter((b) => own.includes(b.id));
    if (ours.length) promotedCallback.current(ours);
  }, [bookings]);

  const acknowledge = useCallback((id: string) => {
    const ids = load<string[]>(KEYS.promoted, []).filter((x) => x !== id);
    save(KEYS.promoted, ids);
    setPromoted(ids);
  }, []);

  const merge = useCallback((booking: Booking) => {
    setBookings((old) => {
      if (!old) return old;
      return old.some((b) => b.id === booking.id)
        ? old.map((b) => (b.id === booking.id ? booking : b))
        : [...old, booking];
    });
  }, []);

  /**
   * Runs one action at a time per key; returns null if that action is already on its way.
   * `create` and `lookup` add the booking to "My stays"; a `change` to someone else's
   * entry from the front desk must not.
   */
  const act = useCallback(
    async (key: string, kind: 'create' | 'change' | 'lookup', send: () => Promise<Result<Booking>>) => {
      if (inFlight.current.has(key)) return null;
      inFlight.current.add(key);
      setBusy(new Set(inFlight.current));
      try {
        const asked = ++ticket.current;
        const result = await send();
        // Whatever was requested before an action finished is now old news.
        if (kind !== 'lookup') floor.current = ++ticket.current;
        if (result.ok) {
          if (kind !== 'change') remember(result.data.id);
          if (kind !== 'lookup' || asked > floor.current) merge(result.data);
        }
        void refresh();
        return result;
      } finally {
        inFlight.current.delete(key);
        setBusy(new Set(inFlight.current));
      }
    },
    [merge, refresh, remember],
  );

  return {
    room,
    bookings,
    nights,
    trouble,
    today,
    mine,
    promoted,
    busy,
    watch,
    refresh,
    acknowledge,
    create: useCallback((body: Parameters<typeof api.create>[0]) => act('create', 'create', () => api.create(body)), [act]),
    find: useCallback((id: string) => act('find', 'lookup', () => api.get(id)), [act]),
    confirm: useCallback((id: string) => act(`confirm:${id}`, 'change', () => api.confirm(id)), [act]),
    move: useCallback(
      (id: string, checkIn: string, checkOut: string) => act(`move:${id}`, 'change', () => api.move(id, { checkIn, checkOut })),
      [act],
    ),
    cancel: useCallback((id: string) => act(`cancel:${id}`, 'change', () => api.cancel(id)), [act]),
  };
}

export type Ledger = ReturnType<typeof useLedger>;
