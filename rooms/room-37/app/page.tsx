"use client";
import { useEffect, useRef, useState } from "react";

import Reservations from "./Reservations";
import { soundscape } from "./room/sound";

function Snowflake() {
  return (
    <svg
      viewBox="-26 -26 52 52"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      className="emblem"
      aria-hidden
    >
      {Array.from({ length: 8 }, (_, i) => (
        <g key={i} transform={`rotate(${i * 45})`}>
          <path d="M0 0V-24M-4 -18L0 -14L4 -18M-5 -12L0 -7L5 -12" />
          <circle cy="-24" r="1.2" fill="currentColor" />
        </g>
      ))}
    </svg>
  );
}

export default function Page() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const lightButton = useRef<HTMLButtonElement>(null),
    redButton = useRef<HTMLButtonElement>(null);
  const [ready, setReady] = useState(false);
  const room = useRef<ReturnType<(typeof import("./room/view"))["start"]> | null>(null);
  const audio = useRef<ReturnType<typeof soundscape> | null>(null);
  const [open, setOpen] = useState(false),
    [lit, setLit] = useState(true);
  const [playing, setPlaying] = useState(false),
    [sound, setSound] = useState(false);
  const [failed, setFailed] = useState(false);
  function toggleSound() {
    if (audio.current) {
      audio.current.dispose();
      audio.current = null;
    } else {
      audio.current = soundscape();
      audio.current.click();
    }
    setSound(!!audio.current);
  }
  function lights() {
    audio.current?.click();
    room.current?.light(!lit);
    setLit(!lit);
  }
  function magic() {
    if (!room.current || playing) return;
    setPlaying(true);
    audio.current?.train();
    room.current.surprise(() => setPlaying(false));
  }
  useEffect(() => {
    room.current?.pause(open);
  }, [open, ready]);
  useEffect(() => {
    let alive = true;

    import("./room/view")
      .then((mod) => {
        if (alive) {
          room.current = mod.start(canvas.current!, (item) => {
            if (item === "train") redButton.current?.click();
            if (item === "lamp") lightButton.current?.click();
            if (item === "book") setOpen(true);
          });
          setReady(true);
        }
      })
      .catch((e) => {
        console.error(e);
        setFailed(true);
      });
    return () => {
      alive = false;
      room.current?.dispose();
      audio.current?.dispose();
    };
  }, []);
  return (
    <main>
      {!ready && (
        <div className="loading">
          <Snowflake />
          <p>
            {failed
              ? "The 3D view requires WebGL 2. Reservations are still available."
              : "Lighting the hearth…"}
          </p>
        </div>
      )}
      <canvas
        aria-label="Explore the suite by dragging to look around and using WASD to move"
        ref={canvas}
        className={ready ? "loaded" : ""}
      />
      <div className="vignette" />
      <header>
        <div className="brand">
          <Snowflake />
          <div>
            <div className="eyebrow">Room 37</div>
            <h1>The North Star</h1>
          </div>
        </div>
        <div className="actions">
          <button
            className="glass circle"
            onClick={toggleSound}
            title={sound ? "Mute sound" : "Enable sound"}
            aria-label={sound ? "Mute sound" : "Enable sound"}
          >
            <svg viewBox="0 0 24 24">
              <path d="M3 9h4l5-4v14l-5-4H3z" />
              <path d={sound ? "M16 8a6 6 0 0 1 0 8m3-10a9 9 0 0 1 0 12" : "M16 10l5 5m-5 0 5-5"} />
            </svg>
          </button>
          <button className="book" onClick={() => setOpen(true)}>
            <svg viewBox="0 0 24 24">
              <rect x="3" y="5" width="18" height="16" rx="2" />
              <path d="M7 3v4m10-4v4M3 10h18" />
            </svg>{" "}
            Book a stay
          </button>
        </div>
      </header>
      <div className="guide">
        <svg viewBox="0 0 24 24">
          <rect x="5" y="2" width="14" height="20" rx="7" />
          <path d="M12 6v4" />
        </svg>
        Drag to look <i />{" "}
        <span className="keys">
          {[..."WASD"].map((c) => (
            <kbd key={c}>{c}</kbd>
          ))}
        </span>{" "}
        Move
      </div>
      <div className="tools glass">
        <button ref={lightButton} onClick={lights} disabled={!ready} role="switch" aria-checked={lit}>
          <svg viewBox="0 0 24 24">
            <path d="M9 17h6m-5 3h4M9 15c0-2-3.5-3-3.5-7a6.5 6.5 0 0 1 13 0c0 4-3.5 5-3.5 7" />
          </svg>{" "}
          Lights <span className={lit ? "toggle on" : "toggle"} />
        </button>
        <i />
        <button ref={redButton} disabled={playing || !ready} onClick={magic}>
          <span className="ruby" />
          {playing ? "On its way…" : "Red button"}
        </button>
      </div>
      <button
        className="reset circle glass"
        onClick={() => room.current?.reset()}
        title="Reset view"
        disabled={playing}
        aria-label="Reset view"
      >
        <svg viewBox="0 0 24 24">
          <path d="M3 8V3m0 5h5M3 8a9 9 0 1 1 0 8" />
        </svg>
      </button>
      {open && <Reservations close={() => setOpen(false)} />}
    </main>
  );
}
