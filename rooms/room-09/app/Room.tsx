"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Place, RoomEngine } from "./room/engine";
import Ledger, { addDays, api, today, type Night } from "./Ledger";

export default function Room() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<RoomEngine | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [entered, setEntered] = useState<"no" | "diving" | "yes">("no");
  const [depth, setDepth] = useState(0);
  const [ledger, setLedger] = useState(false);
  const [card, setCard] = useState(false);
  const [caption, setCaption] = useState("");
  const [lamps, setLamps] = useState(true);
  const [porter, setPorter] = useState(false);
  const [music, setMusic] = useState(false);
  const [muted, setMuted] = useState(false);

  const loadBoard = useCallback(() => {
    const t = today();
    api<{ nights: Night[] }>(`/api/availability?from=${t}&to=${addDays(t, 14)}`)
      .then((r) => engine.current?.setBoard(r.nights))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let dead = false;
    let timer = 0;
    void import("./room/engine").then(({ createRoom }) => {
      if (dead || !canvas.current) return;
      try {
        engine.current = createRoom(canvas.current, {
          hover(hint, x, y) {
            const el = tip.current;
            if (!el) return;
            el.style.opacity = hint ? "1" : "0";
            if (hint) {
              el.textContent = hint;
              el.style.left = `${Math.min(x + 16, window.innerWidth - el.offsetWidth - 8)}px`;
              el.style.top = `${y + 18}px`;
            }
          },
          caption: setCaption,
          ledger: () => setLedger(true),
          card: () => setCard(true),
          lamps: setLamps,
          porter: setPorter,
          music: setMusic,
        });
        setReady(true);
        loadBoard();
        timer = window.setInterval(loadBoard, 15_000);
      } catch (e) {
        console.error(e);
        setFailed(true);
      }
    });
    return () => {
      dead = true;
      window.clearInterval(timer);
      engine.current?.dispose();
      engine.current = null;
    };
  }, [loadBoard]);

  useEffect(() => {
    engine.current?.setPaused(ledger || card || entered !== "yes");
  }, [ledger, card, entered, ready]);

  // captions fade on their own
  useEffect(() => {
    if (!caption) return;
    const id = window.setTimeout(() => setCaption(""), 7000);
    return () => window.clearTimeout(id);
  }, [caption]);

  function dive() {
    engine.current?.startSound();
    engine.current?.bubbles();
    setEntered("diving");
    const start = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - start) / 3200);
      setDepth(Math.round(3800 * (k * k * (3 - 2 * k))));
      if (k < 1) requestAnimationFrame(step);
      else {
        setEntered("yes");
        setCard(true);
      }
    };
    requestAnimationFrame(step);
  }

  const closeLedger = () => {
    setLedger(false);
    canvas.current?.focus();
  };
  const go = (p: Place) => engine.current?.go(p);

  return (
    <main className={ledger ? "with-ledger" : ""}>
      <canvas ref={canvas} tabIndex={0} aria-label="Room 9, a 3D hotel room at the bottom of the ocean. Drag to look around." />
      <div ref={tip} className="tip" />

      {entered !== "yes" && (
        <div className={`intro ${entered}`}>
          {entered === "no" ? (
            <div>
              <p className="eyebrow">Room 9</p>
              <h1>The Lantern Deep</h1>
              <p>One bed. One very large window. One Night Porter, who is larger.</p>
              {failed ? (
                <>
                  <p className="warn">This browser cannot draw the room in 3D, but you can still book it.</p>
                  <button
                    className="primary"
                    onClick={() => {
                      setEntered("yes");
                      setLedger(true);
                    }}
                  >
                    Open the Tide Ledger
                  </button>
                </>
              ) : (
                <button className="primary" disabled={!ready} onClick={dive}>
                  {ready ? "Descend" : "Pressurising…"}
                </button>
              )}
              <p className="small">Best with sound. Drag to look, W A S D to walk, click things.</p>
            </div>
          ) : (
            <div className="depth">
              <span>{depth.toLocaleString("en-US")}</span> m
            </div>
          )}
        </div>
      )}

      {entered === "yes" && (
        <>
          <div className="bar" role="toolbar" aria-label="Room controls">
            <div>
              <button onClick={() => go("door")}>Whole room</button>
              <button onClick={() => go("window")}>Window</button>
              <button onClick={() => go("desk")}>Desk</button>
              <button onClick={() => go("bed")}>Bed</button>
              <button onClick={() => go("back")}>Shelves &amp; door</button>
              <button onClick={() => go("button")}>Red button</button>
            </div>
            <div>
              <button onClick={() => engine.current?.act("switch")} aria-pressed={lamps}>
                Lamps {lamps ? "on" : "off"}
              </button>
              <button className="ring" onClick={() => engine.current?.act("button")} disabled={porter}>
                {porter ? "He is here…" : "Ring the porter"}
              </button>
              <button onClick={() => engine.current?.act("gramophone")} aria-pressed={music}>
                {music ? "Stop music" : "Music"}
              </button>
              <button
                onClick={() => {
                  setMuted(!muted);
                  engine.current?.setMuted(!muted);
                }}
                aria-pressed={muted}
              >
                {muted ? "Unmute" : "Mute"}
              </button>
              <button className="primary" onClick={() => setLedger(true)}>
                Book a stay
              </button>
            </div>
          </div>
          <div className={`caption ${caption ? "show" : ""}`} aria-live="polite">
            {caption}
          </div>
        </>
      )}

      {card && (
        <div className="veil" onClick={() => setCard(false)}>
          <div
            className="card"
            role="dialog"
            aria-label="Welcome card"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === "Escape" && setCard(false)}
          >
            <h2>Welcome to Room 9</h2>
            <p>You are 3,800 metres down. The pressure outside is about 380 atmospheres. Inside, it is Sunday morning.</p>
            <p>
              <b>Turn the lamps off</b> to see who lives outside. Tap the glass if you like. They do.
            </p>
            <p>
              If you need anything, <b>ring for the Night Porter</b> with the red button. He is very large. Please do not be alarmed by the eye.
            </p>
            <p>To stay the night, sign the Tide Ledger on the desk.</p>
            <p className="sig">— The Management</p>
            <button className="primary" autoFocus onClick={() => setCard(false)}>
              Come in
            </button>
          </div>
        </div>
      )}

      {ledger && <Ledger onClose={closeLedger} onChanged={loadBoard} onMood={(m) => (m === "good" ? engine.current?.chime() : engine.current?.sad())} />}
    </main>
  );
}
