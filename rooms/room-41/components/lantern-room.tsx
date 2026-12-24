"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomInfo } from "@/lib/booking/types";
import { DEPTH_METRES } from "@/lib/booking/room";
import type { Engine, ThingId } from "@/lib/room/engine";
import { money } from "./format";
import { Guard } from "./guard";
import { Letter } from "./letter";
import { LogBook } from "./log-book";
import { useStays } from "./use-stays";

declare global {
  interface Window {
    lantern?: Engine;
  }
}

type Hint = "look" | "walk" | null;
/** Something to read over the room. News about a stay is not wiped away by pointing at things. */
type Note = { text: string; news?: boolean } | null;

const canDraw = () => {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
};

export function LanternRoom({ room }: { room: RoomInfo }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Engine | null>(null);
  const gauge = useRef<HTMLSpanElement>(null);
  const [life, setLife] = useState(0);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState<"browser" | "download" | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [at, setAt] = useState<ThingId | null>(null);
  const [lamp, setLamp] = useState(true);
  const [music, setMusic] = useState(false);
  const [phase, setPhase] = useState<"deep" | "rising" | "surface" | "sinking">("deep");
  const [travelling, setTravelling] = useState(false);
  const [muted, setMuted] = useState(false);
  const [hint, setHint] = useState<Hint>("look");
  const [open, setOpen] = useState<"log" | "letter" | null>(null);
  const [page, setPage] = useState<"book" | "stays">("book");
  const [menu, setMenu] = useState(false);

  const say = useCallback((text: string) => setNote({ text, news: true }), []);
  const desk = useStays(open === "log", say);

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 5200);
    return () => clearTimeout(t);
  }, [note]);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let gone = false;
    let made: Engine | null = null;
    let pointed: string | null = null;
    const lost = (e: Event) => {
      e.preventDefault();
      setReady(false);
      setProgress(0);
      // The next room starts as every room does.
      setHover(null);
      setNote(null);
      setAt(null);
      setLamp(true);
      setMusic(false);
    };
    // The graphics driver came back: build the room again from scratch.
    const restored = () => setLife((n) => n + 1);
    el.addEventListener("webglcontextlost", lost);
    el.addEventListener("webglcontextrestored", restored);
    void (async () => {
      try {
        const { Engine } = await import("@/lib/room/engine");
        if (gone) return;
        made = new Engine(el, {
          progress: setProgress,
          ready: () => setReady(true),
          hover: (label) => {
            setHover(label);
            if (label && label !== pointed) setNote((n) => (n?.news ? n : null));
            pointed = label ?? pointed;
          },
          at: setAt,
          open: (what) => {
            setHover(null);
            setOpen(what);
          },
          lamp: setLamp,
          music: setMusic,
          voyage: (next, busy) => {
            setPhase(next);
            setTravelling(busy);
          },
          depth: (metres) => {
            if (gauge.current) gauge.current.textContent = `${metres.toLocaleString("en-US")} m`;
          },
          note: (text) => setNote({ text }),
          used: (what) => setHint((h) => (what === "look" && h === "look" ? "walk" : what === "walk" ? null : h)),
        });
        engine.current = made;
        window.lantern = made;
        await made.start();
      } catch (error) {
        if (gone) return;
        console.error(error);
        setBroken((error instanceof Error && error.name === "Unsupported") || !canDraw() ? "browser" : "download");
      }
    })();
    return () => {
      gone = true;
      el.removeEventListener("webglcontextlost", lost);
      el.removeEventListener("webglcontextrestored", restored);
      made?.dispose();
      engine.current = null;
      delete window.lantern;
    };
  }, [life]);

  useEffect(() => {
    if (desk.register) engine.current?.setRegister(desk.register.slice(0, 14));
  }, [desk.register, ready]);

  useEffect(() => engine.current?.setPanel(open !== null), [open, ready]);
  useEffect(() => engine.current?.audio.setMuted(muted), [muted, ready]);

  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest(".around")) setMenu(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault(); // Closes the list only; the guest stays in bed.
      setMenu(false);
    };
    addEventListener("pointerdown", away);
    addEventListener("keydown", escape, true);
    return () => {
      removeEventListener("pointerdown", away);
      removeEventListener("keydown", escape, true);
    };
  }, [menu]);

  const use = (id: ThingId) => {
    setMenu(false);
    engine.current?.use(id);
    canvas.current?.focus({ preventScroll: true });
  };
  const openBook = () => {
    setMenu(false);
    if (engine.current && ready) engine.current.use("log");
    else setOpen("log");
  };
  const close = useCallback(() => {
    setOpen(null);
    canvas.current?.focus({ preventScroll: true });
  }, []);

  const things: [ThingId, string][] = [
    ["lamp", lamp ? "Switch the lamp off" : "Switch the lamp on"],
    ["button", phase === "surface" ? "Press the red button to go back down" : "Press the red button"],
    ["log", "Open the log book"],
    ["letter", "Read the keeper's letter"],
    ["telescope", "Look through the telescope"],
    ["gramophone", music ? "Stop the gramophone" : "Play the gramophone"],
    ["bell", "Ring for Agnes"],
    ["bed", "Lie down under the stars"],
    ["armchair", "Sit in the armchair"],
    ["hatch", "Try the door"],
  ];

  const caption = note?.text ?? hover ?? (at === null && ready && !travelling ? (hint === "look" ? "Drag to look around" : hint === "walk" ? "Click the floor to walk, or use W A S D" : null) : null);
  const metres = Math.round((DEPTH_METRES * progress) / 10) * 10;

  return (
    <main data-ready={ready || undefined}>
      <canvas ref={canvas} tabIndex={0} aria-label="The room in 3D. Everything in it can also be used from the list called Around the room." />

      {!broken && (
        <div className="descent" aria-hidden={ready} style={{ "--down": progress } as React.CSSProperties}>
          <h1>{room.name}</h1>
          <p className="depth">{metres.toLocaleString("en-US")} m</p>
          <p role="status">{ready ? "" : "Going down"}</p>
        </div>
      )}
      {broken && (
        <div className="broken">
          <h1>{room.name}</h1>
          {broken === "browser"
            ? <p>This browser could not draw the room. It needs WebGL 2, which may be switched off, or the browser may be too old. You can still book a stay.</p>
            : <p>Parts of the room did not arrive. Check the connection and try again. You can still book a stay.</p>}
          {broken === "download" && <button type="button" className="reserve" onClick={() => location.reload()}>Try again</button>}
        </div>
      )}

      <header className="hud">
        <p className="plate"><strong>{room.name}</strong><span ref={gauge}>{DEPTH_METRES.toLocaleString("en-US")} m</span></p>
        <div className="tools">
          <button type="button" className="quiet" aria-pressed={muted} aria-label="Mute the sound" title={muted ? "Turn the sound on" : "Mute the sound"} onClick={() => setMuted(!muted)}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor" stroke="none" />
              {muted ? <path d="M16 9.5l5 5m0-5-5 5" /> : <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" />}
            </svg>
          </button>
          <button type="button" className="reserve" onClick={openBook}>Book, {money(room.pricePerNight)} a night</button>
        </div>
      </header>

      <div className="around">
        {menu && (
          <ul id="things">
            {things.map(([id, label]) => <li key={id}><button type="button" onClick={() => use(id)}>{label}</button></li>)}
          </ul>
        )}
        <button type="button" className="quiet" aria-expanded={menu} aria-controls="things" onClick={() => setMenu(!menu)}>Around the room</button>
      </div>

      <div className="caption">
        <p role="status" data-shown={!!caption || undefined}>{caption}</p>
        {at !== null && !open && (
          <button type="button" className="quiet" onClick={() => {
            engine.current?.leave();
            canvas.current?.focus({ preventScroll: true });
          }}>{at === "bed" || at === "armchair" ? "Get up" : "Step back"}</button>
        )}
      </div>

      {open === "log" && desk.today && (
        <Guard onBreak={() => {
          close();
          say("The log book fell shut. Please open it again.");
        }}>
          <LogBook room={room} desk={desk} page={page} onPage={setPage} onClose={close} onStamp={(cue) => engine.current?.play(cue)} onTell={say} />
        </Guard>
      )}
      {open === "letter" && <Letter onClose={close} />}
    </main>
  );
}
