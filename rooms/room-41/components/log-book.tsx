"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { nightsBetween } from "@/lib/booking/dates";
import { MAX_NIGHTS, refundFor } from "@/lib/booking/rules";
import type { Booking, RoomInfo } from "@/lib/booking/types";
import { useBeside } from "./beside";
import { Calendar, type Picked } from "./calendar";
import { clock, count, money, nightsIn, shortDate } from "./format";
import type { Desk, News } from "./use-stays";

const NOTHING: Picked = { checkIn: "", checkOut: "" };
const LIVE = new Set(["held", "confirmed", "waiting"]);
const STATUS = { held: "On hold", confirmed: "Booked", waiting: "Waiting list", cancelled: "Cancelled", expired: "Hold ran out" };

type Page = "book" | "stays";
/** `after` is the last news the guest had when this was said. */
type Message = { tone: "good" | "bad"; text: string; after: News | null } | null;

/** What is still wrong with these dates, or "" when they can be sent. */
function problemWith({ checkIn, checkOut }: Picked, today: string): string {
  if (!checkIn) return "Choose the day you arrive.";
  if (checkIn < today) return "The day you arrive must be today or later.";
  if (!checkOut) return "Now choose the day you leave. The room is yours until then, and free for the next guest that same day.";
  if (checkOut <= checkIn) return "The day you leave must come after the day you arrive.";
  const nights = nightsIn({ checkIn, checkOut });
  return nights > MAX_NIGHTS ? `A stay can be at most ${MAX_NIGHTS} nights, and this would be ${nights}.` : "";
}

/** Enter in a field does what the main button does. The hotel's frame may not allow real forms. */
const onEnter = (go: () => void) => (e: KeyboardEvent) => {
  if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
  e.preventDefault();
  go();
};

export function LogBook({ room, desk, page, onPage, onClose, onStamp, onTell }: {
  room: RoomInfo;
  desk: Desk;
  page: Page;
  onPage(page: Page): void;
  onClose(): void;
  onStamp(cue: "stamp" | "pen" | "page" | "refuse"): void;
  /** Says something over the room, for a guest who has already closed the book. */
  onTell(text: string): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const leaf = useRef<HTMLElement>(null);
  const [picked, setPicked] = useState<Picked>(NOTHING);
  const [month, setMonth] = useState("");
  const [movingId, setMovingId] = useState("");
  const [message, setMessage] = useState<Message>(null);
  const [heard, setHeard] = useState(desk.news);
  const [name, setName] = useState("");
  const title = useId();

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  // The button that was pressed is often gone afterwards. Keep the keyboard on the page it was on.
  useEffect(() => {
    if (document.activeElement === document.body) leaf.current?.focus({ preventScroll: true });
  });

  const { today, nights, reach, news, busy } = desk;
  const latest = useRef(news);
  useEffect(() => {
    latest.current = news;
  }, [news]);
  const hush = () => {
    setMessage(null);
    setHeard(news);
  };
  const shownMonth = month || today.slice(0, 7);
  const turnTo = useCallback((m: string) => {
    if (!/^\d{4}-\d{2}$/.test(m)) return;
    setMonth(m);
    reach(`${m}-01`);
  }, [reach]);

  const live = desk.stays.filter((s) => LIVE.has(s.status));
  const mine = useMemo(() => new Set(desk.stays.filter((s) => s.status === "held" || s.status === "confirmed").flatMap((s) => nightsBetween(s.checkIn, s.checkOut))), [desk.stays]);
  const moving = desk.stays.find((s) => s.id === movingId && s.status === "confirmed") ?? null;
  const ownNights = useMemo(() => new Set(moving ? nightsBetween(moving.checkIn, moving.checkOut) : []), [moving]);
  const isFree = useCallback((date: string) => (ownNights.has(date) ? true : nights.get(date)), [nights, ownNights]);

  const type = (next: Picked) => {
    hush();
    setPicked(next);
    if (next.checkIn >= today && next.checkIn !== picked.checkIn) turnTo(next.checkIn.slice(0, 7));
  };
  const pick = (date: string) => {
    const leaving = picked.checkIn >= today && !picked.checkOut && date > picked.checkIn;
    const tooLong = leaving && nightsIn({ checkIn: picked.checkIn, checkOut: date }) > MAX_NIGHTS;
    hush();
    if (tooLong) setMessage({ tone: "bad", text: `A stay can be at most ${MAX_NIGHTS} nights.`, after: news });
    else setPicked(leaving ? { ...picked, checkOut: date } : { checkIn: date, checkOut: "" });
  };

  const run = async (work: () => Promise<Booking>, done: (b: Booking) => string, cue: "stamp" | "pen" = "stamp") => {
    if (busy) return null;
    const report = (tone: "good" | "bad", text: string) => {
      if (dialog.current) setMessage({ tone, text, after: latest.current });
      else onTell(text);
    };
    hush();
    try {
      const booking = await work();
      report("good", done(booking));
      onStamp(cue);
      return booking;
    } catch (error) {
      report("bad", error instanceof Error ? error.message : "That did not work. Please try again.");
      onStamp("refuse");
      return null;
    }
  };

  const book = async (how: "book" | "hold" | "wait") => {
    const made = await run(
      () => desk.book(name, picked, how),
      (b) => b.status === "held" ? "The nights are held for you. Confirm before the time runs out."
        : b.status === "waiting" ? "You are on the waiting list. The stay is booked for you as soon as every night is free."
        : how === "wait" ? "Every night was free after all, so your stay is booked."
        : "Your stay is booked. The lamp will be lit.",
    );
    if (made) {
      setPicked(NOTHING);
      onPage("stays");
    }
  };

  const startMove = (b: Booking) => {
    setMovingId(b.id);
    hush();
    setPicked({ checkIn: b.checkIn, checkOut: b.checkOut });
    turnTo((b.checkIn < today ? today : b.checkIn).slice(0, 7));
  };
  const stopMove = () => {
    setMovingId("");
    setPicked(NOTHING);
  };
  const saveMove = async () => {
    if (!moving) return;
    const moved = await run(() => desk.move(moving.id, picked), (b) => `Your stay is now ${shortDate(b.checkIn)} to ${shortDate(b.checkOut)}.`, "pen");
    if (moved) stopMove();
  };

  const open = (next: Page) => {
    if (next === page) return;
    stopMove();
    hush();
    onStamp("page");
    onPage(next);
  };

  const beside = useBeside(() => dialog.current?.close());

  return (
    <dialog ref={dialog} className="book" data-panel aria-labelledby={title} onClose={onClose} {...beside}>
      <div className="spread">
        <div className="ribbons" role="tablist" aria-label="Log book pages">
          <button type="button" role="tab" id="tab-book" aria-controls="book-page" aria-selected={page === "book"} onClick={() => open("book")}>Book a stay</button>
          <button type="button" role="tab" id="tab-stays" aria-controls="book-page" aria-selected={page === "stays"} onClick={() => open("stays")}>
            Your stays{live.length > 0 && <span className="tally">{live.length}</span>}
          </button>
        </div>
        <button type="button" className="close" onClick={() => dialog.current?.close()} aria-label="Close the log book">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>

        <section className="leaf left" aria-label="Calendar">
          <h2 id={title}>{room.name}</h2>
          <p className="rate">{money(room.pricePerNight)} a night, for one or two</p>
          <Calendar
            today={today}
            picked={page === "stays" && !moving ? NOTHING : picked}
            onPick={(date) => {
              if (page === "book" || moving) return pick(date);
              open("book");
              setPicked({ checkIn: date, checkOut: "" });
            }}
            isFree={isFree}
            isMine={(d) => mine.has(d)}
            month={shownMonth}
            onMonth={turnTo}
          />
        </section>

        <section ref={leaf} tabIndex={-1} className="leaf right" id="book-page" role="tabpanel" aria-labelledby={page === "book" ? "tab-book" : "tab-stays"}>
          <div className="notices" role="status">
            {desk.offline && <p className="notice" data-tone="bad">The hotel is not answering. Trying again.</p>}
            {news && news !== heard && <p className="notice" data-tone={news.tone}>{news.text}</p>}
            {message && message.after === news && <p className="notice" data-tone={message.tone}>{message.text}</p>}
          </div>
          {page === "book" ? (
            <BookForm room={room} today={today} picked={picked} onType={type} isFree={isFree} name={name} onName={setName} busy={busy} onBook={book} />
          ) : moving ? (
            <MoveForm room={room} today={today} stay={moving} picked={picked} onType={type} isFree={isFree} busy={busy} onSave={saveMove} onStop={stopMove} />
          ) : (
            <Stays
              desk={desk}
              busy={busy}
              onConfirm={(b) => void run(() => desk.confirm(b.id), () => "Your stay is booked. The lamp will be lit.")}
              onCancel={(b) => run(() => desk.cancel(b), (c) => b.status === "waiting" ? "You are off the waiting list." : b.status === "held" ? "The hold is released." : c.refundAmount ? `Your stay is cancelled. You get ${money(c.refundAmount)} back.` : "Your stay is cancelled. It was too late for a refund.", "pen")}
              onMove={startMove}
              onFind={(id) => run(() => desk.find(id), () => "Found it.", "pen")}
              onNew={() => open("book")}
            />
          )}
        </section>
      </div>
    </dialog>
  );
}

function DateFields({ today, picked, onType }: { today: string; picked: Picked; onType(p: Picked): void }) {
  return (
    <div className="pair">
      <label>
        <span>Arrive</span>
        <input type="date" value={picked.checkIn} min={today} max="9999-12-30" onChange={(e) => onType({ ...picked, checkIn: e.target.value })} />
      </label>
      <label>
        <span>Leave</span>
        <input type="date" value={picked.checkOut} min={today} max="9999-12-31" onChange={(e) => onType({ ...picked, checkOut: e.target.value })} />
      </label>
    </div>
  );
}

function BookForm({ room, today, picked, onType, isFree, name, onName, busy, onBook }: {
  room: RoomInfo;
  today: string;
  picked: Picked;
  onType(p: Picked): void;
  isFree(date: string): boolean | undefined;
  name: string;
  onName(name: string): void;
  busy: boolean;
  onBook(how: "book" | "hold" | "wait"): void;
}) {
  const problem = problemWith(picked, today);
  const nights = problem ? [] : nightsBetween(picked.checkIn, picked.checkOut);
  const taken = nights.filter((n) => isFree(n) === false);
  const nameField = useRef<HTMLInputElement>(null);
  const [asked, setAsked] = useState(false);
  const missing = asked && !name.trim();

  const go = (how: "book" | "hold" | "wait") => {
    setAsked(true);
    if (!name.trim()) nameField.current?.focus();
    else onBook(how);
  };
  const main = () => {
    if (!problem && !busy) go(taken.length ? "wait" : "book");
  };

  return (
    <div className="form" onKeyDown={onEnter(main)}>
      <DateFields today={today} picked={picked} onType={onType} />
      <label>
        <span>Guest name</span>
        <input ref={nameField} type="text" value={name} maxLength={100} autoComplete="name" aria-invalid={missing || undefined} aria-describedby={missing ? "name-missing" : undefined} onChange={(e) => onName(e.target.value)} />
        {missing && <em id="name-missing">Please write a name for the log.</em>}
      </label>

      {problem ? (
        <p className="prompt">{problem}</p>
      ) : (
        <>
          <dl className="bill">
            <div><dt>{count(nights.length, "night")} at {money(room.pricePerNight)}</dt><dd>{money(nights.length * room.pricePerNight)}</dd></div>
          </dl>
          {taken.length > 0 && (
            <p className="prompt">
              {nights.length === 1 ? "This night is taken." : taken.length === nights.length ? "These nights are taken." : `${taken.length} of these ${nights.length} nights ${taken.length === 1 ? "is" : "are"} taken.`}{" "}
              Join the waiting list, and the stay is booked for you as soon as every night is free.
            </p>
          )}
          <div className="actions">
            {taken.length > 0 ? (
              <button type="button" className="ink" disabled={busy} onClick={main}>Join the waiting list</button>
            ) : (
              <>
                <button type="button" className="ink" disabled={busy} onClick={main}>Book {count(nights.length, "night")}</button>
                <button type="button" className="line" disabled={busy} onClick={() => go("hold")}>Hold while I decide</button>
              </>
            )}
          </div>
        </>
      )}
      <p className="terms">Cancel a week or more ahead and you get everything back. Two to six days ahead, half. After that, nothing.</p>
    </div>
  );
}

function MoveForm({ room, today, stay, picked, onType, isFree, busy, onSave, onStop }: {
  room: RoomInfo;
  today: string;
  stay: Booking;
  picked: Picked;
  onType(p: Picked): void;
  isFree(date: string): boolean | undefined;
  busy: boolean;
  onSave(): void;
  onStop(): void;
}) {
  const same = picked.checkIn === stay.checkIn && picked.checkOut === stay.checkOut;
  const begun = stay.checkIn < today && picked.checkIn === stay.checkIn;
  const problem = begun ? "This stay has already begun, so its arrival day cannot be kept. Choose a new one from today on." : problemWith(picked, today);
  const nights = problem ? [] : nightsBetween(picked.checkIn, picked.checkOut);
  const taken = nights.filter((n) => isFree(n) === false).length;
  const price = nights.length * room.pricePerNight, difference = price - stay.totalPrice;
  const ready = !problem && !same && !taken && !busy;
  const main = () => {
    if (ready) onSave();
  };
  return (
    <div className="form" onKeyDown={onEnter(main)}>
      <h3>Change dates</h3>
      <p className="prompt">Now {shortDate(stay.checkIn)} to {shortDate(stay.checkOut)}. Choose new dates here or in the calendar.</p>
      <DateFields today={today} picked={picked} onType={onType} />
      {problem && <p className="prompt">{problem}</p>}
      {!problem && !same && (
        <dl className="bill">
          <div><dt>{count(nights.length, "night")} at {money(room.pricePerNight)}</dt><dd>{money(price)}</dd></div>
          {difference !== 0 && <div><dt>{difference > 0 ? "More than before" : "Less than before"}</dt><dd>{money(Math.abs(difference))}</dd></div>}
        </dl>
      )}
      {taken > 0 && <p className="prompt">{taken === 1 ? "One of these nights is" : `${taken} of these nights are`} taken. Your stay keeps its old dates until you find free ones.</p>}
      <div className="actions">
        <button type="button" className="ink" disabled={!ready} onClick={main}>Move my stay</button>
        <button type="button" className="line" onClick={onStop}>Keep the old dates</button>
      </div>
    </div>
  );
}

function Stays({ desk, busy, onConfirm, onCancel, onMove, onFind, onNew }: {
  desk: Desk;
  busy: boolean;
  onConfirm(b: Booking): void;
  onCancel(b: Booking): Promise<Booking | null>;
  onMove(b: Booking): void;
  onFind(id: string): Promise<Booking | null>;
  onNew(): void;
}) {
  /** The stay as it was when the guest was asked about it. If it changes, the question is off. */
  const [asking, setAsking] = useState<Booking | null>(null);
  const [reference, setReference] = useState("");
  const find = async () => {
    if (!busy && reference.trim() && (await onFind(reference))) setReference("");
  };

  return (
    <div className="stays">
      {desk.missing > 0 && (
        <p className="prompt">{desk.offline ? `${desk.stays.length ? "Some of your stays" : "Your stays"} cannot be shown right now. They are safe in the hotel's book.` : "Looking up your stays."}</p>
      )}
      {desk.stays.length === 0 && desk.missing === 0 && (
        <div className="empty">
          <h3>No stays yet</h3>
          <p className="prompt">Stays you book, hold or wait for in this browser are kept on this page.</p>
          <div className="actions"><button type="button" className="ink" onClick={onNew}>Book a stay</button></div>
        </div>
      )}
      <ul>
        {desk.stays.map((b) => {
          const left = b.holdExpiresAt ? Date.parse(b.holdExpiresAt) - desk.now : 0;
          const refund = b.status === "confirmed" ? refundFor(b.totalPrice, b.checkIn, desk.today) : 0;
          return (
            <li key={b.id} data-status={b.status}>
              <div className="entry">
                <h3>{shortDate(b.checkIn)} to {shortDate(b.checkOut)}</h3>
                <span className="status">{b.status === "held" ? `Held, ${clock(left)} left` : STATUS[b.status]}</span>
              </div>
              <p className="detail">
                {b.guestName}, {count(nightsIn(b), "night")}, {money(b.totalPrice)}
                {b.status === "cancelled" && b.refundAmount > 0 && `, ${money(b.refundAmount)} refunded`}
              </p>
              <p className="reference">Reference <code>{b.id}</code></p>
              {asking?.id === b.id && asking.status === b.status ? (
                <div className="ask" role="group" aria-label="Cancel this stay?">
                  <p>
                    {b.status === "waiting" ? "Give up your place on the waiting list?"
                      : b.status === "held" ? "Release these nights?"
                      : refund === 0 ? "Cancel this stay? It is too close to check-in for a refund."
                      : refund === b.totalPrice ? `Cancel this stay? You get all ${money(refund)} back.`
                      : `Cancel this stay? You get half back, ${money(refund)}.`}
                  </p>
                  <div className="actions">
                    <button type="button" className="red" disabled={busy} autoFocus onClick={async () => {
                      await onCancel(b);
                      setAsking(null);
                    }}>{b.status === "waiting" ? "Leave the list" : b.status === "held" ? "Release them" : "Cancel the stay"}</button>
                    <button type="button" className="line" onClick={() => setAsking(null)}>Keep it</button>
                  </div>
                </div>
              ) : (
                <div className="actions">
                  {b.status === "held" && <button type="button" className="ink" disabled={busy || left <= 0} onClick={() => onConfirm(b)}>Confirm for {money(b.totalPrice)}</button>}
                  {b.status === "confirmed" && <button type="button" className="line" disabled={busy} onClick={() => onMove(b)}>Change dates</button>}
                  {LIVE.has(b.status)
                    ? <button type="button" className="line" disabled={busy} onClick={() => setAsking(b)}>{b.status === "waiting" ? "Leave the list" : b.status === "held" ? "Release" : "Cancel"}</button>
                    : <button type="button" className="line" onClick={() => desk.forget(b.id)}>Remove from this page</button>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="find" onKeyDown={onEnter(() => void find())}>
        <label>
          <span>Find a stay by its reference</span>
          <input type="text" value={reference} placeholder="LR-XXXXX-XXXXX-XXXXX" autoComplete="off" spellCheck={false} onChange={(e) => setReference(e.target.value)} />
        </label>
        <button type="button" className="line" disabled={busy || !reference.trim()} onClick={() => void find()}>Find</button>
      </div>
    </div>
  );
}
