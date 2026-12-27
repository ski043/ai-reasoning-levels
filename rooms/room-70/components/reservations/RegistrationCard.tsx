import { useEffect, useId, useRef } from "react";
import {
  countNights,
  isClosed,
  MAX_NAME_LENGTH,
  MAX_NIGHTS,
  nameLength,
  refundShare,
  type Booking,
  type Stay,
} from "@/lib/client/bookings";
import { CARD_ID, goTo, onEnter, STAYS_ID } from "./hooks";
import { BookingNumber, GuestName, HoldClock, lettersOf, NoteLine, Remark, Stamp, StayActions } from "./StayParts";
import type { FrontDesk } from "./useFrontDesk";
import {
  cancellationTerms,
  cutNote,
  holdLength,
  listNights,
  MISSING_NEWS,
  money,
  movedTerms,
  nextInLine,
  nightCount,
  shortDay,
  stayDates,
  waitingTerms,
} from "./wording";
import paper from "./Paper.module.css";
import styles from "./RegistrationCard.module.css";

/** The paper card next to the calendar: a new booking, the booking just made, or a stay on the move. */
export default function RegistrationCard({ desk, holdSeconds }: { desk: FrontDesk; holdSeconds: number }) {
  const titleId = useId();
  const { card, cardBooking, moving } = desk;

  const cardKey = cardBooking ? `${card.kind} ${cardBooking.id}` : "new";
  const lastKey = useRef(cardKey);
  const isWaitingForNights = card.kind === "new" || (card.kind === "move" && !card.isFilledIn);
  useEffect(() => {
    // The button that was pressed is gone, so the focus moves to the top of what replaced it.
    if (lastKey.current !== cardKey && !isWaitingForNights) goTo(CARD_ID);
    lastKey.current = cardKey;
  }, [cardKey, isWaitingForNights]);

  const receiptTitle = cardBooking && (desk.store.isMissing(cardBooking.id) ? "One moment, please" : RECEIPT_TITLES[cardBooking.status]);
  const heading = moving ? "Change of dates" : (receiptTitle ?? "Registration card");
  return (
    <section className={`${paper.sheet} ${styles.card}`} id={CARD_ID} aria-labelledby={titleId} data-kind={card.kind}>
      <header className={styles.letterhead}>
        <Crest />
        <p className={styles.hotel}>{desk.store.getRoom()?.name ?? "The Mitzihorn Suite"}</p>
        <h3 id={titleId} tabIndex={-1}>
          {heading}
        </h3>
      </header>
      {moving ? (
        <MovingCard desk={desk} booking={moving} />
      ) : cardBooking ? (
        <Receipt desk={desk} booking={cardBooking} />
      ) : (
        <BlankCard desk={desk} holdSeconds={holdSeconds} />
      )}
    </section>
  );
}

const RECEIPT_TITLES = {
  confirmed: "You are booked",
  held: "Held for you",
  waiting: "On the waiting list",
  cancelled: "Cancelled",
  expired: "The hold has run out",
};

// ---------------------------------------------------------------- A new booking

function BlankCard({ desk, holdSeconds }: { desk: FrontDesk; holdSeconds: number }) {
  const nameId = useId();
  const nameField = useRef<HTMLInputElement>(null);
  const { stay, busy } = desk;
  const price = desk.store.getRoom()?.pricePerNight;
  const nameNote = desk.note?.place === "name" ? desk.note : null;
  const letters = nameLength(desk.guestName);

  useEffect(() => {
    if (nameNote) nameField.current?.focus();
  }, [nameNote]);

  // Nights that are the guest's own cannot be waited for: there is a better way to them.
  const isOwn = desk.ownNights.length > 0 && desk.ownNights.length === desk.takenNights.length;
  const mustWait = desk.takenNights.length > 0 && !isOwn;
  const own = isOwn && stay ? waysToOwnNights(desk, stay) : null;
  const submit = own ? own.act : () => desk.submit(mustWait ? "wait" : "book");
  return (
    <div>
      <div className={styles.field}>
        <label htmlFor={nameId}>
          Guest
          {letters > MAX_NAME_LENGTH - 20 && (
            <span className={styles.letters} data-too-many={letters > MAX_NAME_LENGTH || undefined}>
              {letters} of {MAX_NAME_LENGTH} characters
            </span>
          )}
        </label>
        <input
          id={nameId}
          ref={nameField}
          className={styles.nameLine}
          value={desk.guestName}
          onChange={(event) => desk.setGuestName(event.target.value)}
          onKeyDown={onEnter(submit)}
          style={lettersOf(desk.guestName)}
          autoComplete="name"
          autoCapitalize="words"
          spellCheck={false}
          placeholder="Your name"
          aria-invalid={nameNote !== null || undefined}
          aria-describedby={nameNote ? "reservations-note-name" : undefined}
        />
        <NoteLine desk={desk} place="name" />
      </div>

      <Dates stay={stay} />
      {stay && desk.cut && <Remark>{cutNote(stay, desk.cut)}</Remark>}
      <NoteLine desk={desk} place="nights" />
      <LengthControl desk={desk} />

      <p className={styles.sum}>
        <span>{price === undefined ? "One moment" : stay ? `${countNights(stay)} × ${money(price)} a night` : "Every night"}</span>
        <strong>{price !== undefined && money(price * (stay ? countNights(stay) : 1))}</strong>
      </p>

      <NoteLine desk={desk} place="card" />
      {own && <p className={styles.takenNote}>{own.words}</p>}
      {stay && mustWait && (
        <>
          <p className={styles.takenNote}>{whyWait(desk)}</p>
          <Terms isSerious={refundShare(stay, desk.today) === 0}>{waitingTerms(stay, desk.today)}</Terms>
        </>
      )}
      {stay && !mustWait && !own && <Terms>{cancellationTerms(stay, desk.today)}</Terms>}

      <div className={styles.actions}>
        {own ? (
          <button type="button" className={paper.primaryButton} aria-disabled={busy !== null} onClick={submit}>
            {own.button}
          </button>
        ) : mustWait ? (
          <button
            type="button"
            // While a stay of their own is in the way, waiting alone gets nobody anywhere.
            className={desk.ownNights.length > 0 ? paper.button : paper.primaryButton}
            aria-disabled={busy !== null}
            onClick={submit}
          >
            {busy === "wait" ? "Adding you to the list" : "Join the waiting list"}
          </button>
        ) : (
          <>
            <button type="button" className={paper.primaryButton} aria-disabled={busy !== null} onClick={submit}>
              {busy === "book" ? "Booking" : stay ? `Book ${nightCount(countNights(stay))}` : "Book"}
            </button>
            <button type="button" className={paper.button} aria-disabled={busy !== null} onClick={() => desk.submit("hold")}>
              {busy === "hold" ? "Holding" : "Hold it for a moment"}
            </button>
            <p className={styles.aboutHolds}>A hold is free and lasts {holdLength(holdSeconds)}.</p>
          </>
        )}
      </div>
    </div>
  );
}

/** What a guest can do who has chosen nights that are taken by nobody but themselves. */
function waysToOwnNights(desk: FrontDesk, stay: Stay): { words: string; button: string; act(): void } {
  const nights = listNights(desk.ownNights);
  if (desk.ownInTheWay.length > 1) {
    return {
      words: `You have ${nights} already, in ${desk.ownInTheWay.length} stays of your own. Change one of them first, or choose other nights.`,
      button: "Go to your stays",
      act: () => goTo(STAYS_ID),
    };
  }
  const [own] = desk.ownInTheWay;
  const verb = own.status === "held" ? "hold" : "have";
  if (stay.checkIn === own.checkIn && stay.checkOut === own.checkOut) {
    return { words: `You ${verb} exactly these nights already.`, button: "Show me that stay", act: () => desk.show(own) };
  }
  return {
    words: `You ${verb} ${nights} already, in your stay ${stayDates(own)}. It can be changed to the nights chosen here. You will see both side by side before anything changes.`,
    button: own.status === "held" ? "Change my hold to these nights" : "Change my stay to these nights",
    act: () => desk.startMoving(own, stay),
  };
}

function whyWait({ takenNights, ownNights }: FrontDesk): string {
  const areTaken = (nights: string[]) => `${listNights(nights)} ${nights.length === 1 ? "is" : "are"}`;
  if (ownNights.length > 0) {
    const others = takenNights.filter((night) => !ownNights.includes(night));
    return `${areTaken(others)} taken, and ${areTaken(ownNights)} yours already. On the waiting list this stay could only become yours once you have given up your own. Until then nothing is owed.`;
  }
  return `${areTaken(takenNights)} taken. On the waiting list the stay becomes yours by itself as soon as every night is free. Until then nothing is owed.`;
}

/** What comes back if the guest cancels. Set apart when that is less than anybody would expect. */
function Terms({ children, isSerious }: { children: React.ReactNode; isSerious?: boolean }) {
  return isSerious ? <Remark isSerious>{children}</Remark> : <p className={styles.terms}>{children}</p>;
}

function LengthControl({ desk }: { desk: FrontDesk }) {
  const { stay } = desk;
  const count = stay ? countNights(stay) : 0;
  return (
    <div className={styles.length} role="group" aria-label="Length of the stay">
      <button
        type="button"
        className={styles.step}
        aria-label="One night less"
        aria-disabled={count <= 1}
        onClick={() => count > 1 && desk.changeLength(-1)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3 8H13" />
        </svg>
      </button>
      <span>{stay ? nightCount(count) : "No nights yet"}</span>
      <button
        type="button"
        className={styles.step}
        aria-label="One night more"
        aria-disabled={count === 0 || count >= MAX_NIGHTS}
        onClick={() => count > 0 && count < MAX_NIGHTS && desk.changeLength(1)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3 8H13M8 3V13" />
        </svg>
      </button>
      {stay && (
        <button type="button" className={paper.textButton} onClick={desk.clearChoice}>
          Clear
        </button>
      )}
    </div>
  );
}

function Dates({ stay }: { stay: Stay | null }) {
  return (
    <dl className={styles.dates}>
      <div>
        <dt>Arriving</dt>
        <dd>{stay ? shortDay(stay.checkIn) : <span className={styles.empty}>choose a window</span>}</dd>
      </div>
      <div>
        <dt>Leaving</dt>
        <dd>{stay ? shortDay(stay.checkOut) : <span className={styles.empty}>the morning after</span>}</dd>
      </div>
    </dl>
  );
}

// ---------------------------------------------------------------- The booking just made

function Receipt({ desk, booking }: { desk: FrontDesk; booking: Booking }) {
  const isMissing = desk.store.isMissing(booking.id);
  const hasNote = desk.note?.place === booking.id;
  return (
    <div className={styles.receipt} data-closed={isClosed(booking) || undefined}>
      <div className={styles.field}>
        <span className={styles.label}>Guest</span>
        <GuestName name={booking.guestName} className={styles.nameLine} />
      </div>
      <Dates stay={booking} />
      <div className={styles.sum}>
        <span>{nightCount(countNights(booking))}</span>
        {!isMissing && <Stamp status={booking.status} lands className={styles.stamp} />}
        <strong>{money(booking.totalPrice)}</strong>
      </div>
      {!isMissing && booking.holdExpiresAt && <HoldClock until={booking.holdExpiresAt} />}
      {hasNote && !isMissing ? (
        <NoteLine desk={desk} place={booking.id} />
      ) : (
        <p className={styles.news}>{isMissing ? MISSING_NEWS : desk.newsOf(booking)}</p>
      )}
      {!isMissing && booking.status === "waiting" && booking.checkIn >= desk.today && (
        <Terms isSerious={refundShare(booking, desk.today) === 0}>{waitingTerms(booking, desk.today)}</Terms>
      )}
      <BookingNumber id={booking.id} />
      {!isClosed(booking) ? (
        <StayActions desk={desk} booking={booking} />
      ) : (
        booking.checkIn >= desk.today && (
          <div className={styles.actions}>
            <button type="button" className={paper.button} onClick={() => desk.chooseAgain(booking)}>
              Choose these nights again
            </button>
          </div>
        )
      )}
      <button type="button" className={`${paper.textButton} ${styles.another}`} onClick={desk.newCard}>
        Take a new card
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- A stay on the move

function MovingCard({ desk, booking }: { desk: FrontDesk; booking: Booking }) {
  const { stay, takenNights, busy } = desk;
  const price = desk.store.getRoom()?.pricePerNight ?? 0;
  const newTotal = stay ? countNights(stay) * price : null;
  const isSame = stay?.checkIn === booking.checkIn && stay.checkOut === booking.checkOut;
  const canMove = stay !== null && takenNights.length === 0 && !isSame;
  const terms = stay && canMove ? movedTerms(booking, stay, desk.today) : null;
  const next = stay && canMove ? nextInLine(desk.nextInLine(booking, stay)) : "";
  const isHeld = booking.status === "held";

  return (
    <div className={styles.moving}>
      <div className={styles.field}>
        <span className={styles.label}>Guest</span>
        <GuestName name={booking.guestName} className={styles.nameLine} />
      </div>
      <dl className={styles.comparison}>
        <div className={styles.before}>
          <dt>Until now</dt>
          <dd>
            <s>{stayDates(booking, true)}</s>
            <span>{money(booking.totalPrice)}</span>
          </dd>
        </div>
        <div>
          <dt>From now on</dt>
          <dd>
            {stay ? stayDates(stay, true) : <span className={styles.empty}>choose the new nights</span>}
            {newTotal !== null && <span>{money(newTotal)}</span>}
          </dd>
        </div>
      </dl>
      {stay && desk.cut && <Remark>{cutNote(stay, desk.cut)}</Remark>}
      <NoteLine desk={desk} place="nights" />
      <LengthControl desk={desk} />
      <NoteLine desk={desk} place="card" />
      <p className={takenNights.length > 0 ? styles.takenNote : styles.terms}>
        {takenNights.length > 0
          ? `${listNights(takenNights)} ${takenNights.length === 1 ? "is" : "are"} taken. Please choose nights with a light in the window; your present dates stay yours until then.`
          : isSame
            ? "These are your present dates, framed in brass. Add or drop a night, or choose new windows. Old and new nights may overlap."
            : newTotal === null
              ? "Your old nights are framed in brass. They count as free, so the new stay may overlap them."
              : priceChange(newTotal - booking.totalPrice)}
        {terms && !terms.isWorse && ` ${terms.text}`}
      </p>
      {terms?.isWorse && <Remark isSerious>{terms.text}</Remark>}
      {next && <Remark isSerious>{next}</Remark>}
      {isHeld && <p className={styles.terms}>Only a booking can be moved, so this also confirms your hold.</p>}
      <div className={styles.actions}>
        <button
          type="button"
          className={paper.primaryButton}
          aria-disabled={busy !== null || (stay !== null && !canMove)}
          onClick={() => (canMove || !stay) && desk.finishMoving(booking)}
        >
          {busy === "move" ? "Moving" : isHeld ? "Confirm and move" : "Move the stay"}
        </button>
        <button type="button" className={paper.button} onClick={desk.stopMoving}>
          Leave it as it is
        </button>
      </div>
    </div>
  );
}

function priceChange(difference: number): string {
  if (difference === 0) return "The price stays the same.";
  return difference > 0 ? `That is ${money(difference)} more than before.` : `That is ${money(-difference)} less than before.`;
}

/** The Mitzihorn over its door. */
function Crest() {
  return (
    <svg className={styles.crest} viewBox="0 0 64 34" aria-hidden="true">
      <path d="M2 32C10 30 14 25 18 18L22.5 4L28 13C30.5 14.6 33.5 14.6 36 13L41.5 4L46 18C50 25 54 30 62 32" />
      <path d="M20.2 11.4L22.8 13.6L25.6 10.4M38.4 10.4L41.2 13.6L43.8 11.4" />
      <path d="M24 32H40" />
    </svg>
  );
}
