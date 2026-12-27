import { useId, useRef, useState } from "react";
import { countNights, isClosed, type Booking } from "@/lib/client/bookings";
import { CARD_ID, goTo, onEnter, STAYS_ID } from "./hooks";
import { BookingNumber, ForgetButton, GuestName, HoldClock, NoteLine, Stamp, StayActions } from "./StayParts";
import type { FrontDesk } from "./useFrontDesk";
import { MISSING_NEWS, money, nightCount, STATUS_WORDS, stayDates } from "./wording";
import paper from "./Paper.module.css";
import styles from "./StayList.module.css";

/** Every booking of this browser, each on a slip of paper, and a search for those made elsewhere. */
export default function StayList({ desk }: { desk: FrontDesk }) {
  const titleId = useId();
  const stays = [...desk.mine].sort((a, b) => urgency(a, desk.today) - urgency(b, desk.today) || (a.checkIn < b.checkIn ? -1 : 1));
  const missingNumbers = desk.store.getMissingNumbers();
  const count = stays.length + missingNumbers.length;
  return (
    <section className={styles.stays} id={STAYS_ID} aria-labelledby={titleId}>
      <header className={styles.header}>
        <h3 id={titleId} tabIndex={-1}>
          Your stays
        </h3>
        <FindStay desk={desk} />
      </header>
      {count > 0 ? (
        <ul className={styles.slips}>
          {stays.map((booking) => (
            <Slip key={booking.id} desk={desk} booking={booking} />
          ))}
          {missingNumbers.map((number) => (
            <li key={number} className={`${paper.sheet} ${styles.slip}`} tabIndex={-1}>
              <p className={styles.news}>{MISSING_NEWS}</p>
              <BookingNumber id={number} />
              <ForgetButton desk={desk} id={number} />
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.nothing}>
          {desk.store.isLookingForMine()
            ? "Looking in the ledger for your stays."
            : "None yet. Whatever you book, hold or wait for in this browser is kept here."}
        </p>
      )}
      {!desk.store.remembersStays && count > 0 && (
        <p className={styles.nothing}>
          This browser will not remember your stays once the page is closed. Please keep the booking numbers.
        </p>
      )}
    </section>
  );
}

/** Holds are running out, so they come first. What is over goes last. */
function urgency(booking: Booking, today: string): number {
  if (isClosed(booking) || booking.checkOut <= today) return 2;
  return booking.status === "held" ? 0 : 1;
}

function Slip({ desk, booking }: { desk: FrontDesk; booking: Booking }) {
  const closed = isClosed(booking);
  const isMissing = desk.store.isMissing(booking.id);
  const isMoving = desk.moving?.id === booking.id;
  const hasNote = desk.note?.place === booking.id;
  return (
    <li className={`${paper.sheet} ${styles.slip}`} data-closed={closed || undefined} tabIndex={-1}>
      <div className={styles.top}>
        {!isMissing && (
          <>
            <Stamp status={booking.status} className={styles.stamp} />
            <span className={paper.hidden}>{STATUS_WORDS[booking.status]}</span>
          </>
        )}
        <GuestName name={booking.guestName} className={styles.name} />
      </div>
      <p className={styles.dates}>{stayDates(booking)}</p>
      <p className={styles.price}>
        {nightCount(countNights(booking))}, {money(booking.totalPrice)}
      </p>
      {!isMissing && booking.holdExpiresAt && <HoldClock until={booking.holdExpiresAt} announces />}
      {hasNote && !isMissing ? (
        <NoteLine desk={desk} place={booking.id} />
      ) : (
        <p className={styles.news}>{isMissing ? MISSING_NEWS : desk.newsOf(booking)}</p>
      )}
      <BookingNumber id={booking.id} />
      <div className={styles.foot}>
        {isMoving ? <p className={styles.moving}>Being moved. Choose the new nights above.</p> : <StayActions desk={desk} booking={booking} />}
      </div>
    </li>
  );
}

function FindStay({ desk }: { desk: FrontDesk }) {
  const [number, setNumber] = useState("");
  const fieldId = useId();
  const field = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLDivElement>(null);
  const hasNote = desk.note?.place === "find";
  async function find() {
    if (await desk.find(number.trim())) {
      setNumber("");
      goTo(CARD_ID);
    } else {
      field.current?.focus();
      requestAnimationFrame(() => form.current?.scrollIntoView({ block: "nearest" })); // with the note below the field
    }
  }
  return (
    <div ref={form} className={styles.find} role="search">
      <label htmlFor={fieldId}>Booked elsewhere? Find a stay by its number</label>
      <input
        id={fieldId}
        ref={field}
        value={number}
        onChange={(event) => setNumber(event.target.value)}
        onKeyDown={onEnter(find)}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder="Booking number"
        aria-invalid={hasNote || undefined}
        aria-describedby={hasNote ? "reservations-note-find" : undefined}
      />
      <button type="button" className={styles.findButton} aria-disabled={desk.busy !== null} onClick={find}>
        {desk.busy === "find" ? "Looking" : "Find it"}
      </button>
      <NoteLine desk={desk} place="find" />
    </div>
  );
}
