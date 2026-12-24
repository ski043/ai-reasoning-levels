"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { eachNight } from "@/lib/booking/dates";
import type { Booking } from "@/lib/booking/types";
import { DeskError, desk } from "./api";
import { Calendar, MAX_NIGHTS, type Stay, pickNight, tooLong } from "./Calendar";
import { addDays, addMonths, daysBetween, isRealDate, longDate, money, nightsText, ordinal, shortDate, stayText, today } from "./format";
import styles from "./register.module.css";
import type { Desk } from "./useDesk";

type Tab = "book" | "stays";

interface Props {
  desk: Desk;
  /** A night the guest clicked on the desk drawers. */
  startAt: { date: string; key: number } | null;
  onClose: () => void;
  /** The nights chosen so far, the one under the pointer, and the arrival while the day to leave is still open. */
  onNights: (nights: string[], preview: string | null, arrival: string | null) => void;
  onSound: (sound: "stamp" | "page" | "refuse") => void;
}

const STATUS_TEXT: Record<Booking["status"], string> = {
  held: "On hold",
  confirmed: "Confirmed",
  waiting: "Waiting list",
  cancelled: "Cancelled",
  expired: "Hold ran out",
};

const EMPTY: Stay = { checkIn: null, checkOut: null };

function refundPreview(booking: Booking): string {
  const days = daysBetween(today(), booking.checkIn);
  if (days >= 7) return `You get all of it back: ${money(booking.totalPrice)}.`;
  if (days >= 2) return `Less than 7 days before check-in, you get half back: ${money(Math.floor(booking.totalPrice / 2))}.`;
  return "Less than 2 days before check-in, there is no refund.";
}

export function Register({ desk: data, startAt, onClose, onNights, onSound }: Props) {
  const { room, bookings, mine, taken, refresh, remember } = data;
  const [tab, setTab] = useState<Tab>("book");
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [stay, setStay] = useState<Stay>(EMPTY);
  const [preview, setPreview] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [moving, setMoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; taken: boolean } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [done, setDone] = useState<Booking | null>(null);
  const panel = useRef<HTMLElement>(null);
  const ids = useId();

  // The receipt follows the booking: a hold can run out, and a waiting guest can get the room, while it is open.
  const receipt = done && (bookings.find((b) => b.id === done.id) ?? done);
  const movingBooking = bookings.find((b) => b.id === moving) ?? null;
  const active = (b: Booking) => b.status === "held" || b.status === "confirmed";
  const ownNights = useMemo(() => new Set(bookings.filter((b) => mine.has(b.id) && active(b)).flatMap((b) => eachNight(b.checkIn, b.checkOut))), [bookings, mine]);
  // While a stay is being moved, its own old nights count as free.
  const blocked = useMemo(() => {
    if (!movingBooking) return taken;
    const free = new Set(taken);
    for (const night of eachNight(movingBooking.checkIn, movingBooking.checkOut)) free.delete(night);
    return free;
  }, [taken, movingBooking]);

  const { checkIn, checkOut } = stay;
  const complete = checkIn !== null && checkOut !== null;
  // A half-typed year such as 0002 is a real date too, so look at the length before listing the nights.
  const length = complete ? daysBetween(checkIn, checkOut) : 0;
  const over = checkIn !== null && checkIn < today();
  const valid = complete && length >= 1 && length <= MAX_NIGHTS && !over;
  const reason = over ? "That day is over. Please arrive today or later." : complete && length < 1 ? "You would leave before you arrive." : complete && length > MAX_NIGHTS ? tooLong(length) : null;
  const nights = useMemo(() => (valid ? eachNight(checkIn, checkOut) : checkIn ? [checkIn] : []), [checkIn, checkOut, valid]);
  const conflicts = valid ? nights.filter((n) => blocked.has(n)) : [];
  const price = room ? nights.length * room.pricePerNight : 0;

  const arrival = tab === "book" && !done && checkOut === null ? checkIn : null;
  useEffect(() => onNights(nights, preview, arrival), [nights, preview, arrival, onNights]);
  useEffect(() => () => onNights([], null, null), [onNights]);

  useEffect(() => {
    if (!startAt) return;
    setTab("book");
    pick(startAt.date);
    setMonth(startAt.date.slice(0, 7));
    // One click on a drawer is one night picked, whatever else has changed since.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAt]);

  // The button that was just used may be gone now. Keep the keyboard in the register.
  useEffect(() => {
    if (document.activeElement === document.body) panel.current?.focus({ preventScroll: true });
  }, [tab, done, bookings]);
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);

  // Escape closes the register wherever the focus is, also after a click into the room.
  const close = useRef(onClose);
  useEffect(() => void (close.current = onClose));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && close.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const choose = (next: Stay) => {
    setDone(null);
    setError(null);
    setNote(null);
    setStay(next);
  };
  const pick = (date: string) => {
    const next = pickNight(stay, date);
    choose(next.stay);
    setNote(next.note);
  };

  const typeDate = (which: "checkIn" | "checkOut", value: string) => {
    const next = { ...stay, [which]: isRealDate(value) ? value : null };
    if (which === "checkIn" && next.checkIn && next.checkOut && next.checkOut <= next.checkIn) next.checkOut = addDays(next.checkIn, 1);
    choose(next);
    const first = today().slice(0, 7);
    const last = addMonths(first, 12);
    if (isRealDate(value)) setMonth(value.slice(0, 7) < first ? first : value.slice(0, 7) > last ? last : value.slice(0, 7));
  };

  /** Runs one request, shows what went wrong, and always looks at the real state afterwards. */
  const run = async (work: () => Promise<Booking>, after?: (booking: Booking) => void) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const booking = await work();
      onSound("stamp");
      after?.(booking);
    } catch (problem) {
      onSound("refuse");
      setError(problem instanceof DeskError ? { text: problem.message, taken: problem.taken } : { text: "Something went wrong. Please try again.", taken: false });
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const submit = (kind: "book" | "hold" | "waitlist") => {
    if (!name.trim()) {
      setError({ text: "Please write your name in the register first.", taken: false });
      panel.current?.querySelector<HTMLInputElement>("input[name=guestName]")?.focus();
      return;
    }
    if (!valid) return;
    void run(
      () => desk.book({ guestName: name, checkIn, checkOut, ...(kind === "hold" ? { hold: true } : kind === "waitlist" ? { waitlist: true } : {}) }),
      (booking) => {
        remember(booking.id);
        setDone(booking);
        setStay(EMPTY);
      },
    );
  };

  const stopMoving = () => {
    setMoving(null);
    choose(EMPTY);
  };

  return (
    <aside className={styles.panel} ref={panel} tabIndex={-1} role="dialog" aria-label="Guest register">
      <header className={styles.head}>
        <div>
          <p className={styles.kicker}>Room 51</p>
          <h2>Guest register</h2>
        </div>
        <button type="button" className={styles.close} onClick={onClose} aria-label="Close the register">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
        </button>
      </header>

      <div className={styles.tabs} role="tablist">
        {([["book", moving ? "Change dates" : "Book a stay"], ["stays", "Your stays"]] as const).map(([key, text]) => (
          <button key={key} type="button" role="tab" id={`${ids}-${key}`} aria-selected={tab === key} aria-controls={`${ids}-panel`} onClick={() => { setTab(key); setDone(null); setError(null); setNote(null); onSound("page"); }}>
            {text}
            {key === "stays" && mine.size > 0 && <span className={styles.count}>{bookings.filter((b) => mine.has(b.id) && (active(b) || b.status === "waiting")).length}</span>}
          </button>
        ))}
      </div>

      <div className={styles.page} role="tabpanel" id={`${ids}-panel`} aria-labelledby={`${ids}-${tab}`}>
        {data.problem && <p className={styles.error} role="alert">{data.problem}</p>}

        {tab === "book" ? (
          receipt ? (
            <Receipt booking={receipt} waitingPlace={placeInLine(receipt, bookings)} onStays={() => setTab("stays")} onAgain={() => setDone(null)} />
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); if (movingBooking) return; submit(conflicts.length ? "waitlist" : "book"); }}>
              {movingBooking ? (
                <p className={styles.notice}>
                  Moving the stay of <strong>{movingBooking.guestName}</strong>, now {stayText(movingBooking.checkIn, movingBooking.checkOut)}. Choose the new dates.
                </p>
              ) : (
                <p className={styles.lead}>One room, one guest, {room ? money(room.pricePerNight) : "…"} a night. Choose the day you arrive, then the day you leave.</p>
              )}
              <Calendar month={month} onMonth={setMonth} stay={stay} onPick={pick} taken={blocked} own={movingBooking ? new Set() : ownNights} onPreview={setPreview} />

              <div className={styles.fields}>
                <label>
                  Arrive
                  <input type="date" name="checkIn" min={today()} value={checkIn ?? ""} onChange={(e) => typeDate("checkIn", e.target.value)} />
                </label>
                <label>
                  Leave
                  <input type="date" name="checkOut" min={checkIn ? addDays(checkIn, 1) : addDays(today(), 1)} max={checkIn ? addDays(checkIn, 30) : undefined} value={checkOut ?? ""} onChange={(e) => typeDate("checkOut", e.target.value)} />
                </label>
                {!movingBooking && (
                  <label className={styles.wide}>
                    Name
                    <input type="text" name="guestName" autoComplete="name" maxLength={100} placeholder="Who is staying with us?" value={name} onChange={(e) => { setName(e.target.value); setError(null); }} />
                  </label>
                )}
              </div>

              {!movingBooking && <p className={styles.small}>Free cancellation until 7 days before check-in, half back until 2 days before. A hold costs nothing and keeps the room for a few minutes.</p>}

              <div className={styles.foot}>
                <div className={styles.total} aria-live="polite">
                  {valid ? (
                    <>
                      <span>{nightsText(nights.length)} at {room ? money(room.pricePerNight) : "…"}</span>
                      <strong>{money(price)}</strong>
                    </>
                  ) : (
                    <span data-wrong={reason !== null || note !== null || undefined}>{reason ?? note ?? (checkIn ? `Arriving ${longDate(checkIn)}. Now choose the day you leave.` : "Choose the day you arrive.")}</span>
                  )}
                </div>

                {conflicts.length > 0 && (
                  <p className={styles.notice} role={error?.taken ? "alert" : undefined}>
                    {error?.taken && "Somebody was a moment faster. "}
                    {conflicts.length === nights.length ? "These nights are" : `${conflicts.length === 1 ? "The night of" : "The nights of"} ${conflicts.slice(0, 3).map(shortDate).join(", ")}${conflicts.length > 3 ? " and others are" : conflicts.length === 1 ? " is" : " are"}`} already taken.{" "}
                    {movingBooking ? "Please choose other dates." : "Join the waiting list: the room is yours as soon as all your nights are free, and you pay nothing until then."}
                  </p>
                )}
                {error && !(error.taken && conflicts.length > 0) && <p className={styles.error} role="alert">{error.text}</p>}

                <div className={styles.actions}>
                  {movingBooking ? (
                    <>
                      <button type="button" className={styles.primary} disabled={!valid || busy || conflicts.length > 0} onClick={() => valid && void run(() => desk.move(movingBooking.id, checkIn, checkOut), () => { stopMoving(); setTab("stays"); })}>
                        Move the stay
                      </button>
                      <button type="button" className={styles.secondary} onClick={() => { stopMoving(); setTab("stays"); }}>Keep the old dates</button>
                    </>
                  ) : conflicts.length > 0 ? (
                    <button type="submit" className={styles.primary} disabled={busy}>Join the waiting list</button>
                  ) : (
                    <>
                      <button type="submit" className={styles.primary} disabled={!valid || busy}>Book this stay</button>
                      <button type="button" className={styles.secondary} disabled={!valid || busy} onClick={() => submit("hold")}>Hold it for a moment</button>
                    </>
                  )}
                </div>
              </div>
            </form>
          )
        ) : (
          <Stays
            bookings={bookings}
            mine={mine}
            busy={busy}
            error={error?.text ?? null}
            onConfirm={(b) => void run(() => desk.confirm(b.id))}
            onCancel={(b) => void run(() => desk.cancel(b.id))}
            onMove={(b) => {
              setMoving(b.id);
              choose({ checkIn: b.checkIn, checkOut: b.checkOut });
              setMonth(b.checkIn < today() ? today().slice(0, 7) : b.checkIn.slice(0, 7));
              setTab("book");
            }}
          />
        )}
      </div>
    </aside>
  );
}

/** How many older waiting guests want at least one of the same nights, plus one. */
function placeInLine(booking: Booking, all: Booking[]): number {
  const index = all.findIndex((b) => b.id === booking.id);
  const before = index < 0 ? all : all.slice(0, index);
  return 1 + before.filter((b) => b.status === "waiting" && b.checkIn < booking.checkOut && booking.checkIn < b.checkOut && b.checkIn >= today()).length;
}

function Receipt({ booking, waitingPlace, onStays, onAgain }: { booking: Booking; waitingPlace: number; onStays: () => void; onAgain: () => void }) {
  const title = { confirmed: "The room is yours", held: "We are holding it for you", waiting: "You are on the list", cancelled: "Cancelled", expired: "The hold ran out" }[booking.status];
  return (
    <section className={styles.receipt} aria-live="polite">
      <span className={styles.hole} aria-hidden="true" />
      <h3>{title}</h3>
      <dl>
        <div><dt>Guest</dt><dd>{booking.guestName}</dd></div>
        <div><dt>Arrive</dt><dd>{longDate(booking.checkIn)}</dd></div>
        <div><dt>Leave</dt><dd>{longDate(booking.checkOut)}</dd></div>
        <div><dt>Price</dt><dd>{money(booking.totalPrice)}</dd></div>
        <div><dt>Booking</dt><dd className={styles.code}>{booking.id}</dd></div>
      </dl>
      {booking.status === "held" && <p>Confirm it under “Your stays” before <Countdown until={booking.holdExpiresAt} /> runs out.</p>}
      {booking.status === "waiting" && <p>You are {ordinal(waitingPlace)} in line for these nights. If they become free, the room is booked for you at once.</p>}
      {booking.status === "expired" && <p>Nobody confirmed it in time, so its nights are free for everyone again. You can book them once more.</p>}
      {booking.status === "confirmed" && <p>Please mind your head. Everybody else does.</p>}
      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={onStays}>See your stays</button>
        <button type="button" className={styles.secondary} onClick={onAgain}>Book another</button>
      </div>
    </section>
  );
}

function Countdown({ until }: { until: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const left = Math.max(0, Math.ceil((Date.parse(until ?? "") - now) / 1000) || 0);
  return <span className={styles.countdown}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>;
}

interface StaysProps {
  bookings: Booking[];
  mine: ReadonlySet<string>;
  busy: boolean;
  error: string | null;
  onConfirm: (b: Booking) => void;
  onCancel: (b: Booking) => void;
  onMove: (b: Booking) => void;
}

function Stays({ bookings, mine, busy, error, onConfirm, onCancel, onMove }: StaysProps) {
  const [search, setSearch] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const wanted = search.trim().toLowerCase();
  const found = bookings.filter((b) => (wanted ? b.id.toLowerCase() === wanted || b.guestName.toLowerCase() === wanted : mine.has(b.id)));
  const rank = { held: 0, waiting: 1, confirmed: 1, cancelled: 2, expired: 2 };
  const list = [...found].sort((a, b) => rank[a.status] - rank[b.status] || a.checkIn.localeCompare(b.checkIn));

  // The buttons of a stay change with what happens to it, so the focus goes to the card itself.
  const backToCard = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.closest("li")?.focus();
    setAsking(null);
  };

  return (
    <div className={styles.stays}>
      <label className={styles.search}>
        Find a stay
        <input type="search" placeholder="Full name or booking number" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {list.length === 0 && <p className={styles.empty}>{wanted ? "Nobody by that name or number in the register." : "You have no stays yet. Stays you book in this browser appear here."}</p>}
      <ul>
        {list.map((b) => {
          const open = b.status === "held" || b.status === "confirmed" || b.status === "waiting";
          return (
            <li key={b.id} className={styles.stay} data-status={b.status} tabIndex={-1}>
              <div className={styles.stayHead}>
                <h3>{b.guestName}</h3>
                <span className={styles.status}>{STATUS_TEXT[b.status]}{b.status === "held" && <> <Countdown until={b.holdExpiresAt} /></>}</span>
              </div>
              <p className={styles.dates}>{longDate(b.checkIn)} to {longDate(b.checkOut)}</p>
              <p className={styles.meta}>
                {nightsText(daysBetween(b.checkIn, b.checkOut))}, {money(b.totalPrice)}
                {b.status === "waiting" && `. ${ordinal(placeInLine(b, bookings))} in line`}
                {b.status === "cancelled" && b.refundAmount > 0 && `. Refunded ${money(b.refundAmount)}`}
              </p>
              <p className={styles.code}>{b.id}</p>
              {open && (asking === b.id ? (
                <div className={styles.ask} role="group" aria-label="Cancel this stay?">
                  <p>{b.status === "confirmed" ? refundPreview(b) : b.status === "held" ? "The room becomes free for others at once." : "You will lose your place in line."}</p>
                  <div className={styles.actions}>
                    <button type="button" className={styles.primary} disabled={busy} onClick={(e) => { backToCard(e); onCancel(b); }}>Yes, cancel it</button>
                    <button type="button" className={styles.secondary} autoFocus onClick={backToCard}>Keep it</button>
                  </div>
                </div>
              ) : (
                <div className={styles.actions}>
                  {b.status === "held" && <button type="button" className={styles.primary} disabled={busy} onClick={(e) => { backToCard(e); onConfirm(b); }}>Confirm</button>}
                  {b.status === "confirmed" && <button type="button" className={styles.secondary} disabled={busy} onClick={() => onMove(b)}>Change dates</button>}
                  <button type="button" className={styles.secondary} disabled={busy} onClick={() => setAsking(b.id)}>{b.status === "waiting" ? "Leave the list" : b.status === "held" ? "Let it go" : "Cancel"}</button>
                </div>
              ))}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
