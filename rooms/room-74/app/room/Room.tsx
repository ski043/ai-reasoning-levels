"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import BookingPanel from "./BookingPanel";
import type { Discovery, Engine, Panel, RoomState } from "./engine/engine";
import { Artwork, Journal } from "./Stories";
import { useStays } from "./useStays";

type Visit = "switch" | "button" | "balcony" | "booking" | "diary" | "window";

const THINGS: { id: Discovery; label: string; hint: string; go?: Visit }[] = [
  { id: "balcony", label: "Step out onto the balcony", hint: "The doors are under the middle arch.", go: "balcony" },
  { id: "switch", label: "Try the light switch", hint: "By the door. Look around in the dark.", go: "switch" },
  { id: "button", label: "Press the red button", hint: "Once, then wait. Then press it again.", go: "button" },
  { id: "midnight", label: "Be here at midnight", hint: "Or wind back the mantel clock to see it again." },
  { id: "journal", label: "Read the old journal", hint: "On the little table by the bed.", go: "diary" },
  { id: "booking", label: "Book a night", hint: "At the writing desk, or right here.", go: "booking" },
  { id: "telescope", label: "Look through the telescope", hint: "On the balcony, to the right.", go: "balcony" },
  { id: "champagne", label: "Open the champagne", hint: "By the armchair." },
  { id: "music", label: "Play the gramophone", hint: "In the corner beyond the fire." },
  { id: "rest", label: "Sit down, or lie down", hint: "Armchair, bed, or the chair outside." },
];

export default function Room() {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [entered, setEntered] = useState(false);
  const [failure, setFailure] = useState("");
  const [hover, setHover] = useState<{ label: string; x: number; y: number } | null>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const [panel, setPanel] = useState<Panel>(null);
  const [clock, setClock] = useState({ label: "23:58:10", left: 110 });
  const [state, setState] = useState<RoomState>({ lamps: true, seat: null, telescope: false, whale: false, outside: false });
  const [found, setFound] = useState<Set<Discovery>>(new Set());
  const [list, setList] = useState(false);
  const [muted, setMuted] = useState(false);
  const [hint, setHint] = useState(false);
  const [pictureLost, setPictureLost] = useState(false);
  const toastId = useRef(0);

  const toast = useCallback((text: string) => {
    const id = ++toastId.current;
    setToasts((all) => [...all.slice(-1), { id, text }]);
    window.setTimeout(() => setToasts((all) => all.filter((t) => t.id !== id)), 5200);
  }, []);

  const stays = useStays((text, good) => {
    toast(text);
    if (good) engine.current?.celebrate();
  });

  useEffect(() => {
    let cancelled = false;
    let created: Engine | null = null;
    import("./engine/engine")
      .then(({ createEngine }) => {
        if (cancelled || !host.current) return;
        created = createEngine(host.current, {
          onProgress: setProgress,
          onReady: () => setReady(true),
          onError: setFailure,
          onHover: (label, x, y) => setHover(label ? { label, x, y } : null),
          onToast: toast,
          onPanel: setPanel,
          onClock: (label, left) => setClock({ label, left }),
          onState: setState,
          onDiscover: (id) => setFound((all) => new Set(all).add(id)),
          onPicture: setPictureLost,
        });
        engine.current = created;
        (window as unknown as { room74?: unknown }).room74 = created.debug;
      })
      .catch((error) => {
        console.error(error);
        setFailure("This browser cannot show the room in 3D. The front desk below still works.");
      });
    return () => {
      cancelled = true;
      engine.current = null;
      created?.dispose();
    };
  }, [toast]);

  useEffect(() => {
    engine.current?.setPanelOpen(panel !== null);
    if (panel === null) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPanel(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel]);

  const enter = () => {
    engine.current?.enter();
    setEntered(true);
    setHint(true);
    window.setTimeout(() => setHint(false), 9000);
  };

  const openBooking = () => {
    setList(false);
    setFound((all) => new Set(all).add("booking"));
    setPanel("booking");
  };

  const go = (where: Visit) => {
    setList(false);
    engine.current?.visit(where);
  };

  const left = Math.ceil(clock.left);
  const countdown =
    left > 0 ? `${left >= 60 ? `${Math.floor(left / 60)} min ` : ""}${left % 60} s to midnight` : "Happy New Year";

  return (
    <main className="room">
      <div ref={host} className="stage" />
      {pictureLost && (
        <div className="lost" role="alert">
          <p>The lights went out for a moment: your browser paused the 3D picture.</p>
          <button className="primary" onClick={() => window.location.reload()}>
            Light the room again
          </button>
        </div>
      )}

      {state.telescope && <div className="scope" aria-hidden />}

      {entered && (
        <>
          <div className="hud top-left">
            <span className="plate">Room 74</span>
            <span className={`clock ${left <= 10 && left > 0 ? "soon" : ""}`}>{clock.label}</span>
            <span className="muted">{countdown}</span>
          </div>
          <nav className="hud top-right" aria-label="Room menu">
            <button onClick={openBooking}>
              Reservations <kbd>B</kbd>
            </button>
            <button aria-expanded={list} onClick={() => setList(!list)}>
              Things to do{" "}
              <span className="count">
                {found.size}/{THINGS.length}
              </span>
            </button>
            <button onClick={() => engine.current?.toggleLamps()}>
              Lights {state.lamps ? "off" : "on"} <kbd>L</kbd>
            </button>
            <button
              aria-pressed={muted}
              onClick={() => {
                engine.current?.setMuted(!muted);
                setMuted(!muted);
              }}
            >
              Sound {muted ? "off" : "on"}
            </button>
          </nav>
          {list && (
            <div className="hud list">
              {THINGS.map((thing) => (
                <div key={thing.id} className={found.has(thing.id) ? "thing done" : "thing"}>
                  <span className="tick" aria-hidden>
                    {found.has(thing.id) ? "✦" : "·"}
                  </span>
                  <span>
                    <strong>{thing.label}</strong>
                    <span className="muted small">{thing.hint}</span>
                  </span>
                  {thing.id === "booking" ? (
                    <button className="link" onClick={openBooking}>
                      open
                    </button>
                  ) : thing.go ? (
                    <button className="link" onClick={() => go(thing.go!)}>
                      take me there
                    </button>
                  ) : null}
                </div>
              ))}
              <p className="muted small keys">
                Drag to look · <kbd>W</kbd>
                <kbd>A</kbd>
                <kbd>S</kbd>
                <kbd>D</kbd> walk · <kbd>Shift</kbd> hurry · scroll to zoom · <kbd>E</kbd> use · <kbd>F</kbd> mouse look
              </p>
            </div>
          )}
          {(state.seat || state.telescope) && (
            <div className="hud bottom-left">
              <button onClick={() => (state.telescope ? engine.current?.leaveTelescope() : engine.current?.standUp())}>
                {state.telescope ? "Step back" : "Stand up"}
              </button>
            </div>
          )}
          {hint && !panel && <p className="hud controls-hint">Drag to look · WASD or arrows to walk · click things, or the floor</p>}
        </>
      )}

      {hover && !panel && (
        <span className="tooltip" style={{ left: hover.x, top: hover.y }}>
          {hover.label}
        </span>
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <p key={t.id}>{t.text}</p>
        ))}
      </div>

      {!entered && (
        <div className="intro">
          <div className="card">
            <p className="eyebrow">The last night of the year · top floor</p>
            <h1>
              Room 74<em>The Whale Watch</em>
            </h1>
            <p>
              The fire is lit, the champagne is cold, and it is nearly midnight. In 1926 a guest wrote that something
              enormous visits this balcony, if you ask it to.
            </p>
            {failure ? (
              <p className="error">{failure}</p>
            ) : (
              <>
                <button className="primary big" disabled={!ready} onClick={enter}>
                  {ready ? "Come in" : "Warming the room…"}
                </button>
                <div className="bar" aria-hidden={ready}>
                  <i style={{ width: `${Math.round((ready ? 1 : progress * 0.92) * 100)}%` }} />
                </div>
                <p className="muted small">Best with sound on. Drag to look, W A S D to walk.</p>
              </>
            )}
            <button className="link" onClick={openBooking}>
              Just here to book? Go to the front desk
            </button>
          </div>
        </div>
      )}

      {panel && (
        <div className="backdrop" onPointerDown={(e) => e.target === e.currentTarget && setPanel(null)}>
          <div className={`sheet ${panel}`} role="dialog" aria-modal="true">
            <button className="close" aria-label="Close" onClick={() => setPanel(null)}>
              ×
            </button>
            {panel === "booking" && (
              <BookingPanel
                stays={stays}
                onChanged={() => void engine.current?.refreshBoard()}
                onBooked={() => engine.current?.celebrate()}
              />
            )}
            {panel === "journal" && <Journal />}
            {(panel === "painting" || panel === "sketches") && <Artwork kind={panel} />}
          </div>
        </div>
      )}
    </main>
  );
}
