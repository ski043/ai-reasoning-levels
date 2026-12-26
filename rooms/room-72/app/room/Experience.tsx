"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createEngine, Engine, Spot } from "./engine";
import Desk from "./Desk";

const PLACES: [Spot, string][] = [
  ["window", "Window"],
  ["balcony", "Balcony"],
  ["button", "Red button"],
  ["fire", "Fireside"],
  ["bed", "Bed"],
];

export default function Experience() {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [entered, setEntered] = useState(false);
  const [desk, setDesk] = useState(false);
  const [muted, setMuted] = useState(false);
  const [clock, setClock] = useState({ text: "23:58:00", note: "New Year’s Eve" });
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null);
  const [mode, setMode] = useState<"walk" | "bed" | "scope">("walk");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let made: Engine;
    try {
      made = createEngine(host.current!, {
        clock: (text, note) => setClock({ text, note }),
        hover: (label, x, y) => {
          const el = tip.current;
          if (!el) return;
          el.style.opacity = label ? "1" : "0";
          if (label) {
            el.textContent = label;
            el.style.transform = `translate(${Math.min(x + 16, window.innerWidth - el.offsetWidth - 8)}px, ${y + 18}px)`;
          }
        },
        toast: (text) => setToast((t) => ({ text, n: (t?.n ?? 0) + 1 })),
        desk: () => setDesk(true),
        mode: setMode,
      });
    } catch (e) {
      console.error(e);
      setFailed(true);
      return;
    }
    engine.current = made;
    if (location.search.includes("debug")) (window as unknown as { room72: Engine }).room72 = made;
    return () => {
      made.dispose();
      engine.current = null;
    };
  }, []);

  useEffect(() => engine.current?.setPaused(desk || !entered), [desk, entered]);
  useEffect(() => engine.current?.setMuted(muted), [muted]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5200);
    return () => clearTimeout(t);
  }, [toast]);

  const enter = () => {
    engine.current?.enter();
    setEntered(true);
  };
  const onBooked = useCallback(() => engine.current?.celebrate(), []);
  const onRefused = useCallback(() => engine.current?.sorry(), []);
  const onRegister = useCallback((entries: string[]) => engine.current?.writeLedger(entries), []);

  return (
    <main>
      <div ref={host} className="stage" />
      {mode === "scope" && <div className="lens" />}
      <div ref={tip} className="tip" />

      {!entered && (
        <div className="welcome">
          <div className="note">
            <p className="kicker">The Tidewater Suite · Room 72</p>
            <h1>Two minutes to midnight</h1>
            <p>
              The fire is lit, the champagne is cold and the town is holding its breath. The night porter left one instruction: <em>do not press the red button</em>, unless you would like to meet her.
            </p>
            <ul>
              <li>
                <b>Drag</b> to look · <b>W A S D</b> or arrows to walk
              </li>
              <li>
                <b>Click</b> things to touch them (or <b>E</b>)
              </li>
            </ul>
            {failed ? (
              <p>This browser could not start 3D graphics. You can still use the guest register.</p>
            ) : (
              <button className="primary" onClick={enter} autoFocus>
                Step inside
              </button>
            )}
            <button className="link" onClick={() => (enter(), setDesk(true))}>
              Go straight to reservations
            </button>
          </div>
        </div>
      )}

      {entered && (
        <>
          <div className="hud top-left">
            <div className="time">{clock.text}</div>
            <div>{clock.note}</div>
          </div>
          <div className="hud top-right">
            <button className="primary" onClick={() => setDesk(true)}>
              Reserve this room
            </button>
            <button onClick={() => setMuted((m) => !m)} aria-pressed={muted}>
              {muted ? "Sound off" : "Sound on"}
            </button>
          </div>
          <div className="hud bottom">
            {mode === "walk" ? (
              <>
                <span>Take me to</span>
                {PLACES.map(([spot, label]) => (
                  <button key={spot} onClick={(e) => (engine.current?.goTo(spot), e.currentTarget.blur())}>
                    {label}
                  </button>
                ))}
              </>
            ) : (
              <button onClick={() => engine.current?.leave()}>{mode === "bed" ? "Get up" : "Step away from the telescope"}</button>
            )}
          </div>
          {toast && (
            <div className="toast" key={toast.n}>
              {toast.text}
            </div>
          )}
        </>
      )}

      <Desk
        open={desk}
        onClose={() => {
          setDesk(false);
          host.current?.querySelector("canvas")?.focus();
        }}
        onBooked={onBooked}
        onRefused={onRefused}
        onRegister={onRegister}
      />
    </main>
  );
}
