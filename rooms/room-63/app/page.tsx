"use client";

import { useEffect, useRef, useState } from "react";
import type { explore } from "./scene/engine";
import Reservations from "./Reservations";
import "./room.css";

const paths = {
  calendar:
    "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2zM7.5 3v4M16.5 3v4M3 10h18M8 14h.1m3.9 0h.1m3.9 0h.1M8 17.5h.1m3.9 0h.1",
  mute: "M3 9h4l5-4v14l-5-4H3z M16 10l5 5m-5 0 5-5",
  sound: "M3 9h4l5-4v14l-5-4H3z M16 9q3 3 0 6 M18.7 6q6 6 0 12",
  expand: "M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5",
  shrink: "M9 4v5H4m11-5v5h5M4 15h5v5m6 0v-5h5",
  mouse: "M5.5 9a6.5 6.5 0 0 1 13 0v6a6.5 6.5 0 0 1-13 0zM12 6v4",
  hand: "M9 12V4a1.5 1.5 0 0 1 3 0v7-3a1.5 1.5 0 0 1 3 0v3-2a1.5 1.5 0 1 1 3 0v3-1a1.5 1.5 0 0 1 3 0v4c0 4-2.1 6.5-6 6.5h-2c-3 0-4.1-1-6-3L3 13.7c-1.2-1.8.8-3.2 2.4-2.1L9 14z",
};
function Icon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={paths[name]} />
    </svg>
  );
}

function Crest() {
  return (
    <svg className="crest" viewBox="0 0 62 56" fill="none" aria-hidden>
      <path
        d="m2 45 16-25 5 7 8-15 8 14 5-7 16 26H2ZM13 45l10-18m16-1 10 19m-25 0 10-16 10 16M14 27l4 2 3-3m19-1 4 2 3-2"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M31 0l1.3 5.4L38 7l-5.7 1.3L31 14l-1.3-5.7L24 7l5.7-1.6zM13 9l1 3 3 1-3 1-1 3-1-3-3-1 3-1zm36-2 1 3 3 1-3 1-1 3-1-3-3-1 3-1z"
        fill="currentColor"
      />
      <path d="M14 50h34" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

export default function Page() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const light = useRef<HTMLButtonElement>(null),
    red = useRef<HTMLButtonElement>(null);
  const game = useRef<ReturnType<typeof explore> | null>(null);
  const [ready, setReady] = useState(false),
    [error, setError] = useState(false);
  const [booking, setBooking] = useState(false),
    [lit, setLit] = useState(true);
  const [sound, setSound] = useState(false),
    [full, setFull] = useState(false);
  const [canFull, setCanFull] = useState(false),
    [outside, setOutside] = useState(false);
  useEffect(() => {
    let closed = false;
    import("./scene/engine")
      .then(({ explore }) => {
        if (closed) return;
        game.current = explore({
          canvas: canvas.current!,
          lightBtn: light.current!,
          redBtn: red.current!,
          onLight: setLit,
          onOutside: setOutside,
          onReady: () => setReady(true),
        });
      })
      .catch((err) => {
        console.error(err);
        setError(true);
      });
    const fullscreen = () => setFull(!!document.fullscreenElement);
    setCanFull(!!document.fullscreenEnabled);
    document.addEventListener("fullscreenchange", fullscreen);
    return () => {
      closed = true;
      game.current?.dispose();
      game.current = null;
      document.removeEventListener("fullscreenchange", fullscreen);
    };
  }, []);
  useEffect(() => {
    game.current?.pause(booking);
  }, [booking, ready]);
  return (
    <main className="suite">
      <canvas
        className="room"
        ref={canvas}
        aria-label="Explore the Aurora Suite. Use WASD to walk and drag to look. L toggles lights, R presses the red button, Home resets your view."
      />
      <div className="vignette" />
      {!ready && (
        <div className="loading">
          <Crest />
          {error ? "This room needs WebGL 2. Enable graphics acceleration and reload." : "Aurora Suite"}
          {!error && <i />}
        </div>
      )}
      <header className="hud">
        <div className="identity">
          <Crest />
          <div>
            <h1>Aurora Suite</h1>
            <div className="meta">
              ROOM 63 <span /> {outside ? "BALCONY" : "NEW YEAR’S EVE"}
            </div>
          </div>
        </div>
        <nav>
          <button
            className="circle"
            aria-label={sound ? "Mute sound" : "Enable sound"}
            title={sound ? "Mute sound" : "Enable sound"}
            aria-pressed={sound}
            onClick={() => {
              game.current?.sound(!sound);
              setSound(!sound);
            }}
          >
            <Icon name={sound ? "sound" : "mute"} />
          </button>
          {canFull && (
            <button
              className="circle fullscreen"
              aria-label={full ? "Exit full screen" : "Full screen"}
              title={full ? "Exit full screen" : "Full screen"}
              onClick={() => {
                (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() =>
                  setCanFull(false),
                );
              }}
            >
              <Icon name={full ? "shrink" : "expand"} />
            </button>
          )}
          <button className="book" onClick={() => setBooking(true)}>
            <Icon name="calendar" size={18} /> Book a stay
          </button>
        </nav>
      </header>
      <button
        ref={light}
        className="point switch"
        aria-label={lit ? "Switch lights off" : "Switch lights on"}
        onClick={() => game.current?.toggleLight()}
      >
        <i />
        <span>
          {lit ? "Lights off" : "Lights on"} <kbd>L</kbd>
        </span>
      </button>
      <button ref={red} className="point red" aria-label="Press red button" onClick={() => game.current?.press()}>
        <i />
        <span>
          Press the button <kbd>R</kbd>
        </span>
      </button>
      {ready && (
        <div className="guide" aria-label="Room controls">
          <div>
            <span className="keys">
              {Array.from("WASD", (k) => (
                <kbd key={k}>{k}</kbd>
              ))}
            </span>{" "}
            Move
          </div>
          <div>
            <Icon name="mouse" size={19} /> Drag to look
          </div>
          <div>
            <Icon name="hand" size={18} /> Click to interact
          </div>
        </div>
      )}
      {booking && <Reservations onClose={() => setBooking(false)} />}
    </main>
  );
}
