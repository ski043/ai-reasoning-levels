/** Left all the stays this browser knows, right the one that is open. To change its dates, the calendar comes back. */
import { useEffect, useState } from "react";
import { desk, type Booking, type RoomFacts } from "../api";
import { stays } from "../stays";
import { useStays } from "../useStays";
import { addDays, daysBetween, longDate, money, nights as countNights, shortDate } from "../words";
import { LONGEST } from "./BookStay";
import { Calendar, type Stretch } from "./Calendar";
import type { Play } from "./Desk";
import css from "./Desk.module.css";
import { Entry, STATUS } from "./Entry";
import type { Nights } from "./useNights";

type Props = {
  facts: RoomFacts | null;
  problem: string;
  calendar: { month: string; onMonth: (month: string) => void; nights: Nights };
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** The new dates while a stay is being changed. */
  moving: Stretch | null;
  onMoving: (dates: Stretch | null) => void;
  onChanged: () => void;
  onAgain: (dates: Stretch) => void;
  play: Play;
};

export function YourStays({ facts, problem, calendar, selected, onSelect, moving, onMoving, onChanged, onAgain, play }: Props) {
  const { stays: list, ready } = useStays();
  const stay = list.find(({ id }) => id === selected) ?? list[0];

  if (moving && stay?.status === "confirmed") {
    return <ChangeDates facts={facts} problem={problem} calendar={calendar} stay={stay} dates={moving} onDates={onMoving} onChanged={onChanged} />;
  }
  return (
    <>
      <section className={css.page} aria-label="Your stays">
        <h2>Your stays</h2>
        {list.length > 0 ? (
          <ul className={css.list}>
            {list.map((one) => (
              <li key={one.id}>
                <button type="button" aria-current={one === stay || undefined} onClick={() => onSelect(one.id)}>
                  <span>{one.guestName}</span>
                  <small>{shortDate(one.checkIn)}, {countNights(daysBetween(one.checkIn, one.checkOut))}</small>
                  <em data-status={one.status}>{STATUS[one.status]}</em>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={css.empty}>{ready ? "Nothing here yet. Stays that you book on this computer are kept on this page." : "Looking them up."}</p>
        )}
        <Find onFound={onSelect} />
      </section>
      <section className={css.page} aria-label="The stay in detail">
        {stay ? (
          <Entry key={stay.id} stay={stay} onChanged={onChanged} onAgain={onAgain} play={play}
            onMove={() => { calendar.onMonth(stay.checkIn.slice(0, 7)); onMoving({ from: null, to: null }); }}>
            {["cancelled", "expired"].includes(stay.status) && <button type="button" className={css.quiet} onClick={() => stays.forget(stay.id)}>Take it off this page</button>}
          </Entry>
        ) : (
          <div className={css.blank}>
            <button type="button" onClick={() => onAgain({ from: null, to: null })}>Book a stay</button>
          </div>
        )}
      </section>
    </>
  );
}

/** For stays that were booked somewhere else. */
function Find({ onFound }: { onFound: (id: string) => void }) {
  const [text, setText] = useState("");
  const [refused, setRefused] = useState("");
  const [busy, setBusy] = useState(false);
  async function look(event: React.FormEvent) {
    event.preventDefault();
    const id = text.trim();
    if (!id) return setRefused("Please type in a reference first.");
    setBusy(true);
    try {
      const stay = await desk.find(id).catch((error) => (id === id.toUpperCase() ? Promise.reject(error) : desk.find(id.toUpperCase())));
      stays.keep(stay);
      onFound(stay.id);
      setText("");
      setRefused("");
    } catch (error) {
      setRefused((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={css.find} onSubmit={look} noValidate>
      <label htmlFor="reference">Booked somewhere else? Type in the reference.</label>
      <div>
        <input id="reference" value={text} placeholder="PW-____-____" autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(event) => { setRefused(""); setText(event.target.value); }} />
        <button type="submit" disabled={busy}>Look it up</button>
      </div>
      {refused && <p className={css.alarm} role="alert">{refused}</p>}
    </form>
  );
}

type ChangeProps = Pick<Props, "facts" | "problem" | "calendar" | "onChanged"> & { stay: Booking; dates: Stretch; onDates: (dates: Stretch | null) => void };

function ChangeDates({ facts, problem, calendar, stay, dates, onDates, onChanged }: ChangeProps) {
  const { from, to } = dates;
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState("");
  const count = from && to ? daysBetween(from, to) : 0;
  const own = (night: string) => night >= stay.checkIn && night < stay.checkOut;
  const taken = from && Array.from({ length: Math.min(count, 60) }, (_, k) => addDays(from, k)).some((night) => calendar.nights.get(night) === false && !own(night));
  const same = from === stay.checkIn && to === stay.checkOut;
  const price = facts && count ? facts.pricePerNight * count : 0, more = price - stay.totalPrice;
  useEffect(() => setRefused(""), [from, to]);

  async function change() {
    if (!from || !to) return;
    setBusy(true);
    try {
      stays.keep(await desk.move(stay.id, { checkIn: from, checkOut: to }));
      onDates(null);
    } catch (error) {
      setRefused((error as Error).message);
      void stays.refresh();
    } finally {
      setBusy(false);
      onChanged();
    }
  }
  return (
    <>
      <section className={css.page} aria-label="Calendar">
        <Calendar {...calendar} chosen={dates} onChoose={onDates} own={stay} changing />
        {problem && <p className={css.alarm} role="alert">{problem}</p>}
      </section>
      <section className={css.page} aria-label="New dates">
        <h2 className={css.signed}>{stay.guestName}</h2>
        <dl className={css.lines}>
          <div><dt>Until now</dt><dd>{shortDate(stay.checkIn)} to {shortDate(stay.checkOut)}</dd></div>
          <div><dt>New arrival</dt><dd data-empty={!from}>{from ? longDate(from) : "Choose a day in the calendar"}</dd></div>
          <div><dt>New departure</dt><dd data-empty={!to}>{to ? longDate(to) : from ? "Now the day you leave" : "Then the day you leave"}</dd></div>
          {price > 0 && <div><dt>{countNights(count)}</dt><dd className={css.sum}>{money(price)}</dd></div>}
          {price > 0 && more !== 0 && <div><dt>{more > 0 ? "More than before" : "Less than before"}</dt><dd className={css.sum}>{money(Math.abs(more))}</dd></div>}
        </dl>
        {count > LONGEST ? <p className={css.alarm} role="alert">A stay can be at most {LONGEST} nights long. Please leave a little earlier.</p>
          : taken && <p className={css.alarm} role="alert">Another guest has the room on at least one of these nights.</p>}
        {refused && <p className={css.alarm} role="alert">{refused}</p>}
        <div className={css.acts}>
          <button type="button" disabled={!count || count > LONGEST || Boolean(taken) || same || busy} onClick={change}>{busy ? "One moment" : "Change to these dates"}</button>
          <button type="button" data-second disabled={busy} onClick={() => onDates(null)}>Keep the old dates</button>
        </div>
      </section>
    </>
  );
}
