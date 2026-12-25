// What the ledger knows: the room, which nights are taken, and the guest's own
// stays. It re-reads the server while the drawer is open, after every action and
// whenever a hold runs out.

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, serverNow, type Booking, type Room } from "./api.ts";
import { addStay, readStays, removeStay, type StayRef } from "./storage.ts";

const POLL_MS = 4000;
const TICK_MS = 500;

export type Stay = StayRef & { booking: Booking };

export type Outcome = { booking: Booking } | { error: string };

export function messageOf(error: unknown): string {
  return error instanceof ApiError
    ? error.message
    : "Something went wrong. Please try again.";
}

const signature = (b: Booking) =>
  `${b.status} ${b.checkIn} ${b.checkOut} ${b.refundAmount}`;

export function useLedger({
  open,
  from,
  to,
  onChanged,
}: {
  open: boolean;
  from: string;
  to: string;
  onChanged(): void;
}) {
  const [room, setRoom] = useState<Room | null>(null);
  const [nights, setNights] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [refs, setRefs] = useState<StayRef[]>([]);
  const [bookings, setBookings] = useState<ReadonlyMap<string, Booking>>(() => new Map());
  const [now, setNow] = useState(serverNow);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const known = useRef(new Map<string, Booking>());
  const range = useRef({ from, to });
  const changed = useRef(onChanged);
  const busyRef = useRef<string | null>(null);
  // Replies can arrive out of order. Each read is numbered, and a reply older
  // than what is already on screen is dropped.
  const issued = useRef(0);
  const applied = useRef(0);
  const inFlight = useRef(0);

  useEffect(() => {
    changed.current = onChanged;
  });

  const refresh = useCallback(async () => {
    const seq = ++issued.current;
    const stays = readStays();
    setRefs(stays);
    inFlight.current++;
    try {
      const { from, to } = range.current;
      // Cancelled and expired bookings never change again: no need to re-read.
      const live = stays.filter((s) => {
        const status = known.current.get(s.id)?.status;
        return status !== "cancelled" && status !== "expired";
      });
      const [roomReply, nightReply, ...stayReplies] = await Promise.allSettled([
        api.room(),
        api.availability(from, to),
        ...live.map((s) => api.get(s.id)),
      ] as const);
      if (seq < applied.current) return;
      applied.current = seq;

      let failure: string | null = null;
      if (roomReply.status === "fulfilled") setRoom(roomReply.value as Room);
      else failure = messageOf(roomReply.reason);

      if (nightReply.status === "fulfilled") {
        const list = nightReply.value as { date: string; available: boolean }[];
        setNights((previous) => {
          const next = new Map(previous);
          for (const n of list) next.set(n.date, n.available);
          return next;
        });
      } else failure = messageOf(nightReply.reason);

      let moved = false;
      stayReplies.forEach((reply, i) => {
        const { id } = live[i];
        if (reply.status === "fulfilled") {
          const booking = reply.value as Booking;
          const before = known.current.get(id);
          if (before && signature(before) !== signature(booking)) moved = true;
          known.current.set(id, booking);
        } else if (reply.reason instanceof ApiError && reply.reason.status === 404) {
          // The hotel has no such booking any more: forget it.
          removeStay(id);
          known.current.delete(id);
        } else failure = messageOf(reply.reason);
      });
      setNow(serverNow());
      setBookings(new Map(known.current));
      setRefs(readStays());
      setTrouble(failure);
      if (!failure) setLoaded(true);
      if (moved) changed.current();
    } finally {
      inFlight.current--;
    }
  }, []);

  useEffect(() => {
    range.current = { from, to };
    if (open) void refresh();
  }, [open, from, to, refresh]);

  useEffect(() => {
    if (!open) return;
    const poll = setInterval(() => {
      if (inFlight.current === 0) void refresh();
    }, POLL_MS);
    return () => clearInterval(poll);
  }, [open, refresh]);

  useEffect(() => {
    if (!open) return;
    setNow(serverNow());
    const tick = setInterval(() => setNow(serverNow()), TICK_MS);
    return () => clearInterval(tick);
  }, [open]);

  // A countdown reached zero: ask the server what became of the hold.
  const lastExpiryRead = useRef(0);
  useEffect(() => {
    if (!open || inFlight.current > 0 || now - lastExpiryRead.current < 900) return;
    const overdue = refs.some(({ id }) => {
      const b = bookings.get(id);
      return b?.status === "held" && b.holdExpiresAt !== null && Date.parse(b.holdExpiresAt) <= now;
    });
    if (!overdue) return;
    lastExpiryRead.current = now;
    void refresh();
  }, [open, now, refs, bookings, refresh]);

  /**
   * Runs one request at a time. `remember` adds the result to "Your stays"
   * before the lists are read again. Returns null if another was still running.
   */
  const act = useCallback(
    async (
      key: string,
      work: () => Promise<Booking>,
      remember?: { mine: boolean },
    ): Promise<Outcome | null> => {
      if (busyRef.current) return null;
      busyRef.current = key;
      setBusy(key);
      try {
        const booking = await work();
        // Anything already on its way here is now out of date.
        applied.current = ++issued.current;
        if (remember) addStay({ id: booking.id, mine: remember.mine });
        known.current.set(booking.id, booking);
        setNow(serverNow());
        setBookings(new Map(known.current));
        setRefs(readStays());
        return { booking };
      } catch (error) {
        return { error: messageOf(error) };
      } finally {
        busyRef.current = null;
        setBusy(null);
        void refresh();
      }
    },
    [refresh],
  );

  const forget = useCallback((id: string) => {
    removeStay(id);
    known.current.delete(id);
    setBookings(new Map(known.current));
    setRefs(readStays());
  }, []);

  const stays: Stay[] = refs.flatMap((ref) => {
    const booking = bookings.get(ref.id);
    return booking ? [{ ...ref, booking }] : [];
  });

  return { room, nights, stays, bookings, now, trouble, busy, loaded, refresh, act, forget };
}
