/** Everything that lies on top of the picture while one is in the room: labels, notes and a few buttons. */
import { useEffect, useRef, useState } from "react";
import type { Engine } from "../engine/engine";
import type { Front, Note } from "../front";
import { Countdown } from "./Countdown";
import css from "./Overlay.module.css";
import { useFront } from "./useFront";
import { useStays } from "./useStays";

const STANDING_UP = { lying: "Get up", sitting: "Stand up", leaning: "Step back" };

export function Overlay({ front, engine }: { front: Front; engine: Engine | null }) {
  const { phase, note, posture, entered, knowsHow, surprise, keyboard, guide } = useFront(front);
  const helps = !knowsHow && !guide && !surprise && posture === "standing";
  if (phase === "loading" && entered) return <Darkness front={front} />;
  if (phase !== "room" || !engine) return null;
  return (
    <>
      {keyboard && <span className={css.middle} aria-hidden="true" />}
      <Label front={front} />
      <div className={css.bottom}>
        {note ? <Words key={note.key} note={note} onGone={() => front.state.note === note && front.show({ note: null })} /> : helps && <Help />}
        {posture !== "standing" && <button type="button" className={css.plate} onClick={() => engine.visitor.stand()}>{STANDING_UP[posture]}</button>}
      </div>
      <Buttons front={front} engine={engine} />
    </>
  );
}

/** The graphics card gave up. The front desk works all the same. */
function Darkness({ front }: { front: Front }) {
  const { problem, progress } = useFront(front);
  return (
    <div className={css.darkness} role="status">
      <p>{problem ? "The lights went out." : "The lights flickered. One moment, please."}{progress > 0 && ` ${Math.round(progress * 100)} %`}</p>
      {problem && <small>{problem}</small>}
      {problem && <button type="button" className={css.plate} data-main onClick={() => front.openDesk("book")}>Book a stay</button>}
    </div>
  );
}

function Buttons({ front, engine }: { front: Front; engine: Engine }) {
  const { guide, muted } = useFront(front);
  const held = useStays().stays.find((stay) => stay.status === "held");
  return (
    <nav className={css.buttons} aria-label="Room">
      <button type="button" className={css.plate} aria-expanded={guide} onClick={() => front.show({ guide: !guide })}>Guide</button>
      <button type="button" className={css.plate} aria-pressed={!muted} onClick={() => engine.silence()}>{muted ? "Sound is off" : "Sound is on"}</button>
      <button type="button" className={css.plate} data-main onClick={() => front.openDesk(held ? "stays" : "book")}>
        {held?.holdExpiresAt ? <>Held for you: <Countdown until={held.holdExpiresAt} /></> : "Book a stay"}
      </button>
    </nav>
  );
}

/** The name of a thing and what a click does with it, next to the pointer. */
function Label({ front }: { front: Front }) {
  const { hover, keyboard } = useFront(front);
  const label = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const place = () => {
      const box = label.current;
      if (!box) return;
      const { x, y } = keyboard ? { x: innerWidth / 2, y: innerHeight / 2 } : pointer.current;
      const { offsetWidth: width, offsetHeight: height } = box;
      // to the right of the pointer and below it, unless the window ends there
      const left = x + 20 + width > innerWidth - 8 ? x - width - 14 : x + 20, top = y + 18 + height > innerHeight - 8 ? y - height - 12 : y + 18;
      box.style.transform = `translate(${Math.round(Math.max(8, left))}px, ${Math.round(Math.max(8, top))}px)`;
    };
    const follow = (event: PointerEvent) => {
      pointer.current = { x: event.clientX, y: event.clientY };
      place();
    };
    place();
    window.addEventListener("pointermove", follow);
    return () => window.removeEventListener("pointermove", follow);
  }, [hover, keyboard]);
  return (
    <div ref={label} className={css.label} data-shown={hover !== null} aria-live={keyboard ? "polite" : "off"}>
      {hover && <><b>{hover.name}</b><i>{hover.does}</i></>}
    </div>
  );
}

function Words({ note, onGone }: { note: Note; onGone: () => void }) {
  const seconds = Math.max(4.5, 2 + note.text.split(" ").length * 0.36) + (note.offer ? 3 : 0);
  const [going, setGoing] = useState(false);
  useEffect(() => {
    const leave = setTimeout(() => setGoing(true), seconds * 1000), end = setTimeout(onGone, seconds * 1000 + 400);
    return () => {
      clearTimeout(leave);
      clearTimeout(end);
    };
    // the note never changes: a new one has a new key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className={css.note} data-going={going} role="status">
      <p>{note.text}</p>
      {note.offer && <button type="button" onClick={note.offer.act}>{note.offer.label}</button>}
    </div>
  );
}

function Help() {
  return (
    <p className={css.help}>
      <span><b>Drag</b> to look around</span>
      <span><b>Click the floor</b> to walk there</span>
      <span><b>Click things</b> to see what they do</span>
    </p>
  );
}
