"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Pose, World } from "@/world";
import { NOTES } from "./notes";
import Register from "./Register";

export default function Experience() {
  const mount = useRef<HTMLDivElement>(null);
  const world = useRef<World | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [entered, setEntered] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [hover, setHover] = useState<{ label: string; x: number; y: number } | null>(null);
  const [subtitle, setSubtitle] = useState<string | null>(null);
  const [lightsOn, setLightsOn] = useState(true);
  const [visiting, setVisiting] = useState(false);
  const [pose, setPose] = useState<Pose | null>(null);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    let disposed = false;
    import("@/world")
      .then(({ createWorld }) => {
        if (disposed || !mount.current) return;
        world.current = createWorld(mount.current, {
          onHover: (label, x, y) => setHover(label ? { label, x, y } : null),
          onRegister: () => setRegisterOpen(true),
          onNote: setNote,
          onSubtitle: setSubtitle,
          onLight: setLightsOn,
          onVisit: setVisiting,
          onPose: setPose,
        });
        setReady(true);
      })
      .catch((err) => {
        console.error(err);
        setFailed(true);
      });
    return () => {
      disposed = true;
      world.current?.dispose();
      world.current = null;
    };
  }, []);

  useEffect(() => {
    world.current?.setInputEnabled(entered && !note && !registerOpen);
  }, [entered, note, registerOpen]);

  const closeAll = useCallback(() => {
    setNote(null);
    setRegisterOpen(false);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeAll();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeAll]);

  const enter = () => {
    world.current?.enter();
    setEntered(true);
  };

  return (
    <main className="stage">
      <div ref={mount} className="canvas-host" />
      <div className="vignette" />

      {!entered && (
        <div className="intro">
          <p className="kicker">The hotel at the bottom of the sea · Room 10</p>
          <h1>The Listening Room</h1>
          <p className="story">
            3,812 metres down, a woman spent thirty-one years waiting for an answer from the dark. It came. Tonight her
            room, her lamps and her red button are yours.
          </p>
          {failed ? (
            <p className="story">Your browser could not open the 3D view, but you can still reserve the room.</p>
          ) : (
            <button type="button" className="primary big" onClick={enter} disabled={!ready}>
              {ready ? "Step inside" : "Pressurising…"}
            </button>
          )}
          <button type="button" className="link" onClick={() => setRegisterOpen(true)}>
            Just reserve a stay
          </button>
          <p className="keys">Drag to look · W A S D to walk · click things · best with sound</p>
        </div>
      )}

      {entered && (
        <>
          {hover && !note && !registerOpen && (
            <div className="hover" style={{ left: hover.x, top: hover.y }}>
              {hover.label}
            </div>
          )}
          <div className="subtitle" aria-live="polite">
            {subtitle && <span key={subtitle}>{subtitle}</span>}
          </div>
          <nav className="hud">
            <button type="button" className="primary" onClick={() => setRegisterOpen(true)}>
              Reserve
            </button>
            <button type="button" onClick={() => world.current?.toggleLights()} aria-pressed={!lightsOn}>
              {lightsOn ? "Lamps out" : "Lamps on"}
            </button>
            <button type="button" className="red" onClick={() => world.current?.pressButton()} disabled={visiting}>
              <i /> {visiting ? "She is coming…" : "Red button"}
            </button>
            {pose && (
              <button type="button" onClick={() => world.current?.stand()}>
                Stand up
              </button>
            )}
            <button
              type="button"
              aria-pressed={muted}
              onClick={() => {
                world.current?.setMuted(!muted);
                setMuted(!muted);
              }}
            >
              {muted ? "Sound off" : "Sound on"}
            </button>
          </nav>
          <p className="help">Drag to look · WASD to walk · scroll to zoom · L lamps · E use</p>
        </>
      )}

      {note && NOTES[note] && (
        <div className="scrim" onClick={() => setNote(null)}>
          <article className="note" role="dialog" aria-label={NOTES[note].title} onClick={(e) => e.stopPropagation()}>
            <h2>{NOTES[note].title}</h2>
            {NOTES[note].body.map((line) => (
              <p key={line}>{line}</p>
            ))}
            <button type="button" onClick={() => setNote(null)} autoFocus>
              Close
            </button>
          </article>
        </div>
      )}

      <Register open={registerOpen} onClose={() => setRegisterOpen(false)} />
    </main>
  );
}
