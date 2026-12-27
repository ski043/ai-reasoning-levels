"use client";

/**
 * The guest register: see which nights are free, hold, book, move and cancel a
 * stay, and join the waiting list. Everything here goes through the booking API.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { refundFor } from "@/lib/dates";
import { MAX_NAME_LENGTH, MAX_NIGHTS } from "@/lib/room-info";
import type { Booking, BookingStatus, Night } from "@/lib/types";
import {
  addDays,
  cancelBooking,
  confirmBooking,
  createBooking,
  daysBetween,
  getBooking,
  getBookings,
  getNights,
  getRoom,
  moveBooking,
  plural,
  Refused,
  remember,
  showDate,
  showMoney,
  todayUtc,
  type Room,
} from "./api";

const STATUS: Record<BookingStatus, string> = {
  held: "On hold",
  confirmed: "Confirmed",
  waiting: "Waiting list",
  cancelled: "Cancelled",
  expired: "Hold expired",
};

interface Notice {
  good: boolean;
  text: string;
  id?: string;
  /** The message promises a hold, which time can take back. */
  hold?: boolean;
}

const MONTH = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

function savedIds(): string[] {
  try {
    const value: unknown = JSON.parse(remember.read("stays") ?? "[]");
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export default function Register({
  onClose,
  onChange,
  chime,
}: {
  onClose(): void;
  onChange(): void;
  chime(good: boolean): void;
}) {
  const [today, setToday] = useState(todayUtc);
  const [room, setRoom] = useState<Room | null>(null);
  const [month, setMonth] = useState(() => todayUtc().slice(0, 7));
  const [free, setFree] = useState<Record<string, boolean>>({});
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [name, setName] = useState(() => remember.read("name") ?? "");
  const [ids, setIds] = useState(savedIds);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [tab, setTab] = useState<"reserve" | "stays">("reserve");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [offline, setOffline] = useState("");
  const [reference, setReference] = useState("");
  const dialog = useRef<HTMLDivElement>(null);

  const stayNights = checkIn && checkOut ? daysBetween(checkIn, checkOut) : 0;
  const validRange = stayNights >= 1 && stayNights <= MAX_NIGHTS;

  const refresh = useCallback(async () => {
    try {
      setToday(todayUtc());
      const next = shiftMonth(month, 1);
      const requests: Promise<Night[]>[] = [getNights(`${month}-01`, `${next}-01`)];
      if (validRange) requests.push(getNights(checkIn, checkOut));
      const [info, all, ...ranges] = await Promise.all([getRoom(), getBookings(), ...requests]);
      setRoom(info);
      setBookings(all);
      setFree((old) => {
        const merged = { ...old };
        for (const range of ranges) for (const n of range) merged[n.date] = n.available;
        return merged;
      });
      setOffline("");
    } catch (error) {
      setOffline(error instanceof Refused ? error.message : "The register can't be read just now.");
    }
  }, [month, checkIn, checkOut, validRange]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 5000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => dialog.current?.focus(), []);

  const keep = (next: string[]) => {
    setIds(next);
    remember.write("stays", JSON.stringify(next));
  };

  /** Runs one request, reports what happened and redraws. */
  const act = async (run: () => Promise<Booking>, words: (b: Booking) => string) => {
    setBusy(true);
    setNotice(null);
    try {
      const booking = await run();
      if (!ids.includes(booking.id)) keep([...ids, booking.id]);
      setNotice({ good: true, text: words(booking), id: booking.id, hold: booking.status === "held" });
      chime(true);
      return true;
    } catch (error) {
      setNotice({ good: false, text: error instanceof Refused ? error.message : "Something went wrong." });
      chime(false);
      return false;
    } finally {
      await refresh();
      onChange();
      setBusy(false);
    }
  };

  const reserve = async (kind: "book" | "hold" | "wait") => {
    remember.write("name", name);
    const done = await act(
      () => createBooking({ guestName: name, checkIn, checkOut, hold: kind === "hold", waitlist: kind === "wait" }),
      (b) =>
        b.status === "held"
          ? "The suite is held for you. Confirm below before the sand runs out."
          : b.status === "waiting"
            ? "You're on the waiting list. When the nights come free, they're yours in turn."
            : `Booked. ${plural(daysBetween(b.checkIn, b.checkOut), "night")} in Suite XII, from ${showDate(b.checkIn)}.`,
    );
    if (!done) return;
    // left in place, the guest's own nights would read as taken and offer the waiting list
    setCheckIn("");
    setCheckOut("");
  };

  const pickDay = (day: string) => {
    setNotice(null);
    if (!checkIn || checkOut || day <= checkIn) {
      setCheckIn(day);
      setCheckOut("");
    } else if (daysBetween(checkIn, day) > MAX_NIGHTS) {
      setNotice({ good: false, text: `A stay can be at most ${MAX_NIGHTS} nights.` });
    } else {
      setCheckOut(day);
    }
  };

  const selected = validRange ? Array.from({ length: stayNights }, (_, i) => addDays(checkIn, i)) : [];
  const known = selected.every((d) => free[d] !== undefined);
  const taken = selected.filter((d) => free[d] === false).length;
  const mine = ids.map((id) => bookings.find((b) => b.id === id)).filter((b): b is Booking => !!b);
  const noticed = notice?.id ? bookings.find((b) => b.id === notice.id) : undefined;
  const lapsed = notice?.hold && noticed?.status === "expired";

  const first = `${month}-01`;
  const offset = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const length = daysBetween(first, `${shiftMonth(month, 1)}-01`);

  const find = async () => {
    const id = reference.trim();
    if (!id) return;
    if (await act(() => getBooking(id), () => "Found it. It's listed below.")) setReference("");
  };

  const card = (booking: Booking) => (
    <Stay
      key={booking.id}
      booking={booking}
      today={today}
      busy={busy}
      price={room?.pricePerNight ?? 0}
      ahead={
        booking.status === "waiting"
          ? bookings
              .slice(0, bookings.findIndex((b) => b.id === booking.id))
              .filter((b) => b.status === "waiting" && b.checkIn < booking.checkOut && booking.checkIn < b.checkOut).length
          : 0
      }
      onConfirm={() => void act(() => confirmBooking(booking.id), () => "Confirmed. See you at midnight.")}
      onCancel={() =>
        void act(
          () => cancelBooking(booking.id),
          (b) =>
            booking.status === "confirmed"
              ? `Cancelled. ${b.refundAmount ? `${showMoney(b.refundAmount)} comes back to you.` : "No refund is due this close to check-in."}`
              : booking.status === "held"
                ? "The hold is released."
                : "You've left the waiting list.",
        )
      }
      onMove={(a, z) =>
        act(
          () => moveBooking(booking.id, a, z),
          (b) => `Moved to ${showDate(b.checkIn)} – ${showDate(b.checkOut)}. New total ${showMoney(b.totalPrice)}.`,
        )
      }
      onForget={() => keep(ids.filter((id) => id !== booking.id))}
      onLapse={refresh}
    />
  );

  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="book" role="dialog" aria-modal="true" aria-label="Guest register" ref={dialog} tabIndex={-1}>
        <button className="close" onClick={onClose} aria-label="Close the register">
          ×
        </button>

        <section className="leaf">
          <h2>Guest Register</h2>
          <p className="lede">
            {room?.name ?? "Suite XII"}
            {room && (
              <>
                {" · "}
                <strong>{showMoney(room.pricePerNight)}</strong> a night
              </>
            )}
          </p>

          <div className="month">
            <button onClick={() => setMonth(shiftMonth(month, -1))} disabled={month <= today.slice(0, 7)} aria-label="Previous month">
              ‹
            </button>
            <span>{MONTH.format(new Date(`${first}T00:00:00Z`))}</span>
            <button onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">
              ›
            </button>
          </div>
          <div className="calendar">
            {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
              <span key={d} className="weekday">
                {d}
              </span>
            ))}
            {Array.from({ length: offset }, (_, i) => (
              <span key={`blank${i}`} />
            ))}
            {Array.from({ length }, (_, i) => {
              const day = addDays(first, i);
              const past = day < today;
              const isTaken = free[day] === false && !past;
              const inStay = checkOut ? day >= checkIn && day < checkOut : day === checkIn;
              return (
                <button
                  key={day}
                  data-date={day}
                  className={[isTaken ? "taken" : "", inStay ? "chosen" : "", day === checkOut ? "leaving" : ""].join(" ")}
                  disabled={past}
                  aria-pressed={inStay}
                  aria-label={`${showDate(day)}${isTaken ? ", taken" : past ? ", past" : ", free"}`}
                  onClick={() => pickDay(day)}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <p className="legend">
            <span className="key taken">12</span> taken <span className="key chosen">12</span> your nights{" "}
            <span className="key leaving">12</span> check-out
          </p>
          <p className="small">
            Pick your first night, then the morning you leave. The check-out day is free for the next guest. Dates follow
            UTC.
          </p>
        </section>

        <section className="leaf">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === "reserve"} onClick={() => setTab("reserve")}>
              Reserve
            </button>
            <button role="tab" aria-selected={tab === "stays"} onClick={() => setTab("stays")}>
              Your stays{mine.length ? ` (${mine.length})` : ""}
            </button>
          </div>

          {offline && <p className="notice bad">{offline}</p>}
          {notice && (
            <p className={`notice ${notice.good && !lapsed ? "good" : "bad"}`} role="status">
              {lapsed ? "The hold ran out and the nights are free again. Reserve them anew if you still want them." : notice.text}
              {notice.id && (
                <span className="reference">
                  Reference <code>{notice.id}</code>
                </span>
              )}
            </p>
          )}

          {tab === "reserve" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void reserve(taken ? "wait" : "book");
              }}
              noValidate
            >
              {noticed && noticed.status === "held" && card(noticed)}
              <label>
                Guest name
                <input
                  value={name}
                  maxLength={MAX_NAME_LENGTH}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Who shall we write down?"
                  autoComplete="name"
                />
              </label>
              <div className="pair">
                <label>
                  Check-in
                  <input
                    type="date"
                    value={checkIn}
                    min={today}
                    onChange={(e) => {
                      setCheckIn(e.target.value);
                      if (checkOut && checkOut <= e.target.value) setCheckOut("");
                      if (e.target.value.length === 10 && e.target.value >= today) setMonth(e.target.value.slice(0, 7));
                    }}
                  />
                </label>
                <label>
                  Check-out
                  <input
                    type="date"
                    value={checkOut}
                    min={checkIn ? addDays(checkIn, 1) : addDays(today, 1)}
                    onChange={(e) => setCheckOut(e.target.value)}
                  />
                </label>
              </div>

              <div className="bill" aria-live="polite">
                {validRange && room ? (
                  <>
                    <span>
                      {plural(stayNights, "night")} × {showMoney(room.pricePerNight)}
                    </span>
                    <strong>{showMoney(stayNights * room.pricePerNight)}</strong>
                    <span className={taken ? "warn" : "fine"}>
                      {!known
                        ? "Looking in the register…"
                        : taken
                          ? `${taken === stayNights ? (taken === 1 ? "That night is" : "Those nights are") : `${taken} of your ${stayNights} nights ${taken === 1 ? "is" : "are"}`} taken. You can wait in line for the whole stay.`
                          : "Free for you."}
                    </span>
                  </>
                ) : (
                  <span>
                    {stayNights > MAX_NIGHTS
                      ? `A stay can be at most ${MAX_NIGHTS} nights.`
                      : checkIn && checkOut
                        ? "Check-out must come after check-in."
                        : "Choose your nights to see the price."}
                  </span>
                )}
              </div>

              <div className="actions">
                {taken ? (
                  <button type="submit" className="primary" disabled={busy}>
                    Join the waiting list
                  </button>
                ) : (
                  <>
                    <button type="submit" className="primary" disabled={busy}>
                      Book now
                    </button>
                    <button type="button" onClick={() => void reserve("hold")} disabled={busy}>
                      Hold it for a moment
                    </button>
                  </>
                )}
              </div>
              <p className="small">
                Cancel 7 or more days ahead for a full refund, 2–6 days for half. In the last two days there is none.
              </p>
            </form>
          ) : (
            <div className="stays">
              {mine.length === 0 && <p className="small">No stays yet on this device.</p>}
              {[...mine].reverse().map(card)}
              <div className="find">
                <label>
                  Booked elsewhere? Enter the reference
                  <input value={reference} onChange={(e) => setReference(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void find()} />
                </label>
                <button onClick={() => void find()} disabled={busy || !reference.trim()}>
                  Find
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Stay({
  booking,
  today,
  busy,
  price,
  ahead,
  onConfirm,
  onCancel,
  onMove,
  onForget,
  onLapse,
}: {
  booking: Booking;
  today: string;
  busy: boolean;
  price: number;
  ahead: number;
  onConfirm(): void;
  onCancel(): void;
  onMove(checkIn: string, checkOut: string): Promise<boolean>;
  onForget(): void;
  onLapse(): void;
}) {
  const [mode, setMode] = useState<"" | "move" | "cancel">("");
  const [from, setFrom] = useState(booking.checkIn);
  const [to, setTo] = useState(booking.checkOut);
  const [now, setNow] = useState(() => Date.now());

  const held = booking.status === "held";
  useEffect(() => {
    if (!held) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [held]);

  const left = held && booking.holdExpiresAt ? Math.max(0, Math.ceil((Date.parse(booking.holdExpiresAt) - now) / 1000)) : 0;
  const due = held && left === 0;
  useEffect(() => {
    if (!due) return;
    const timer = setTimeout(onLapse, 400); // ask the desk, rather than guess
    return () => clearTimeout(timer);
    // onLapse changes on every render; only the moment of running out matters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due]);
  const days = daysBetween(today, booking.checkIn);
  const refund = refundFor(booking.totalPrice, days);
  const nights = daysBetween(booking.checkIn, booking.checkOut);
  const live = booking.status === "held" || booking.status === "confirmed" || booking.status === "waiting";
  const newNights = daysBetween(from, to);

  return (
    <article className={`stay ${booking.status}`} data-id={booking.id}>
      <header>
        <span className="badge">{STATUS[booking.status]}</span>
        <span>{booking.guestName}</span>
      </header>
      <p>
        {showDate(booking.checkIn)} → {showDate(booking.checkOut)}
        <br />
        {plural(nights, "night")} · {showMoney(booking.totalPrice)}
        {booking.status === "cancelled" && booking.refundAmount > 0 && ` · refunded ${showMoney(booking.refundAmount)}`}
      </p>
      {held && (
        <p className="countdown">
          {left > 0 ? `Held for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} more` : "The hold is running out…"}
        </p>
      )}
      {booking.status === "waiting" && (
        <p className="small">
          {booking.checkIn < today
            ? "These dates have passed."
            : ahead
              ? `${plural(ahead, "earlier request")} for some of these nights.`
              : "You're first in line for these nights."}
        </p>
      )}

      {mode === "cancel" ? (
        <div className="confirm">
          <span>
            {booking.status === "confirmed"
              ? `Cancel this stay? Check-in is ${days <= 0 ? "today or past" : `in ${plural(days, "day")}`}, so you get back ${refund ? showMoney(refund) : "nothing"}.`
              : booking.status === "held"
                ? "Release this hold?"
                : "Leave the waiting list?"}
          </span>
          <div className="actions">
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => {
                setMode("");
                onCancel();
              }}
            >
              Yes, cancel
            </button>
            <button type="button" onClick={() => setMode("")}>
              Keep it
            </button>
          </div>
        </div>
      ) : mode === "move" ? (
        <div className="confirm">
          <div className="pair">
            <label>
              New check-in
              <input type="date" value={from} min={today} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              New check-out
              <input type="date" value={to} min={from ? addDays(from, 1) : today} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          {newNights >= 1 && newNights <= MAX_NIGHTS && price > 0 && (
            <span className="small">
              {plural(newNights, "night")}, {showMoney(newNights * price)} in all.
            </span>
          )}
          <div className="actions">
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={async () => {
                if (await onMove(from, to)) setMode("");
              }}
            >
              Move stay
            </button>
            <button type="button" onClick={() => setMode("")}>
              Keep dates
            </button>
          </div>
        </div>
      ) : (
        <div className="actions">
          {held && (
            <button type="button" className="primary" onClick={onConfirm} disabled={busy}>
              Confirm booking
            </button>
          )}
          {booking.status === "confirmed" && (
            <button
              type="button"
              onClick={() => {
                setFrom(booking.checkIn);
                setTo(booking.checkOut);
                setMode("move");
              }}
              disabled={busy}
            >
              Change dates
            </button>
          )}
          {live && (
            <button type="button" onClick={() => setMode("cancel")} disabled={busy}>
              {booking.status === "waiting" ? "Leave the list" : held ? "Release" : "Cancel stay"}
            </button>
          )}
          {!live && (
            <button type="button" onClick={onForget}>
              Remove from my list
            </button>
          )}
        </div>
      )}
    </article>
  );
}
