import { useEffect, useMemo, useRef } from "react";
import type { Booking } from "./api";
import Calendar from "./Calendar";
import { formatDay, formatRange, listDates, money, nightsOf, plural } from "./dates";
import { Countdown, NoteLine, Reference, Stamp } from "./parts";
import type { LedgerState } from "./useLedger";
import { reveal } from "./reveal";
import styles from "./Ledger.module.css";

export default function ReservePage({ s }: { s: LedgerState }) {
  const { room, selection, avail, entries, books, busy, changing, today } = s;
  const { checkIn, checkOut } = selection;
  const nameInput = useRef<HTMLInputElement>(null);
  const slips = useRef<HTMLDivElement>(null);
  const moved = changing ? books[changing] : null;

  const { mine, awaited } = useMemo(() => {
    const mine = new Set<string>();
    const awaited = new Set<string>();
    for (const { id } of entries) {
      const b = books[id];
      if (!b) continue;
      const into = b.status === "confirmed" || b.status === "held" ? mine : b.status === "waiting" ? awaited : null;
      if (into) for (const night of nightsOf(b.checkIn, b.checkOut)) into.add(night);
    }
    return { mine, awaited };
  }, [entries, books]);
  const moving = useMemo(() => new Set(moved ? nightsOf(moved.checkIn, moved.checkOut) : []), [moved]);

  const nights = checkIn && checkOut ? nightsOf(checkIn, checkOut) : [];
  const complete = nights.length > 0;
  const takenNights = nights.filter((d) => avail[d] === false && !moving.has(d));
  const checking = nights.some((d) => avail[d] === undefined && !moving.has(d));
  const total = room && complete ? nights.length * room.pricePerNight : null;
  const waitlistOnly = !moved && takenNights.length > 0;
  const unchanged = !!moved && checkIn === moved.checkIn && checkOut === moved.checkOut;
  const blocked = !room || !complete || checking || busy !== null;

  let guide: string;
  let tone: "plain" | "taken" | "free" = "plain";
  if (!checkIn) guide = moved ? "Choose the new day you arrive." : "Choose the day you arrive.";
  else if (!checkOut) {
    guide =
      avail[checkIn] === false && !moving.has(checkIn)
        ? "That night is taken, but you may wait for it. Now choose the day you leave."
        : "Now choose the day you leave.";
  } else if (checking) guide = "Checking those nights…";
  else if (takenNights.length) {
    tone = "taken";
    const own = takenNights.every((d) => mine.has(d));
    const one = takenNights.length === 1;
    const which = own
      ? `${listDates(takenNights)} already ${one ? "belongs" : "belong"} to a stay of yours.`
      : `${listDates(takenNights)} ${one ? "is" : "are"} already taken.`;
    guide = moved
      ? `${which} Choose other nights to move your stay.`
      : `${which} Join the waiting list and we will confirm your stay the moment every night is free.`;
  } else if (unchanged) guide = "Those are the dates you already have.";
  else {
    tone = "free";
    guide = nights.length === 1 ? "That night is free." : `All ${nights.length} nights are free.`;
  }

  const primary = () => {
    if (blocked) return;
    if (moved) {
      if (!takenNights.length && !unchanged) s.saveChange();
    } else s.create(waitlistOnly ? "wait" : "book");
  };

  /* A missing name is pointed out where it belongs. */
  const createAndPoint = (kind: "book" | "hold" | "wait") => {
    if (!s.name.trim()) nameInput.current?.focus({ preventScroll: true });
    s.create(kind);
  };

  const receipt = s.receipt ? books[s.receipt] : null;
  const held = entries
    .map((e) => books[e.id])
    .filter((b): b is Booking => b?.status === "held" && b.id !== s.receipt);
  const slipList = receipt ? [receipt, ...held] : held;

  /* Bring a fresh receipt into view, after the guest's finger has left the button. */
  useEffect(() => {
    if (!s.receipt) return;
    const timer = setTimeout(() => reveal(slips.current), 420);
    return () => clearTimeout(timer);
  }, [s.receipt]);

  /* "Change dates" and "Book again" begin at the top of the page, not wherever it was left. */
  const top = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (s.sentBack) top.current?.closest("[data-scroll]")?.scrollTo({ top: 0 });
  }, [s.sentBack]);

  const difference = moved && total !== null ? total - moved.totalPrice : 0;

  return (
    <>
      <span ref={top} />
      {moved ? (
        <div className={styles.moving} role="status">
          <p>
            <strong>Moving your stay</strong> of {formatRange(moved.checkIn, moved.checkOut)}, {money(moved.totalPrice)}.
            <span> Pick the new dates below; your present nights count as free.</span>
          </p>
          <button type="button" className={styles.textButton} onClick={s.endChange}>
            Keep the old dates
          </button>
        </div>
      ) : (
        room && <p className={styles.lede}>{room.description}</p>
      )}

      <Calendar
        month={s.month}
        today={today}
        selection={selection}
        avail={avail}
        mine={moved ? new Set([...mine].filter((d) => !moving.has(d))) : mine}
        awaited={awaited}
        moving={moving}
        onPick={s.pickDate}
        onMonth={s.showMonth}
      />

      <div className={styles.entry}>
        <dl className={`${styles.ledgerLines} ${styles.stayLines}`}>
          <div>
            <dt>Arrive</dt>
            <dd data-empty={!checkIn || undefined}>{checkIn ? formatDay(checkIn) : "—"}</dd>
          </div>
          <div>
            <dt>Depart</dt>
            <dd data-empty={!checkOut || undefined}>{checkOut ? formatDay(checkOut) : "—"}</dd>
          </div>
          <div className={styles.totalLine}>
            <dt>
              {complete && room ? `${plural(nights.length, "night")} × ${money(room.pricePerNight)}` : "Total"}
            </dt>
            <dd data-empty={total === null || undefined}>{total === null ? "—" : money(total)}</dd>
          </div>
        </dl>
        {moved && total !== null && difference !== 0 && (
          <p className={styles.difference}>
            {money(Math.abs(difference))} {difference > 0 ? "more" : "less"} than now
          </p>
        )}
        <div className={styles.guide}>
          <p data-tone={tone} aria-live="polite">
            {guide}
          </p>
          {checkIn && (
            <button type="button" className={styles.textButton} onClick={s.clearDates}>
              Clear dates
            </button>
          )}
        </div>
      </div>

      {!moved && (
        <div className={styles.signature}>
          <label htmlFor="ledger-guest" className={styles.label}>
            Guest’s name
          </label>
          <input
            id="ledger-guest"
            ref={nameInput}
            value={s.name}
            maxLength={100}
            autoComplete="name"
            spellCheck={false}
            placeholder="Sign here"
            onChange={(e) => s.setName(e.target.value)}
            onKeyDown={(e) => {
              /* No <form>: sandboxed frames may forbid submitting one. */
              if (e.key === "Enter" && !e.repeat && !e.nativeEvent.isComposing) {
                e.preventDefault();
                primary();
              }
            }}
          />
        </div>
      )}

      <div className={styles.actions} data-single={waitlistOnly || undefined}>
        {moved ? (
          <>
            <button
              type="button"
              className={styles.primary}
              disabled={blocked || takenNights.length > 0 || unchanged}
              onClick={s.saveChange}
            >
              {busy === "change" ? "Writing…" : "Save new dates"}
            </button>
            <button type="button" className={styles.secondary} onClick={s.endChange}>
              Keep old dates
            </button>
          </>
        ) : waitlistOnly ? (
          <button type="button" className={styles.primary} disabled={blocked} onClick={() => createAndPoint("wait")}>
            {busy === "wait" ? "Writing…" : "Join the waiting list"}
          </button>
        ) : (
          <>
            <button type="button" className={styles.primary} disabled={blocked} onClick={() => createAndPoint("book")}>
              {busy === "book" ? "Writing…" : "Book now"}
            </button>
            <button type="button" className={styles.secondary} disabled={blocked} onClick={() => createAndPoint("hold")}>
              {busy === "hold" ? "Writing…" : "Hold it for me"}
            </button>
          </>
        )}
      </div>
      {!moved && !waitlistOnly && <p className={styles.fine}>A hold keeps your nights for a short while, until you confirm.</p>}

      <NoteLine note={s.notes.form} />

      <div ref={slips} className={styles.slips}>
        {!moved && slipList.map((b) => <Slip key={b.id} s={s} booking={b} latest={b.id === s.receipt} />)}
      </div>

      <div className={styles.terms}>
        <h4>House rules on cancelling</h4>
        <table>
          <tbody>
            <tr>
              <th scope="row">7 days or more before check-in</th>
              <td>all refunded</td>
            </tr>
            <tr>
              <th scope="row">2 to 6 days before</th>
              <td>half refunded</td>
            </tr>
            <tr>
              <th scope="row">The day before, or the day itself</th>
              <td>no refund</td>
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

/** The paper slip the desk hands back: what just happened, or a hold still ticking. */
function Slip({ s, booking, latest }: { s: LedgerState; booking: Booking; latest: boolean }) {
  const { id, status } = booking;
  const lines: Record<Booking["status"], string> = {
    held: "Set aside for you. Confirm before the time runs out, or the nights are released.",
    confirmed: "It is written in the book. We will keep the window clean for you.",
    waiting: "You are on the waiting list. It confirms by itself when the nights come free.",
    cancelled: "This stay was cancelled.",
    expired: "The hold ran out and the nights were released. Nothing was charged.",
  };
  return (
    <section className={styles.slip} data-status={status} aria-label={`Booking ${id}`}>
      <div className={styles.slipHead}>
        <div>
          <p className={styles.dates}>{formatRange(booking.checkIn, booking.checkOut)}</p>
          <p className={styles.sub}>
            {booking.guestName} · {money(booking.totalPrice)}
          </p>
        </div>
        <Stamp status={status} />
      </div>
      <p className={styles.slipText} role="status">
        {lines[status]}
      </p>
      {status === "held" && booking.holdExpiresAt && (
        <div className={styles.holdRow}>
          <Countdown until={booking.holdExpiresAt} className={styles.clock} />
          <button type="button" className={styles.primary} disabled={s.busy !== null} onClick={() => s.confirm(id)}>
            {s.busy === `confirm:${id}` ? "Writing…" : "Confirm"}
          </button>
        </div>
      )}
      <NoteLine note={s.notes[id]?.tone === "error" ? s.notes[id] : undefined} />
      <Reference id={id} />
      <div className={styles.slipFoot}>
        <button type="button" className={styles.textButton} onClick={() => s.showStay(id)}>
          See it in Your stays
        </button>
        {latest && status !== "held" && (
          <button type="button" className={styles.textButton} onClick={s.dismissReceipt}>
            Dismiss
          </button>
        )}
      </div>
    </section>
  );
}
