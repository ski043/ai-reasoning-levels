"use client";

/** The front desk: see free nights, hold, book, change, cancel, wait. */
import { useEffect, useRef, useState } from "react";
import { hotel, Refused, type Booking } from "@/lib/booking/client";
import { addDays, dayMonth, dollars, longDate, nightsBetween } from "@/lib/room/dates";
import { Calendar, type Range } from "./Calendar";
import { Stay, type StayActions } from "./Stay";
import type { House } from "./useHouse";

export type Tab = "book" | "mine" | "all";

const TABS: [Tab, string][] = [
  ["book", "Book a stay"],
  ["mine", "My stays"],
  ["all", "Guest book"],
];

const MAX_NIGHTS = 30;

/** Where a waiting booking stands among the others that want any of its nights. */
function placeInLine(bookings: Booking[], booking: Booking, today: string) {
  if (booking.status !== "waiting") return null;
  let place = 1;
  for (const other of bookings) {
    if (other.id === booking.id) break;
    if (other.status === "waiting" && other.checkIn >= today && other.checkIn < booking.checkOut && booking.checkIn < other.checkOut) place++;
  }
  return place;
}

function nightsOf(checkIn: string, checkOut: string) {
  const dates: string[] = [];
  for (let date = checkIn; date < checkOut; date = addDays(date, 1)) dates.push(date);
  return dates;
}

export function Reservations({
  house,
  tab,
  onTab,
  onClose,
  onAnswer,
  onHorizon,
  mine,
  onMine,
}: {
  house: House;
  tab: Tab;
  onTab: (tab: Tab) => void;
  onClose: () => void;
  /** The hotel said yes or no. */
  onAnswer: (good: boolean) => void;
  onHorizon: (date: string) => void;
  mine: Set<string>;
  onMine: (id: string) => void;
}) {
  const { today, bookings, room } = house;
  const [range, setRange] = useState<Range>({ checkIn: null, checkOut: null });
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem("room13.name") ?? "";
    } catch {
      return "";
    }
  });
  const [moving, setMoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ good: boolean; text: string } | null>(null);
  const [closed, setClosed] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => panel.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [tab]);

  const moved = bookings.find((b) => b.id === moving && b.status === "confirmed") ?? null;
  const price = room?.pricePerNight ?? 0;

  // nights of the guest's own stays, and of the stay being moved (which count as free for it)
  const own = new Set<string>();
  for (const b of bookings) {
    if (mine.has(b.id) && (b.status === "held" || b.status === "confirmed")) {
      for (const date of nightsOf(b.checkIn, b.checkOut)) own.add(date);
    }
  }
  const movedNights = new Set(moved ? nightsOf(moved.checkIn, moved.checkOut) : []);
  const nights = house.nights.map((n) => (movedNights.has(n.date) ? { date: n.date, available: true } : n));

  const { checkIn, checkOut } = range;
  const complete = checkIn !== null && checkOut !== null && checkOut > checkIn;
  const count = complete ? nightsBetween(checkIn, checkOut) : 0;
  const taken = complete ? nights.filter((n) => !n.available && n.date >= checkIn && n.date < checkOut).length : 0;
  const queued = complete
    ? bookings.filter((b) => b.status === "waiting" && b.checkIn >= today && b.checkIn < checkOut && checkIn < b.checkOut).length
    : 0;

  const pickRange = (next: Range) => {
    setRange(next);
    setMessage(null);
    if (next.checkOut) onHorizon(addDays(next.checkOut, 2));
  };

  /** Sends one request to the hotel and reports what came of it. */
  async function send(work: () => Promise<Booking>, told: (booking: Booking) => string, then?: (booking: Booking) => void) {
    setBusy(true);
    setMessage(null);
    try {
      const booking = await work();
      await house.refresh();
      setMessage({ good: true, text: told(booking) });
      onAnswer(true);
      then?.(booking);
    } catch (error) {
      await house.refresh();
      setMessage({ good: false, text: error instanceof Refused ? error.message : "Something went wrong. Please try again." });
      onAnswer(false);
    } finally {
      setBusy(false);
    }
  }

  function book(kind: "book" | "hold" | "wait") {
    if (!complete) return;
    if (!name.trim()) {
      setMessage({ good: false, text: "Please write your name for the guest book." });
      nameField.current?.focus();
      return;
    }
    try {
      localStorage.setItem("room13.name", name.trim());
    } catch {
      // no storage in this frame; the name is simply not remembered
    }
    void send(
      () => hotel.create({ guestName: name, checkIn, checkOut, hold: kind === "hold", waitlist: kind === "wait" }),
      (b) =>
        b.status === "held"
          ? "Held. Confirm before the time runs out."
          : b.status === "waiting"
            ? "You are on the waiting list. If the nights come free, they are yours."
            : `Booked. The room expects you on ${longDate(b.checkIn)}.`,
      (b) => {
        onMine(b.id);
        setRange({ checkIn: null, checkOut: null });
        onTab("mine");
      },
    );
  }

  function move() {
    if (!complete || !moved) return;
    void send(
      () => hotel.move(moved.id, { checkIn, checkOut }),
      (b) => `Moved to ${dayMonth(b.checkIn)} – ${dayMonth(b.checkOut)}. New total ${dollars(b.totalPrice)}.`,
      (b) => {
        setMoving(null);
        setRange({ checkIn: null, checkOut: null });
        onTab(mine.has(b.id) ? "mine" : "all");
      },
    );
  }

  const actions: StayActions = {
    refresh: () => void house.refresh(),
    confirm: (booking) => void send(() => hotel.confirm(booking.id), () => "Confirmed. The bed is yours."),
    cancel: (booking) =>
      void send(
        () => hotel.cancel(booking.id),
        (b) => (b.refundAmount > 0 ? `Cancelled. ${dollars(b.refundAmount)} goes back to you.` : "Cancelled."),
      ),
    move: (booking) => {
      setMoving(booking.id);
      setRange({ checkIn: null, checkOut: null });
      setMessage(null);
      onTab("book");
    },
  };

  const card = (booking: Booking) => (
    <Stay key={booking.id} booking={booking} today={today} place={placeInLine(bookings, booking, today)} busy={busy} actions={actions} />
  );

  const myStays = bookings.filter((b) => mine.has(b.id)).reverse();
  const current = bookings
    .filter((b) => (b.status === "held" || b.status === "confirmed" || b.status === "waiting") && b.checkOut > today)
    .sort((a, b) => (a.checkIn < b.checkIn ? -1 : a.checkIn > b.checkIn ? 1 : 0));
  const past = bookings.filter((b) => !current.includes(b)).reverse();

  return (
    <aside className="panel" data-ui ref={panel} tabIndex={-1} aria-label="Reservations">
      <header className="panel-head">
        <div>
          <p className="eyebrow">Reservations</p>
          <h2>{room?.name ?? "Room 13"}</h2>
          {room && <p className="price">{dollars(room.pricePerNight)} a night</p>}
        </div>
        <button type="button" className="close" onClick={onClose} aria-label="Close reservations">
          ×
        </button>
      </header>

      <nav className="tabs">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id}
            onClick={() => {
              setMessage(null);
              onTab(id);
            }}
          >
            {label}
          </button>
        ))}
      </nav>

      <div className="messages" aria-live="polite">
        {house.trouble && <p className="message bad">{house.trouble}</p>}
        {message && <p className={`message ${message.good ? "good" : "bad"}`}>{message.text}</p>}
      </div>

      <div className="panel-body" ref={body}>
        {tab === "book" && (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (moved) move();
              else book(taken ? "wait" : "book");
            }}
          >
            {moved && (
              <p className="moving">
                Changing <strong>{moved.guestName}</strong>&rsquo;s stay, now {dayMonth(moved.checkIn)} – {dayMonth(moved.checkOut)}. Pick
                the new dates.
              </p>
            )}
            <Calendar today={today} nights={nights} own={own} value={range} onChange={pickRange} onMonth={onHorizon} />

            <div className="dates">
              <label>
                Arrive
                <input
                  type="date"
                  name="checkIn"
                  min={today}
                  value={checkIn ?? ""}
                  onChange={(e) => pickRange({ checkIn: e.target.value || null, checkOut })}
                />
              </label>
              <label>
                Leave
                <input
                  type="date"
                  name="checkOut"
                  min={addDays(checkIn ?? today, 1)}
                  value={checkOut ?? ""}
                  onChange={(e) => pickRange({ checkIn, checkOut: e.target.value || null })}
                />
              </label>
            </div>

            <div className="sum">
              {complete ? (
                <p>
                  <span>
                    {count} {count === 1 ? "night" : "nights"} × {dollars(price)}
                  </span>
                  <strong>{dollars(count * price)}</strong>
                </p>
              ) : (
                <p className="hint">
                  {checkIn && checkOut
                    ? "The morning you leave must come after the night you arrive."
                    : checkIn
                      ? "Now pick the morning you leave."
                      : "Pick the night you arrive. Taken nights can be picked too, to wait for them."}
                </p>
              )}
              {complete && checkIn < today && <p className="warn">That arrival date has already passed.</p>}
              {complete && count > MAX_NIGHTS && <p className="warn">A stay can be at most {MAX_NIGHTS} nights.</p>}
              {complete && taken > 0 && (
                <p className="warn">
                  {taken} of these nights {taken === 1 ? "is" : "are"} taken.
                  {!moved && " Join the waiting list and they are yours if they come free."}
                  {queued > 0 && !moved && ` ${queued} ${queued === 1 ? "guest is" : "guests are"} already in line.`}
                </p>
              )}
            </div>

            {!moved && (
              <label className="name">
                Your name, for the guest book
                <input ref={nameField} name="guestName" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
              </label>
            )}

            <div className="book-actions">
              {moved ? (
                <>
                  <button type="submit" className="primary" disabled={!complete || busy}>
                    Move to these dates
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoving(null);
                      setRange({ checkIn: null, checkOut: null });
                      onTab("mine");
                    }}
                  >
                    Never mind
                  </button>
                </>
              ) : taken > 0 ? (
                <button type="submit" className="primary" disabled={!complete || busy}>
                  Join the waiting list
                </button>
              ) : (
                <>
                  <button type="submit" className="primary" disabled={!complete || busy}>
                    Book now
                  </button>
                  <button type="button" disabled={!complete || busy} onClick={() => book("hold")}>
                    Hold these nights
                  </button>
                </>
              )}
            </div>
            <p className="fine">
              Check out by morning and the next guest may arrive the same day. Cancel 7 days ahead for a full refund, 2 to 6 days for
              half, later for none.
            </p>
          </form>
        )}

        {tab === "mine" &&
          (myStays.length ? (
            myStays.map(card)
          ) : (
            <p className="empty">Nothing yet. Stays you make from this browser appear here. The guest book lists every stay.</p>
          ))}

        {tab === "all" && (
          <>
            {current.length ? current.map(card) : <p className="empty">Nobody is expected. The bed is waiting.</p>}
            {past.length > 0 && (
              <button type="button" className="more" aria-expanded={closed} onClick={() => setClosed(!closed)}>
                {closed ? "Hide" : "Show"} {past.length} past and cancelled
              </button>
            )}
            {closed && past.map(card)}
          </>
        )}
      </div>
    </aside>
  );
}
