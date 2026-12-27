"use client";

/** The page: the 3D room filling the window, and the little that lies over it. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { HudState, RoomEngine } from "@/room/engine";
import { addDays, getNights, getRoom, todayUtc } from "./api";
import Letter from "./Letter";
import Register from "./Register";

type Panel = "register" | "letter" | "help" | null;

const clockFace = (seconds: number) => {
  const s = ((seconds % 86400) + 86400) % 86400;
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, "0")).join(":");
};

export default function Experience() {
  const mount = useRef<HTMLDivElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const engine = useRef<RoomEngine | null>(null);
  const [loading, setLoading] = useState({ fraction: 0, what: "Climbing the tower stairs" });
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hud, setHud] = useState<HudState | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [lost, setLost] = useState(false);

  useEffect(() => {
    let gone = false;
    let room: RoomEngine | null = null;
    let count = 0;
    (async () => {
      try {
        const { RoomEngine } = await import("@/room/engine");
        if (gone) return;
        room = new RoomEngine(mount.current!, tooltip.current!, {
          onHud: setHud,
          onToast: (text) => setToast({ id: ++count, text }),
          onOpenLedger: () => setPanel("register"),
          onOpenLetter: () => setPanel("letter"),
          onHelp: () => setPanel((p) => (p === "help" ? null : "help")),
          onPicture: (ok) => setLost(!ok),
        });
        engine.current = room;
        await room.load((fraction, what) => !gone && setLoading({ fraction, what }));
        if (!gone) setReady(true);
      } catch (error) {
        console.error(error);
        if (!gone) setFailed(true);
      }
    })();
    return () => {
      gone = true;
      room?.dispose();
      engine.current = null;
    };
  }, []);

  /** Keeps the open register in the room in step with the booking system. */
  const redrawBook = useCallback(async () => {
    try {
      const today = todayUtc();
      const [info, nights] = await Promise.all([getRoom(), getNights(today, addDays(today, 42))]);
      engine.current?.showRegister(nights, info.pricePerNight);
    } catch {
      // the pages simply keep what they showed last
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    void redrawBook();
    const timer = setInterval(() => void redrawBook(), 20000);
    return () => clearInterval(timer);
  }, [ready, redrawBook]);

  useEffect(() => {
    engine.current?.setInputEnabled(!panel);
    if (!panel) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setPanel(null);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [panel]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  const chime = useCallback((good: boolean) => engine.current?.chime(good), []);
  const close = useCallback(() => setPanel(null), []);
  const phase = hud?.phase ?? "title";
  const inside = phase === "inside";
  const seconds = hud?.seconds ?? -120;
  const counting = inside && !hud?.rewinding && !hud?.frozen && seconds >= -10 && seconds < 0;
  const arrived = inside && !hud?.rewinding && seconds >= 0 && seconds < 9;

  return (
    <main className="suite">
      <div className="stage" ref={mount} />
      <div className="tooltip" ref={tooltip} aria-hidden="true" />

      {(!ready || phase === "title") && (
        <div className={`title ${ready ? "" : "waiting"}`}>
          <p className="eyebrow">New Year&rsquo;s Eve · shortly before midnight</p>
          <h1>The Last Minute</h1>
          <p className="sub">Suite XII, the clockmaker&rsquo;s room behind the face of the great clock</p>
          {failed ? (
            <>
              <p className="sorry">
                This browser can&rsquo;t show the room in 3D (WebGL is unavailable). You can still reserve it.
              </p>
              <button className="primary" onClick={() => setPanel("register")}>
                Open the guest register
              </button>
            </>
          ) : !ready ? (
            <div className="progress" role="status">
              <div style={{ width: `${Math.round(loading.fraction * 100)}%` }} />
              <span>{loading.what}…</span>
            </div>
          ) : (
            <>
              <div className="choices">
                <button className="primary" onClick={() => engine.current?.enter()}>
                  Step inside
                </button>
                <button onClick={() => engine.current?.enter(true)}>Skip the arrival</button>
                <button onClick={() => setPanel("register")}>Reserve</button>
              </div>
              <p className="keys">Best with sound · drag to look · W A S D to walk · click what glitters</p>
            </>
          )}
        </div>
      )}

      {phase === "arriving" && (
        <button className="skip" onClick={() => engine.current?.skipFlight()}>
          Skip ›
        </button>
      )}

      {inside && hud && (
        <>
          <div className="clock" data-testid="clock">
            <time>{clockFace(seconds)}</time>
            <span>
              {hud.frozen
                ? "Time is standing still"
                : seconds < 0
                  ? `${Math.floor(-seconds / 60)}:${String(-seconds % 60).padStart(2, "0")} to ${hud.newYear}`
                  : `It is ${hud.newYear}`}
            </span>
          </div>

          <div className="corner">
            <button onClick={() => engine.current?.setMuted(!hud.muted)} aria-pressed={hud.muted}>
              {hud.muted ? "Sound off" : "Sound on"}
            </button>
            <button onClick={() => setPanel("help")} aria-label="Help">
              ?
            </button>
          </div>

          {hud.telescope ? (
            <nav className="dock" aria-label="Telescope">
              <button onClick={() => engine.current?.closeTelescope()}>Step back from the telescope</button>
            </nav>
          ) : (
            <nav className="dock" aria-label="Room">
              <button className="primary" onClick={() => setPanel("register")}>
                Reserve this suite
              </button>
              <button onClick={() => engine.current?.toggleLights()}>{hud.lights ? "Lights off" : "Lights on"}</button>
              <button onClick={() => engine.current?.goTo(hud.outside ? "window" : "balcony")}>
                {hud.outside ? "Go inside" : "Balcony"}
              </button>
              {!hud.outside && <button onClick={() => engine.current?.goTo("button")}>Red button</button>}
              {hud.frozen ? (
                <button className="red" onClick={() => engine.current?.pressButton()}>
                  Let time run
                </button>
              ) : (
                <button onClick={() => engine.current?.relive()} disabled={hud.rewinding}>
                  {seconds < 0 ? "Jump to midnight" : "Relive midnight"}
                </button>
              )}
            </nav>
          )}

          {counting && (
            <div className="count" key={seconds} aria-live="assertive">
              {-seconds}
            </div>
          )}
          {arrived && (
            <div className="year">
              <span>Happy New Year</span>
              <strong>{hud.newYear}</strong>
            </div>
          )}
        </>
      )}

      {lost && (
        <div className="lost" role="alert">
          <span>The graphics card dropped the picture. If it doesn&rsquo;t come back by itself:</span>
          <button onClick={() => window.location.reload()}>
            Reload the room
          </button>
        </div>
      )}

      {toast && !panel && (
        <div className="toast" key={toast.id} role="status">
          {toast.text}
        </div>
      )}

      {panel === "register" && <Register onClose={close} onChange={redrawBook} chime={chime} />}
      {panel === "letter" && <Letter onClose={close} />}
      {panel === "help" && (
        <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && close()}>
          <div className="help" role="dialog" aria-modal="true" aria-label="How to move about">
            <button className="close" onClick={close} aria-label="Close">
              ×
            </button>
            <h2>How to move about</h2>
            <dl>
              <dt>Drag</dt>
              <dd>look around</dd>
              <dt>W A S D / arrows</dt>
              <dd>walk (hold Shift to hurry, Q and R to turn)</dd>
              <dt>Click the floor</dt>
              <dd>walk there</dd>
              <dt>Click things</dt>
              <dd>use them: switch, red button, doors, telescope, letter, register, gramophone, fire…</dd>
              <dt>E</dt>
              <dd>use what is in the middle of your view</dd>
              <dt>Scroll</dt>
              <dd>look closer</dd>
              <dt>L · B · M · H</dt>
              <dd>lights · booking · sound · this page</dd>
            </dl>
          </div>
        </div>
      )}
    </main>
  );
}
