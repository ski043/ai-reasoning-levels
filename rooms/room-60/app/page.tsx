"use client";

import { useState, useEffect, useRef } from "react";
import type { start } from "./scene/start";
import { music } from "./music";
import Reservations from "./reservations";

const drawings = {
  sound: (
    <>
      <path d="M3 10v4h4l5 4V6l-5 4H3Z" />
      <path d="M16 8q4 4 0 8m3-11q7 7 0 14" />
    </>
  ),
  muted: <path d="M3 10v4h4l5 4V6l-5 4H3Z M16 10l5 5m0-5-5 5" />,
  key: (
    <>
      <circle cx="7.8" cy="8" r="4.8" />
      <path d="m11.3 11.5 9.2 9.2m-2.4-2.4 2.5-2.5M15.5 16l1.8-1.8" />
    </>
  ),
  light: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2.3 2.3m11.4 11.4L20 20M4 20l2.3-2.3M17.7 6.3 20 4" />
    </>
  ),
  star: <path d="M10 3q0 10-8 10 8 0 8 9 0-9 8-9-8 0-8-10ZM18 2v6m-3-3h6" />,
  mouse: (
    <>
      <rect x="5" y="2" width="14" height="20" rx="7" />
      <path d="M12 6v4" />
    </>
  ),
  walk: <path d="M3 10l4-4 4 4M7 6v12m6-4 4 4 4-4m-4 4V6" />,
  home: <path d="M3 11 12 3l9 8m-2-1v10h-5v-6h-4v6H5V10" />,
  close: <path d="M5 5l14 14M5 19 19 5" />,
};
function Icon({ name }: { name: keyof typeof drawings }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {drawings[name]}
    </svg>
  );
}
function Crest() {
  return (
    <svg
      width="49"
      height="49"
      viewBox="0 0 54 54"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.65"
      aria-hidden
    >
      <circle cx="27" cy="27" r="24.8" />
      <circle cx="27" cy="27" r="21.5" strokeWidth=".8" />
      <path d="M6 30q9-1 17-12l9 11 5-5 10 9M8 33q8 0 16-11m-11 12q6-1 12-9m-14 12h32m-27 4h22m-18 3h14" />
      <circle cx="33" cy="16" r="5" fill="currentColor" stroke="none" />
    </svg>
  );
}

export default function Page() {
  const canvas = useRef<HTMLCanvasElement>(null),
    light = useRef<HTMLButtonElement>(null),
    button = useRef<HTMLButtonElement>(null);
  const player = useRef<ReturnType<typeof music> | null>(null);
  const engine = useRef<ReturnType<typeof start> | null>(null);
  const [open, setOpen] = useState(false),
    [ready, setReady] = useState(false),
    [lights, setLights] = useState(true);
  const [sound, setSound] = useState(false),
    [show, setShow] = useState(false),
    [outside, setOutside] = useState(false);
  useEffect(() => {
    let active = true;
    import("./scene/start").then(({ start }) => {
      if (!active) return;
      engine.current = start(canvas.current!, [light.current!, button.current!], (name, value) => {
        if (name === "light") {
          setLights(value);
          player.current?.toggle();
        }
        if (name === "show") {
          setShow(value);
          if (value) player.current?.celebrate();
        }
        if (name === "balcony") setOutside(value);
      });
      setReady(true);
    });
    return () => {
      active = false;
      player.current?.stop();
      engine.current?.dispose();
    };
  }, []);
  useEffect(() => {
    engine.current?.pause(open);
  }, [open, ready]);
  return (
    <main>
      <canvas ref={canvas} aria-label="Explore the Tsukimi Suite" />
      <div className="vignette" />
      {!ready && (
        <div className="loading">
          <Crest />
          Tsukimi Suite
        </div>
      )}
      <div className="hud" hidden={open}>
        <header>
          <div className="brand">
            <Crest />
            <div>
              <h1>Tsukimi Suite</h1>
              <div className="small">
                {outside ? "Private balcony" : "Room 60"} <em>✦</em> {show ? "Jan 1" : "Dec 31"}{" "}
                <span>·</span> {show ? "12:00 AM" : "11:58 PM"}
              </div>
            </div>
          </div>
          <nav>
            <button
              className="round"
              aria-label={sound ? "Mute sound" : "Enable sound"}
              title={sound ? "Mute sound" : "Enable sound"}
              onClick={() => {
                if (sound) {
                  player.current?.stop();
                  player.current = null;
                } else player.current = music();
                setSound(!sound);
              }}
            >
              <Icon name={sound ? "sound" : "muted"} />
            </button>
            <button className="book" onClick={() => setOpen(true)}>
              <Icon name="key" />
              Book a stay
            </button>
          </nav>
        </header>
        <button
          ref={light}
          className="spot"
          onClick={() => engine.current?.act(0)}
          aria-label="Light switch"
          aria-pressed={lights}
        >
          <Icon name="light" />
          <span>{lights ? "Lights off" : "Lights on"} · L</span>
        </button>
        <button
          ref={button}
          className="spot"
          onClick={() => engine.current?.act(1)}
          aria-label="Press red button"
        >
          <Icon name="star" />
          <span>Red button · R</span>
        </button>
        {show && (
          <div className="wish">
            <div className="small">✦　 A wish for the new year　 ✦</div>Happy New Year
          </div>
        )}
        {!show && (
          <footer>
            <div className="help">
              <div>
                {"WASD".split("").map((s) => (
                  <kbd key={s}>{s}</kbd>
                ))}
                <span>Move</span>
              </div>
              <i />
              <div>
                <Icon name="mouse" />
                <span>Drag to look</span>
              </div>
              <i />
              <div>
                <span className="ring" />
                <span>Click to interact</span>
              </div>
            </div>
            <button
              className="round reset"
              aria-label="Reset view"
              title="Reset view · H"
              onClick={() => engine.current?.homeView()}
            >
              <Icon name="home" />
            </button>
          </footer>
        )}
      </div>
      {open && <Reservations close={() => setOpen(false)} />}
    </main>
  );
}
