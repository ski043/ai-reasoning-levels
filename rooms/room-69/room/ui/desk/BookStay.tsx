/** Left the calendar, right the lines to fill in. Once they are signed, the entry takes their place. */
import { useRef, useState } from "react";
import { desk, type Booking, type RoomFacts } from "../api";
import { stays } from "../stays";
import { useStays } from "../useStays";
import { addDays, daysBetween, listDates, longDate, money, nights as countNights } from "../words";
import { Calendar, type Stretch } from "./Calendar";
import type { Play } from "./Desk";
import css from "./Desk.module.css";
import { Entry } from "./Entry";
import type { Nights } from "./useNights";

export type Draft = Stretch & { name: string };
export const LONGEST = 30; // nights

type Props = {
  facts: RoomFacts | null;
  problem: string;
  calendar: { month: string; onMonth: (month: string) => void; nights: Nights };
  draft: Draft;
  onDraft: (draft: Draft) => void;
  made: string | null;
  onMade: (id: string | null) => void;
  onChanged: () => void;
  onAgain: (dates: Stretch) => void;
  onMove: (stay: Booking) => void;
  play: Play;
};
type How = "book" | "hold" | "wait";

export function BookStay({ facts, problem, calendar, draft, onDraft, made, onMade, onChanged, onAgain, onMove, play }: Props) {
  const { from, to, name } = draft;
  const [busy, setBusy] = useState<How | null>(null);
  const [refused, setRefused] = useState("");
  const pen = useRef<HTMLInputElement>(null);
  const entry = useStays().stays.find((stay) => stay.id === made);

  const count = from && to ? daysBetween(from, to) : 0;
  const taken = from && to ? Array.from({ length: Math.min(count, 60) }, (_, k) => addDays(from, k)).filter((night) => calendar.nights.get(night) === false) : [];
  const tooLong = count > LONGEST;

  async function sign(how: How) {
    if (!from || !to || busy) return;
    if (!name.trim()) {
      setRefused("Please write your name on the line first.");
      return pen.current?.focus();
    }
    setBusy(how);
    setRefused("");
    try {
      const stay = await desk.book({ guestName: name.trim(), checkIn: from, checkOut: to, ...(how === "hold" ? { hold: true } : how === "wait" ? { waitlist: true } : {}) });
      play("pen");
      stays.keep(stay);
      onMade(stay.id);
      onDraft({ from: null, to: null, name });
    } catch (error) {
      setRefused((error as Error).message);
    } finally {
      setBusy(null);
      onChanged();
    }
  }

  return (
    <>
      <section className={css.page} aria-label="Calendar">
        <Calendar {...calendar} chosen={entry ? { from: entry.checkIn, to: entry.checkOut } : draft} onChoose={(chosen) => { setRefused(""); onMade(null); onDraft({ ...draft, ...chosen }); }} own={entry && ["held", "confirmed"].includes(entry.status) ? entry : undefined} />
        {problem && <p className={css.alarm} role="alert">{problem}</p>}
      </section>
      <section className={css.page} aria-label="Your booking">
        {entry ? (
          <Entry key={entry.id} fresh stay={entry} onChanged={onChanged} onMove={() => onMove(entry)} onAgain={onAgain} play={play}>
            <button type="button" className={css.quiet} onClick={() => onMade(null)}>Write another entry</button>
          </Entry>
        ) : (
          <form className={css.form} noValidate onSubmit={(event) => { event.preventDefault(); void sign(((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value as How ?? "book"); }}>
            <h2>{facts?.name ?? "The Paperweight Suite"}</h2>
            {facts && <p className={css.about}>{facts.description}</p>}
            <dl className={css.lines}>
              <div><dt>Arrival</dt><dd data-empty={!from}>{from ? longDate(from) : "Choose a day in the calendar"}</dd></div>
              <div><dt>Departure</dt><dd data-empty={!to}>{to ? longDate(to) : from ? "Now the day you leave" : "Then the day you leave"}</dd></div>
              {facts && (
                <div>
                  <dt>{count ? `${countNights(count)} at ${money(facts.pricePerNight)}` : "Each night"}</dt>
                  <dd className={css.sum}>{money(facts.pricePerNight * (count || 1))}</dd>
                </div>
              )}
            </dl>
            <label className={css.name}>
              <span>Your name</span>
              <input ref={pen} name="guestName" value={name} maxLength={200} autoComplete="name" spellCheck={false} onChange={(event) => { setRefused(""); onDraft({ ...draft, name: event.target.value }); }} />
            </label>
            {tooLong ? (
              <p className={css.alarm} role="alert">A stay can be at most {LONGEST} nights long. Please leave a little earlier.</p>
            ) : taken.length > 0 && (
              <p className={css.aside}>
                {taken.length > 6 ? `${taken.length} of these nights are` : `The ${taken.length === 1 ? "night" : "nights"} of ${listDates(taken)} ${taken.length === 1 ? "is" : "are"}`} taken. You can join the waiting list: as soon as all your nights are free, the stay is confirmed for you.
              </p>
            )}
            {refused && <p className={css.alarm} role="alert">{refused}</p>}
            <div className={css.acts}>
              {taken.length > 0 ? (
                <button type="submit" value="wait" disabled={tooLong || busy !== null}>{busy ? "One moment" : "Join the waiting list"}</button>
              ) : (
                <>
                  <button type="submit" value="book" disabled={!count || tooLong || busy !== null}>{busy === "book" ? "One moment" : "Book this stay"}</button>
                  <button type="submit" value="hold" data-second disabled={!count || tooLong || busy !== null}>{busy === "hold" ? "One moment" : "Hold it while I think"}</button>
                </>
              )}
            </div>
            <p className={css.small}>Cancel at least 7 days before you arrive and you get everything back. From 6 to 2 days before, it is half. After that, there is no refund.</p>
          </form>
        )}
      </section>
    </>
  );
}
