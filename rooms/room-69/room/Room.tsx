"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Engine, SPOTS } from "./engine/engine";
import { Refused } from "./engine/gl";
import { listen } from "./engine/input";
import { Front } from "./front";
import { Patience } from "./patience";
import css from "./Room.module.css";
import { Desk } from "./ui/desk/Desk";
import { Guide } from "./ui/Guide";
import { Overlay } from "./ui/Overlay";
import { signature } from "./ui/signature";
import { Title } from "./ui/Title";
import { useFront } from "./ui/useFront";
import { useNews } from "./ui/useNews";
import { useStays } from "./ui/useStays";
import type { Noise } from "./sound/noises";

const STEADY = 6; // seconds after which it is forgotten that the graphics card gave up
const WAITING = "The graphics card of this computer stopped for a moment, and the browser waits up to two minutes before it shows 3D again. The room comes back by itself. Reloading the page is quicker.";

export default function Room() {
  const [front] = useState(() => new Front());
  const [engine, setEngine] = useState<Engine | null>(null);
  const [life, setLife] = useState(0);
  const { phase, hover, keyboard } = useFront(front);
  const canvas = useRef<HTMLCanvasElement>(null);
  const place = useRef<Engine["place"]>(undefined);
  const [patience] = useState(() => new Patience());

  useEffect(() => {
    const screen = canvas.current!, nothing = { guide: false, hover: null, note: null, surprise: false };
    let running: Engine, timer = 0;
    const fail = (problem: unknown) => front.show({ ...nothing, phase: "failed", problem: problem instanceof Error ? problem.message : String(problem) });
    const again = (problem: unknown) => {
      const pause = patience.next();
      if (pause === undefined) return fail(problem);
      front.show({ ...nothing, phase: "loading", progress: 0, problem: patience.long ? WAITING : "" });
      timer = window.setTimeout(() => setLife((lived) => lived + 1), pause * 1000);
    };
    try {
      running = new Engine(screen, front);
    } catch (problem) {
      if (patience.tried || (problem instanceof Refused && problem.forNow)) again(problem);
      else fail(problem);
      return () => clearTimeout(timer);
    }
    front.show({ problem: "" });
    const deaf = listen(running);
    const lost = (event: Event) => {
      event.preventDefault();
      place.current = running.place ?? place.current;
      running.stop();
      clearTimeout(timer);
      patience.lose();
      again("The graphics card of this computer keeps giving up.");
    };
    screen.addEventListener("webglcontextlost", lost);
    setEngine(running);
    running.prepare(place.current).then(
      () => {
        if (!running.gone) timer = window.setTimeout(() => patience.forget(), STEADY * 1000);
      },
      (problem) => {
        if (!running.gone && !running.gl.isContextLost()) fail(problem);
      },
    );
    if (process.env.NODE_ENV !== "production") Object.assign(window, { engine: running, spots: SPOTS });
    return () => {
      clearTimeout(timer);
      screen.removeEventListener("webglcontextlost", lost);
      deaf();
      running.stop();
      setEngine(null);
    };
  }, [front, life, patience]);

  const play = useCallback((name: Noise) => {
    engine?.sound.wake();
    engine?.sound.play(name);
  }, [engine]);
  const retry = () => {
    patience.forget();
    front.show({ phase: "loading", progress: 0, problem: "" });
    setLife((lived) => lived + 1);
  };
  useNews(front, play);
  const { stays } = useStays();
  useEffect(() => engine?.sign(signature(stays)), [engine, stays]);

  const signed = () => {
    // whoever leans over the register can already see it
    if (engine && front.state.phase === "room" && front.state.posture === "standing") front.say("Your name now stands in the guest register on the desk.", { label: "Have a look", act: () => engine.readRegister() });
  };

  return (
    <main className={css.room}>
      <canvas
        key={life}
        ref={canvas}
        tabIndex={phase === "room" ? 0 : -1}
        aria-label="The room. Drag to look around, click to walk and to use things. The guide lists everything as buttons."
        className={css.picture}
        data-shown={phase !== "loading" && phase !== "failed"}
        data-over={hover !== null && !keyboard}
      />
      <Title front={front} onEnter={() => { engine?.enter(); canvas.current?.focus({ preventScroll: true }); }} onRetry={retry} />
      <Overlay front={front} engine={engine} />
      <Guide front={front} engine={engine} />
      <Desk front={front} play={play} onSigned={signed} />
    </main>
  );
}
