"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Viewpoint, World, WorldState } from "@/scene/world";
import Register from "./Register";

const ICONS = {
  window: "M12 3a9 9 0 100 18 9 9 0 000-18zm0 3a6 6 0 110 12 6 6 0 010-12zm-3 5c2-2 4 2 6 0",
  lamps: "M8 10a4 4 0 118 0c0 2-2 2.5-2 5h-4c0-2.500-2-3-2-5zm2 8h4m-3.500 2.500h3",
  bell: "M4 17h16M6 17a6 6 0 0112 0M12 8V6m-2 0h4M3 20h18",
  register: "M12 6c-2-1.500-5-2-8-1v13c3-1 6-.500 8 1 2-1.500 5-2 8-1V5c-3-1-6-.500-8 1zm0 0v13",
  bed: "M3 18V7m0 7h18v4M7 11.500a1.500 1.500 0 100-.010M11 14v-4h7a3 3 0 013 3v1",
  music: "M9 18V6l10-2v11M9 18a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0zm10-3a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0z",
  sound: "M4 9h4l5-4v14l-5-4H4zM16 9c1.500 1.500 1.500 4.500 0 6m2.500-8.500c3 3 3 8 0 11",
  mute: "M4 9h4l5-4v14l-5-4H4zm12 0l5 6m0-6l-5 6",
  help: "M9 9a3 3 0 116 0c0 2-3 2-3 4.500M12 17.500v.010",
};

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

function useDialog(open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) ref.current?.querySelector("button")?.focus();
  }, [open]);
  return ref;
}

export default function Experience() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const world = useRef<World | null>(null);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  const [state, setState] = useState<WorldState>({ phase: "loading", lampsOn: true, porterHere: false, lying: false, musicOn: false, muted: false });
  const [hover, setHover] = useState<{ label: string; x: number; y: number } | null>(null);
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const [register, setRegister] = useState(false);
  const [card, setCard] = useState<"" | "welcome" | "help">("");
  const toastTimer = useRef(0);
  const cardRef = useDialog(card !== "");

  const say = useCallback((text: string, seconds = 4) => {
    window.clearTimeout(toastTimer.current);
    setToast({ text, id: Date.now() });
    toastTimer.current = window.setTimeout(() => setToast(null), seconds * 1000);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let made: World | null = null;
    import("@/scene/world")
      .then(({ createWorld }) => {
        if (cancelled || !canvas.current) return;
        made = createWorld(canvas.current, {
          progress: setProgress,
          state: setState,
          hover: (label, x, y) => setHover(label ? { label, x, y } : null),
          say,
          open: (panel) => {
            setHover(null);
            made?.releaseKeys();
            if (panel === "register") {
              setCard("");
              setRegister(true);
            } else setCard("welcome");
          },
        });
        world.current = made;
        (window as unknown as { __room: World }).__room = made;
        return made.ready;
      })
      .catch((error) => {
        console.error(error);
        setFailed(true);
      });
    return () => {
      cancelled = true;
      made?.dispose();
      world.current = null;
    };
  }, [say]);

  const changed = useCallback((good: boolean) => world.current?.celebrate(good), []);
  const closeRegister = useCallback(() => {
    setRegister(false);
    canvas.current?.focus();
  }, []);
  const closeCard = () => {
    setCard("");
    canvas.current?.focus();
  };
  const go = (view: Viewpoint) => {
    setRegister(false);
    setCard("");
    world.current?.goTo(view);
  };
  const inside = state.phase === "inside";

  return (
    <main className={`experience ${state.lampsOn ? "" : "dark"}`}>
      <canvas ref={canvas} tabIndex={0} aria-label="The Night Porter Suite, a 3D hotel room. Drag to look around, use W A S D to walk." />

      {state.phase === "loading" && (
        <div className="veil loading" role="status">
          {failed ? (
            <>
              <p className="title">The room couldn’t be shown</p>
              <p>This needs a desktop browser with WebGL. You can still use the register.</p>
              <button type="button" className="brass-button" onClick={() => setRegister(true)}>
                Open the register
              </button>
            </>
          ) : (
            <>
              <p className="depth">{Math.round(progress * 3812).toLocaleString("en-US")} m</p>
              <div className="bar">
                <i style={{ transform: `scaleX(${progress})` }} />
              </div>
              <p>Descending to your room…</p>
            </>
          )}
        </div>
      )}

      {state.phase === "outside" && (
        <div className="arrival">
          <p className="eyebrow">A hotel at the bottom of the ocean · 3,812 m</p>
          <h1>The Night Porter Suite</h1>
          <p>Room XI. One window, one bed, and a bell you will not be able to leave alone.</p>
          <button
            type="button"
            className="brass-button"
            autoFocus
            onClick={() => {
              // the click is what lets the browser start sound
              world.current?.unlockSound();
              world.current?.enter();
              canvas.current?.focus();
            }}
          >
            Come inside
          </button>
          <p className="small">Better with sound.</p>
        </div>
      )}

      {inside && (
        <>
          <div className="nameplate">
            <strong>XI</strong>
            <span>
              The Night Porter Suite
              <small>3,812 m below · drag to look · WASD or click the floor to walk</small>
            </span>
          </div>
          <div className="corner">
            <button type="button" onClick={() => world.current?.setMuted(!state.muted)} aria-label={state.muted ? "Turn sound on" : "Turn sound off"} aria-pressed={state.muted}>
              <Icon name={state.muted ? "mute" : "sound"} />
            </button>
            <button type="button" onClick={() => setCard("help")} aria-label="How to use the room">
              <Icon name="help" />
            </button>
          </div>
          <div className="toolbar" role="toolbar" aria-label="Things in the room">
            <button type="button" onClick={() => go("window")}>
              <Icon name="window" />
              Porthole
            </button>
            <button type="button" onClick={() => world.current?.toggleLamps()} aria-pressed={!state.lampsOn}>
              <Icon name="lamps" />
              {state.lampsOn ? "Lamps off" : "Lamps on"}
            </button>
            <button type="button" className="bell" onClick={() => world.current?.ring()} disabled={state.porterHere}>
              <Icon name="bell" />
              {state.porterHere ? "She’s here" : "Ring"}
            </button>
            <button type="button" className="book" onClick={() => setRegister((o) => !o)} aria-pressed={register}>
              <Icon name="register" />
              Book
            </button>
            <button type="button" onClick={() => (state.lying ? world.current?.getUp() : go("bed"))} aria-pressed={state.lying}>
              <Icon name="bed" />
              {state.lying ? "Get up" : "Lie down"}
            </button>
            <button type="button" onClick={() => world.current?.toggleMusic()} aria-pressed={state.musicOn}>
              <Icon name="music" />
              {state.musicOn ? "Stop music" : "Music"}
            </button>
          </div>
        </>
      )}

      {hover && inside && (
        <div className="tooltip" style={{ left: hover.x, top: hover.y }}>
          {hover.label}
        </div>
      )}
      <div className="toast-slot" aria-live="polite">
        {toast && (
          <p key={toast.id} className="toast">
            {toast.text}
          </p>
        )}
      </div>

      {card !== "" && (
        <div className="veil modal" onClick={(e) => e.target === e.currentTarget && closeCard()} onKeyDown={(e) => e.key === "Escape" && closeCard()}>
          <div className="card" role="dialog" aria-modal="true" aria-labelledby="card-title" ref={cardRef}>
            {card === "welcome" ? (
              <>
                <h2 id="card-title">Welcome to Room XI</h2>
                <p>
                  You are 3,812 metres down. The sea outside presses 383 times harder than the air you left, and the porthole has never once complained.
                </p>
                <p>The brass lever left of the window works the lamps. Put them out, and your eyes will start to find things. Look up.</p>
                <p>
                  Should you need anything in the night, <em>ring for the Porter</em>. Ring once. She will knock twice. Please do not knock back.
                </p>
                <p className="sign">— The Management</p>
              </>
            ) : (
              <>
                <h2 id="card-title">About the room</h2>
                <dl>
                  <dt>Look</dt>
                  <dd>Drag with the mouse, or ← →</dd>
                  <dt>Walk</dt>
                  <dd>W A S D, or click the floor</dd>
                  <dt>Use</dt>
                  <dd>Click brass things, or press E facing them</dd>
                  <dt>Lamps</dt>
                  <dd>L</dd>
                  <dt>Register</dt>
                  <dd>B</dd>
                  <dt>Get up</dt>
                  <dd>Esc</dd>
                </dl>
              </>
            )}
            <button type="button" className="brass-button" onClick={closeCard}>
              Put it down
            </button>
          </div>
        </div>
      )}

      <Register open={register} onClose={closeRegister} onChange={changed} onNews={say} />
    </main>
  );
}
