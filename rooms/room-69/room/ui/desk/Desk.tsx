/** The guest register: an open book in which one books a stay, and looks after the stays one has. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Front } from "../../front";
import type { Noise } from "../../sound/noises";
import { desk as hotel, type RoomFacts } from "../api";
import { stays } from "../stays";
import { useFront } from "../useFront";
import { useStays } from "../useStays";
import { today } from "../words";
import { BookStay, type Draft } from "./BookStay";
import type { Stretch } from "./Calendar";
import css from "./Desk.module.css";
import { useNights } from "./useNights";
import { YourStays } from "./YourStays";

export type Play = (name: Noise) => void;

/** `onSigned`: the register is closed again, and there is a new name in it. */
export function Desk({ front, play, onSigned }: { front: Front; play: Play; onSigned: () => void }) {
  const { desk } = useFront(front);
  const known = useStays().stays;
  const open = desk !== null;
  const book = useRef<HTMLDialogElement>(null);
  const [facts, setFacts] = useState<RoomFacts | null>(null);
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [draft, setDraft] = useState<Draft>({ from: null, to: null, name: "" });
  const [made, setMade] = useState<string | null>(null);
  const told = useRef<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [moving, setMoving] = useState<Stretch | null>(null);
  const { nights, problem, refresh } = useNights(month, open);

  useEffect(() => {
    if (open) book.current?.showModal();
    else book.current?.close();
  }, [open]);

  useEffect(() => {
    if (open && !facts) hotel.room().then(setFacts, () => {}); // the calendar already says when the hotel does not answer
  }, [open, facts, nights]);

  useEffect(() => {
    if (!open) return;
    void stays.refresh();
    const timer = setInterval(() => void stays.refresh(), 5000);
    return () => clearInterval(timer);
  }, [open]);

  const turnTo = (page: "book" | "stays") => {
    if (page === desk) return;
    play("paper");
    setMoving(null);
    front.openDesk(page);
  };
  const again = useCallback((dates: Stretch) => {
    setMade(null);
    setMoving(null);
    setDraft((old) => ({ ...old, ...dates }));
    if (dates.from && dates.from >= today()) setMonth(dates.from.slice(0, 7));
    front.openDesk("book");
  }, [front]);

  const closed = () => {
    front.openDesk(null);
    if (!made || made === told.current) return;
    told.current = made;
    onSigned();
  };

  const calendar = { month, onMonth: setMonth, nights };
  return (
    <dialog ref={book} className={css.book} aria-label="Guest register" onClose={closed} onPointerDown={(event) => event.target === event.currentTarget && book.current?.close()}>
      <div className={css.cover}>
        <nav className={css.tabs} aria-label="Pages">
          <button type="button" aria-current={desk === "book" ? "page" : undefined} onClick={() => turnTo("book")}>Book a stay</button>
          <button type="button" aria-current={desk === "stays" ? "page" : undefined} onClick={() => turnTo("stays")}>Your stays{known.length > 0 && <span>{known.length}</span>}</button>
        </nav>
        <button type="button" className={css.close} aria-label="Close the register" onClick={() => book.current?.close()}>
          <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M4.5 4.5l11 11m0-11l-11 11" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
        </button>
        <div className={css.pages}>
          {desk === "stays" ? (
            <YourStays facts={facts} problem={problem} calendar={calendar} selected={selected} onSelect={setSelected} moving={moving} onMoving={setMoving} onChanged={refresh} onAgain={again} play={play} />
          ) : (
            <BookStay facts={facts} problem={problem} calendar={calendar} draft={draft} onDraft={setDraft} made={made} onMade={setMade} onChanged={refresh} onAgain={again}
              onMove={(stay) => { setSelected(stay.id); setMoving({ from: null, to: null }); setMonth(stay.checkIn.slice(0, 7)); front.openDesk("stays"); }} play={play} />
          )}
        </div>
      </div>
    </dialog>
  );
}
