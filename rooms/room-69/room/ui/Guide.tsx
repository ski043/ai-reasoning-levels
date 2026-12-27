/** A leaflet with everything there is to do. Every line is a button, so the room also works without a mouse. */
import { useEffect, useRef } from "react";
import type { Engine } from "../engine/engine";
import type { Front } from "../front";
import css from "./Guide.module.css";
import { useFront } from "./useFront";

type Line = [id: string, words: string | ((lampOn: boolean) => string)];

const FIRST: Line[] = [
  ["button", "Press the red button"],
  ["globe", "Step into the snow globe"],
  ["balcony", "Go out onto the balcony"],
  ["switch", (lampOn) => (lampOn ? "Turn off the lamps" : "Turn on the lamps")],
  ["register", "Open the guest register"],
];
const THEN: Line[] = [
  ["gramophone", "Put on the waltz"],
  ["armchair", "Sit by the fire"],
  ["bed", "Lie down on the bed"],
  ["letter", "Read the letter"],
  ["notice", "Read the notice by the door"],
  ["photo", "Look at the photograph"],
  ["coupes", "Clink glasses"],
  ["pig", "Rub the lucky pig’s nose"],
  ["clock", "Ask the moon for the time"],
  ["snowman", "Wave to the snowman"],
  ["giant", "Go up into the larger room"],
];
const KEYS: [string, string][] = [
  ["Drag", "look around"],
  ["Click", "walk there, or use what you clicked"],
  ["Wheel", "look closer"],
  ["W A S D", "walk, faster with Shift"],
  ["← →", "turn"],
  ["Enter", "use what is in the middle"],
  ["Esc", "get up, step back"],
  ["H, M", "wave, sound on or off"],
];

export function Guide({ front, engine }: { front: Front; engine: Engine | null }) {
  const { guide, lampOn, phase } = useFront(front);
  const panel = useRef<HTMLElement>(null);
  const open = guide && phase === "room";
  useEffect(() => {
    if (open) panel.current?.focus({ preventScroll: true });
  }, [open]);
  if (!open || !engine) return null;

  const visit = (id: string) => {
    engine.canvas.focus({ preventScroll: true });
    engine.visit(id);
  };
  const lines = (list: Line[]) => list.map(([id, words]) => (
    <li key={id}><button type="button" onClick={() => visit(id)}>{typeof words === "string" ? words : words(lampOn)}</button></li>
  ));
  return (
    <aside ref={panel} className={css.guide} tabIndex={-1} aria-labelledby="guide">
      <header>
        <h2 id="guide">What there is to do</h2>
        <button type="button" className={css.close} aria-label="Close the guide" onClick={() => front.show({ guide: false })}>×</button>
      </header>
      <ul className={css.first}>{lines(FIRST)}</ul>
      <ul className={css.then}>{lines(THEN)}</ul>
      <dl>
        {KEYS.map(([key, does]) => <div key={key}><dt>{key}</dt><dd>{does}</dd></div>)}
      </dl>
    </aside>
  );
}
