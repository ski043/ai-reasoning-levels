"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { keep, kept } from "@/lib/stays";
import type { Engine } from "@/scene/engine";
import type { Cue } from "@/scene/flood";
import type { Night } from "@/scene/prints";
import type { Noise, Sound } from "@/scene/sound";
import type { Panel, Station } from "@/scene/touch";
import { Desk } from "./Desk";
import { Ear, Key, Lamp, Porthole, Question, RedButton } from "./icons";
import { Lift } from "./Lift";

type Props = { room: { name: string; description: string; pricePerNight: number }; depth: number; holdSeconds: number };

/** What the room says while it is being flooded. */
const LINES: Partial<Record<Cue, string>> = {
  burst: "Ah. You pressed it.",
  under: "Breathe normally. At Christmas that works.",
  landed: "So that is what the tree was waiting for.",
  end: "The management apologises for the water. Merry Christmas.",
  hurry: "Somebody pulled the plug.",
};

/** Asks before anything is loaded, so that a browser without WebGL 2 does not wait for a room it cannot show. */
function canDraw() {
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return !!gl;
}

export function Hotel({ room, depth, holdSeconds }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const tag = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const sound = useRef<Sound | null>(null);
  const board = useRef<[Night[], Set<string>] | null>(null);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState<"lift" | "doors" | "room" | "blind" | "stuck">("lift");
  const [trouble, setTrouble] = useState<string | null>(null);
  const [greeting, setGreeting] = useState(true);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [help, setHelp] = useState(false);
  const [lamps, setLamps] = useState(true);
  const [flood, setFlood] = useState(false);
  const [near, setNear] = useState(false);
  const [muted, setMuted] = useState(false);
  const [line, setLine] = useState<{ text: string; id: number } | null>(null);

  const say = useCallback((text: string) => setLine((l) => ({ text, id: (l?.id ?? 0) + 1 })), []);
  const noise = useCallback((n: Noise) => sound.current?.play(n), []);
  useEffect(() => {
    if (!line) return;
    const t = setTimeout(() => setLine(null), 2600 + line.text.length * 55);
    return () => clearTimeout(t);
  }, [line]);

  // ---- build the room
  useEffect(() => {
    let alive = true;
    const undo: (() => void)[] = [];
    const build = async () => {
      if (!canDraw()) return setStage("blind");
      const [{ Engine }, { Sound }, { listen }] = await Promise.all([import("@/scene/engine"), import("@/scene/sound"), import("@/scene/input")]);
      if (!alive || !canvas.current) return;
      const s = (sound.current = new Sound());
      const e = new Engine(canvas.current, s);
      await e.load((n) => alive && setProgress(n));
      if (!alive) return e.stop();
      engine.current = e;
      e.onSay = say;
      e.onSound = (n) => s.play(n);
      e.onLamps = setLamps;
      e.onOpen = setPanel;
      e.onCue = (cue) => {
        s.cue(cue);
        if (cue === "button") setFlood(true);
        if (cue === "end") setFlood(false);
        if (cue === "landed") keep({ star: true });
        const text = LINES[cue];
        if (text) say(text);
      };
      e.onLost = () => alive && setTrouble("The lights went out. That happens once in a while down here.");
      if (kept().star) e.star.land(-100);
      if (board.current) e.showNights(...board.current);
      undo.push(
        listen(e, canvas.current, (label, x, y) => {
          const t = tag.current;
          if (!t) return;
          t.dataset.on = label ? "1" : "";
          if (label) {
            t.textContent = label;
            t.style.transform = `translate(${Math.min(x, innerWidth - 150)}px, ${y}px)`;
          }
        }),
        () => e.stop(),
      );
      e.start();
      Object.assign(window, { hotel: e });
      document.body.dataset.ready = "1";
      setProgress(1);
      setStage("doors");
    };
    build().catch((err) => {
      console.warn("The room did not load:", err);
      if (alive) setStage("stuck");
    });
    // the first click or key wakes the sound
    const wake = () => sound.current?.start();
    const watch = new AbortController();
    for (const type of ["pointerdown", "keydown"] as const) window.addEventListener(type, wake, { signal: watch.signal, capture: true });
    return () => {
      alive = false;
      watch.abort();
      undo.forEach((f) => f());
      engine.current = null;
    };
  }, [say]);

  // ---- the greeting leaves when the guest starts to look around, or after a while
  useEffect(() => {
    if (stage !== "room" || !greeting) return;
    const go = () => setGreeting(false);
    const t = setTimeout(go, 9000);
    const watch = new AbortController();
    for (const type of ["pointerdown", "keydown", "wheel"] as const) window.addEventListener(type, go, { signal: watch.signal });
    return () => {
      clearTimeout(t);
      watch.abort();
    };
  }, [stage, greeting]);

  // ---- in front of the red button, the one in the dock presses it
  useEffect(() => {
    if (stage !== "room") return;
    const t = setInterval(() => {
      const e = engine.current;
      if (e) setNear(e.guest.isAt(e.stations.button));
    }, 300);
    return () => clearInterval(t);
  }, [stage]);

  useEffect(() => {
    if (engine.current) engine.current.aside = panel ? Math.min(440, innerWidth) : 0;
  }, [panel]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(e.target.tagName))) return;
      if (e.code === "KeyM") mute();
      if (e.code === "KeyL") engine.current?.toggle();
      if (e.code === "Escape") setHelp(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const mute = () => {
    sound.current?.start();
    sound.current?.mute(!muted);
    setMuted(!muted);
  };
  const go = (s: Station) => {
    setGreeting(false);
    engine.current?.walk(s);
  };
  const nights = useCallback((list: Night[], chosen: Set<string>) => {
    board.current = [list, chosen];
    engine.current?.showNights(list, chosen);
  }, []);
  const booked = useCallback(() => {
    noise("coin");
    say("See you down here.");
  }, [noise, say]);

  const inside = stage === "doors" || stage === "room";
  const still = stage === "blind" || stage === "stuck";
  return (
    <div className={`hotel${panel ? " busy" : ""}${still ? " still" : ""}`}>
      <canvas ref={canvas} tabIndex={0} aria-label={`${room.name}. ${room.description} Drag to look around, use W, A, S and D or the arrow keys to walk, click on things to touch them.`} />
      <div className="tag" ref={tag} aria-hidden="true" />

      {stage !== "lift" && (
        <>
          <p className="line" aria-live="polite">
            {line && <span key={line.id}>{line.text}</span>}
          </p>
          <div className="corner">
            {inside && (
              <>
                <button type="button" onClick={mute} aria-pressed={muted} aria-label={muted ? "Turn the sound on" : "Turn the sound off"} title={muted ? "Sound on (M)" : "Sound off (M)"}>
                  <Ear muted={muted} />
                </button>
                <button type="button" onClick={() => setHelp(!help)} aria-expanded={help} aria-label="How to get around" title="How to get around">
                  <Question />
                </button>
              </>
            )}
          </div>
          <nav className="dock" aria-label="In the room">
            {inside && (
              <>
                <button type="button" onClick={() => go("window")}>
                  <Porthole />
                  Window
                </button>
                <button type="button" aria-pressed={lamps} onClick={() => engine.current?.toggle()}>
                  <Lamp on={lamps} />
                  Light switch
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const e = engine.current;
                    if (!e) return;
                    setGreeting(false);
                    if (flood || e.guest.isAt(e.stations.button)) e.press();
                    else {
                      go("button");
                      say("There it is. You read the sign, of course.");
                    }
                  }}
                >
                  <RedButton />
                  {flood ? "Pull the plug" : near ? "Press it" : "Red button"}
                </button>
              </>
            )}
            <button
              type="button"
              className="book"
              aria-expanded={panel !== null}
              onClick={() => {
                if (panel) return setPanel(null);
                noise("paper");
                if (!flood) go("board");
                setPanel("nights");
              }}
            >
              <Key />
              Book a stay
            </button>
          </nav>
        </>
      )}

      {help && (
        <div className="help" role="dialog" aria-label="How to get around">
          <h2>Getting around</h2>
          <dl>
            <div>
              <dt>Look</dt>
              <dd>drag with the mouse, scroll to look closer</dd>
            </div>
            <div>
              <dt>Walk</dt>
              <dd>click on the floor, or W A S D and the arrow keys</dd>
            </div>
            <div>
              <dt>Touch</dt>
              <dd>click on anything. Most of it answers.</dd>
            </div>
            <div>
              <dt>Keys</dt>
              <dd>L for the lamps, M for the sound</dd>
            </div>
          </dl>
          <button type="button" onClick={() => setHelp(false)}>
            Good to know
          </button>
        </div>
      )}

      {stage !== "lift" && <Desk panel={panel} room={room.name} price={room.pricePerNight} holdSeconds={holdSeconds} onPanel={setPanel} onNights={nights} onSound={noise} onBooked={booked} />}

      {still && (
        <section className="sorry">
          <h1>{room.name}</h1>
          <p>{room.description}</p>
          <p>{stage === "blind" ? "This browser cannot draw the room itself, because WebGL 2 is switched off or missing." : "The lift got stuck on the way down, so for now this is only a picture."} The front desk works all the same.</p>
          {stage === "stuck" && (
            <button type="button" onClick={() => location.reload()}>
              Try the lift again
            </button>
          )}
        </section>
      )}
      {trouble && (
        <section className="sorry dark" role="alertdialog" aria-label="The lights went out">
          <p>{trouble}</p>
          <button type="button" onClick={() => location.reload()}>
            Turn them back on
          </button>
        </section>
      )}

      {inside && (
        <section className={`greeting${stage === "room" && greeting && !trouble ? "" : " gone"}`}>
          <p>Room 2512</p>
          <h1>{room.name}</h1>
          <p className="promise">The only room in the hotel with a guaranteed white Christmas.</p>
          <p className="how">
            <span>Drag to look</span> <span>Click to walk and touch</span>
          </p>
        </section>
      )}
      {(stage === "lift" || stage === "doors") && <Lift progress={progress} open={stage === "doors"} bed={depth} onGone={() => setStage("room")} />}
    </div>
  );
}
