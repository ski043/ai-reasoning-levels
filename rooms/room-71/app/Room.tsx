"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Engine, HudState } from "@/scene/engine";
import Ledger from "./Ledger";

const clockText = (s: number) => {
  if (s <= 0) return "Happy New Year";
  const c = Math.ceil(s);
  return `Midnight in ${Math.floor(c / 60)}:${String(c % 60).padStart(2, "0")}`;
};

export default function Room() {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [entered, setEntered] = useState(false);
  const [ledger, setLedger] = useState(false);
  const [muted, setMuted] = useState(false);
  const [help, setHelp] = useState(false);
  const [error, setError] = useState("");

  const openLedger = useCallback(() => {
    setLedger(true);
    engine.current?.setPaused(true);
  }, []);
  const closeLedger = useCallback(() => {
    setLedger(false);
    engine.current?.setPaused(false);
  }, []);

  useEffect(() => {
    let gone = false;
    void import("@/scene/engine").then(({ createEngine }) => {
      if (gone || !host.current) return;
      try {
        engine.current = createEngine(host.current, setHud, openLedger);
        (window as unknown as { __room: Engine }).__room = engine.current;
      } catch (e) {
        console.error(e);
        setError("This browser could not open the 3D room (WebGL is unavailable). You can still use the guest ledger.");
      }
    });
    return () => {
      gone = true;
      engine.current?.dispose();
      engine.current = null;
    };
  }, [openLedger]);

  const enter = () => {
    setEntered(true);
    engine.current?.enter();
  };

  const left = hud?.secondsToMidnight ?? 100;
  const counting = entered && left > 0 && left <= 10;

  return (
    <main>
      <div ref={host} className="stage" />

      {entered && hud && (
        <>
          <header className="bar">
            <div className="pill brand">Room 71</div>
            <div className={`pill clock ${left <= 10 ? "hot" : ""}`}>{clockText(left)}</div>
            <nav>
              <button onClick={openLedger}>📖 Book this room</button>
              <button onClick={() => engine.current?.toggleLights()}>{hud.lightsOn ? "💡 Lights off" : "🌙 Lights on"}</button>
              <button
                aria-label={muted ? "Unmute" : "Mute"}
                onClick={() => {
                  engine.current?.sound.setMuted(!muted);
                  setMuted(!muted);
                }}
              >
                {muted ? "🔇" : "🔊"}
              </button>
              <button aria-label="Help" onClick={() => setHelp(!help)}>
                ?
              </button>
            </nav>
          </header>
          {counting && (
            <div className="countdown" key={Math.ceil(left)}>
              {Math.ceil(left)}
            </div>
          )}
          {hud.caption && !ledger && <div className="caption">{hud.caption}</div>}
          {hud.tooltip && !ledger && (
            <div className="tooltip" style={{ left: hud.tooltip.x, top: hud.tooltip.y }}>
              {hud.tooltip.text}
            </div>
          )}
          <div className="dot" />
          <footer className="hint">
            WASD to walk · drag to look · click things (or E) · B ledger · L lights
          </footer>
          {help && (
            <aside className="help">
              <h3>Things to try</h3>
              <ul>
                <li>Walk north through the glass doors onto the balcony.</li>
                <li>The window on the right looks over the city.</li>
                <li>Press the red button under its glass dome.</li>
                <li>Turn the lights off and look at the ceiling.</li>
                <li>The grandfather clock can bring midnight back.</li>
                <li>The gramophone and the champagne are yours.</li>
                <li>The ledger on the desk takes reservations.</li>
              </ul>
              <button onClick={() => setHelp(false)}>Close</button>
            </aside>
          )}
        </>
      )}

      {!entered && (
        <div className="intro">
          <div>
            <p className="kicker">The hotel on New Year&apos;s Eve</p>
            <h1>The Midnight Room</h1>
            <p>
              Every hotel loses a minute at the end of the year. Ours keeps it in Room 71. The fire is lit, the champagne is
              cold, and midnight is a hundred seconds away.
            </p>
            <p className="small">There is a red button. The staff would like you to know they advised against it.</p>
            <div className="row">
              <button className="primary" onClick={enter} disabled={!hud && !error}>
                {hud || error ? "Step inside" : "Lighting the fire…"}
              </button>
              <button
                onClick={() => {
                  enter();
                  openLedger();
                }}
                disabled={!hud && !error}
              >
                Book a stay
              </button>
            </div>
            <p className="small">WASD / arrows to walk · drag to look around · sound on recommended</p>
          </div>
        </div>
      )}

      {error && <div className="caption">{error}</div>}
      {ledger && <Ledger onClose={closeLedger} />}
    </main>
  );
}
