"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, api, type Booking, money, type Night, nightsBetween, type RoomInfo, shortDate, today } from "./api";

const STORE = "room65.stays";
const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

function readMine(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
}
function writeMine(ids: string[]) {
  try {
    localStorage.setItem(STORE, JSON.stringify(ids));
  } catch {
    // Storage can be blocked inside an iframe. The stays then last until the page closes.
  }
}

const monthStart = (date: string) => `${date.slice(0, 7)}-01`;
function shiftMonth(month: string, n: number) {
  const d = new Date(month);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}
const refundFor = (b: Booking) => {
  const days = nightsBetween(today(), b.checkIn);
  return days >= 7 ? b.totalPrice : days >= 2 ? Math.floor(b.totalPrice / 2) : 0;
};

const STATUS: Record<Booking["status"], string> = {
  held: "On hold",
  confirmed: "Confirmed",
  waiting: "Waiting list",
  cancelled: "Cancelled",
  expired: "Hold ran out",
};

interface Props {
  onClose(): void;
  onChange(): void;
  onSound(name: "page" | "clink" | "click"): void;
}

export function Ledger({ onClose, onChange, onSound }: Props) {
  const [info, setInfo] = useState<RoomInfo | null>(null);
  const [month, setMonth] = useState(() => monthStart(today()));
  const [nights, setNights] = useState<Map<string, boolean>>(new Map());
  const [all, setAll] = useState<Booking[]>([]);
  const [mine, setMine] = useState<string[]>(readMine);
  const [checkIn, setCheckIn] = useState<string | null>(null);
  const [checkOut, setCheckOut] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [moving, setMoving] = useState<Booking | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const panel = useRef<HTMLElement>(null);

  const load = useCallback(async () => {
    try {
      const [room, list, bookings] = await Promise.all([
        api.room(),
        api.nights(addDays(month, -7), addDays(month, 80)),
        api.bookings(),
      ]);
      setInfo(room);
      setNights((old) => new Map([...old, ...list.map((n: Night) => [n.date, n.available] as const)]));
      setAll(bookings);
    } catch (error) {
      setNotice({ text: (error as Error).message, bad: true });
    }
  }, [month]);

  useEffect(() => {
    void load();
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, [load]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    onSound("page");
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]); // eslint-disable-line react-hooks/exhaustive-deps

  const stays = useMemo(() => {
    const byId = new Map(all.map((b) => [b.id, b]));
    return mine.map((id) => byId.get(id)).filter((b): b is Booking => Boolean(b)).reverse();
  }, [all, mine]);

  // While moving a stay, its own nights count as free.
  const isFree = useCallback(
    (date: string) => (moving && date >= moving.checkIn && date < moving.checkOut) || nights.get(date) !== false,
    [moving, nights],
  );
  const count = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0;
  const taken = useMemo(() => {
    if (!checkIn || !checkOut) return [];
    return Array.from({ length: count }, (_, i) => addDays(checkIn, i)).filter((d) => !isFree(d));
  }, [checkIn, checkOut, count, isFree]);
  const waitingBefore = (b: Booking) =>
    all.slice(0, all.findIndex((x) => x.id === b.id)).filter((x) => x.status === "waiting" && x.checkIn < b.checkOut && x.checkOut > b.checkIn).length;

  function pick(date: string) {
    onSound("click");
    setNotice(null);
    if (!checkIn || checkOut || date <= checkIn) {
      setCheckIn(date);
      setCheckOut(null);
    } else if (nightsBetween(checkIn, date) > 30) {
      setNotice({ text: "A stay can be at most 30 nights. Pick an earlier check-out.", bad: true });
    } else setCheckOut(date);
  }

  async function act(run: () => Promise<string>, cheer = false) {
    setBusy(true);
    setNotice(null);
    try {
      const text = await run();
      setNotice({ text });
      if (cheer) onSound("clink");
    } catch (error) {
      setNotice({ text: (error as Error).message, bad: true });
    }
    await load();
    onChange();
    setBusy(false);
  }

  function clearDates() {
    setCheckIn(null);
    setCheckOut(null);
  }

  const reserve = (mode: "book" | "hold" | "waitlist") =>
    act(async () => {
      if (!name.trim()) throw new Error("Write your name in the ledger first.");
      if (!checkIn || !checkOut) throw new Error("Pick a check-in and a check-out day.");
      const b = await api.create({ guestName: name, checkIn, checkOut, ...(mode === "hold" && { hold: true }), ...(mode === "waitlist" && { waitlist: true }) });
      const ids = [...mine, b.id];
      setMine(ids);
      writeMine(ids);
      clearDates();
      if (b.status === "held") return "The room is on hold for you. Confirm before the time runs out.";
      if (b.status === "waiting") return "You are on the waiting list. The stay confirms itself as soon as the nights are free.";
      return `Booked. We cast off on ${shortDate(b.checkIn)}.`;
    }, true);

  function startMove(b: Booking) {
    setMoving(b);
    setCancelling(null);
    clearDates();
    setMonth(monthStart(b.checkIn));
    setNotice({ text: "Pick the new check-in and check-out days on the calendar." });
    panel.current?.scrollTo({ top: 0, behavior: "smooth" });
  }
  const move = () =>
    act(async () => {
      if (!moving || !checkIn || !checkOut) throw new Error("Pick a check-in and a check-out day.");
      const b = await api.move(moving.id, checkIn, checkOut);
      setMoving(null);
      clearDates();
      return `Moved. You now stay from ${shortDate(b.checkIn)} to ${shortDate(b.checkOut)}.`;
    }, true);

  const first = new Date(month);
  const lead = (first.getUTCDay() + 6) % 7;
  const length = nightsBetween(month, shiftMonth(month, 1));
  const start = today();

  return (
    <section ref={panel} className="ledger" role="dialog" aria-modal="true" aria-labelledby="ledger-title" tabIndex={-1}>
      <header>
        <div>
          <h2 id="ledger-title">{moving ? `Move ${moving.guestName}’s stay` : "Guest ledger"}</h2>
          <p>{info ? `Room 65, one guest party a night. ${money(info.pricePerNight)} per night.` : "Opening the ledger…"}</p>
        </div>
        <button type="button" className="close" onClick={onClose} aria-label="Close the ledger">
          ×
        </button>
      </header>

      <div className="month">
        <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} disabled={month <= monthStart(start)} aria-label="Previous month">
          ‹
        </button>
        <h3>{first.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</h3>
        <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">
          ›
        </button>
      </div>
      <div className="days" role="group" aria-label="Calendar">
        {WEEKDAYS.map((d) => (
          <span key={d} className="weekday">
            {d}
          </span>
        ))}
        {Array.from({ length }, (_, i) => {
          const date = addDays(month, i);
          const known = nights.has(date);
          const free = isFree(date);
          const inside = checkIn && (checkOut ? date >= checkIn && date <= checkOut : date === checkIn);
          return (
            <button
              key={date}
              type="button"
              style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
              disabled={date < start}
              data-state={date < start ? "past" : !known ? "unknown" : free ? "free" : "taken"}
              data-in={Boolean(inside)}
              data-edge={date === checkIn ? "start" : date === checkOut ? "end" : undefined}
              aria-label={`${shortDate(date)}, ${free ? "free" : "taken"}`}
              aria-pressed={Boolean(inside)}
              onClick={() => pick(date)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <p className="legend">
        <span data-state="free">Free</span>
        <span data-state="taken">Taken</span>
        <span>Check-out day is free for the next guest</span>
      </p>

      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (moving) void move();
          else void reserve(taken.length ? "waitlist" : "book");
        }}
      >
        <dl className="sum">
          <div>
            <dt>Check in</dt>
            <dd>{checkIn ? shortDate(checkIn) : "Pick a day"}</dd>
          </div>
          <div>
            <dt>Check out</dt>
            <dd>{checkOut ? shortDate(checkOut) : checkIn ? "Pick a later day" : "–"}</dd>
          </div>
          <div>
            <dt>{count ? `${count} ${count === 1 ? "night" : "nights"}` : "Total"}</dt>
            <dd>{count && info ? money(count * info.pricePerNight) : "–"}</dd>
          </div>
        </dl>
        {!moving && (
          <label>
            Name for the booking
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoComplete="name" placeholder="Ada Lovelace" />
          </label>
        )}
        {taken.length > 0 && (
          <p className="hint">
            {taken.length === 1 ? `The night of ${shortDate(taken[0])} is` : `${taken.length} of these nights are`} taken.{" "}
            {moving ? "Pick other dates." : "You can join the waiting list. The list is served in order."}
          </p>
        )}
        <div className="actions">
          {moving ? (
            <>
              <button type="submit" className="primary" disabled={busy || !count || taken.length > 0}>
                Move the stay
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoving(null);
                  clearDates();
                  setNotice(null);
                }}
              >
                Keep the old dates
              </button>
            </>
          ) : taken.length ? (
            <button type="submit" className="primary" disabled={busy}>
              Join the waiting list
            </button>
          ) : (
            <>
              <button type="submit" className="primary" disabled={busy}>
                Book now
              </button>
              <button type="button" disabled={busy} onClick={() => void reserve("hold")}>
                Hold for a moment
              </button>
            </>
          )}
        </div>
      </form>
      <p className="notice" data-bad={notice?.bad} role="status">
        {notice?.text}
      </p>

      <h3 className="mine">Your stays</h3>
      {stays.length === 0 ? (
        <p className="empty">Stays you book on this device appear here, where you can confirm, move, or cancel them.</p>
      ) : (
        <ul>
          {stays.map((b) => {
            const left = b.holdExpiresAt ? Math.max(0, Math.ceil((Date.parse(b.holdExpiresAt) - now) / 1000)) : 0;
            const live = b.status === "held" || b.status === "confirmed" || b.status === "waiting";
            const ahead = b.status === "waiting" ? waitingBefore(b) : 0;
            return (
              <li key={b.id} data-status={b.status}>
                <div className="stay">
                  <strong>{b.guestName}</strong>
                  <em>{STATUS[b.status]}</em>
                  <span>
                    {shortDate(b.checkIn)} to {shortDate(b.checkOut)}
                  </span>
                  <span>{money(b.totalPrice)}</span>
                </div>
                {b.status === "held" && (
                  <p>
                    Held for {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} more
                  </p>
                )}
                {b.status === "waiting" && <p>{ahead ? `${ahead} waiting ahead of you for these nights` : "First in line for these nights"}</p>}
                {b.status === "cancelled" && b.refundAmount > 0 && <p>{money(b.refundAmount)} refunded</p>}
                {live && cancelling !== b.id && (
                  <div className="actions">
                    {b.status === "held" && (
                      <button type="button" className="primary" disabled={busy} onClick={() => act(async () => (await api.confirm(b.id), "Confirmed. The room is yours."), true)}>
                        Confirm
                      </button>
                    )}
                    {b.status === "confirmed" && (
                      <button type="button" disabled={busy} onClick={() => startMove(b)}>
                        Change dates
                      </button>
                    )}
                    <button type="button" disabled={busy} onClick={() => setCancelling(b.id)}>
                      {b.status === "waiting" ? "Leave the list" : b.status === "held" ? "Release" : "Cancel stay"}
                    </button>
                  </div>
                )}
                {live && cancelling === b.id && (
                  <div className="sure">
                    <p>{b.status === "confirmed" ? `Cancel this stay? ${refundFor(b) ? `You get ${money(refundFor(b))} back.` : "It is too close to check-in for a refund."}` : "Give up your place?"}</p>
                    <div className="actions">
                      <button
                        type="button"
                        className="danger"
                        disabled={busy}
                        onClick={() => {
                          setCancelling(null);
                          if (moving?.id === b.id) setMoving(null);
                          void act(async () => {
                            const c = await api.cancel(b.id);
                            return c.refundAmount ? `Cancelled. ${money(c.refundAmount)} is on its way back to you.` : "Cancelled. The nights are free again.";
                          });
                        }}
                      >
                        {b.status === "confirmed" ? "Cancel stay" : b.status === "held" ? "Release" : "Leave the list"}
                      </button>
                      <button type="button" onClick={() => setCancelling(null)}>
                        Keep it
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
