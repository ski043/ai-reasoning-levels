"use client";

import { useEffect, useRef, useState } from "react";
import { soundscape } from "./sound";
import Booking from "./Booking";
import type { initRoom } from "./scene/room";

function Emblem() {
  return (
    <svg
      width="62"
      height="54"
      viewBox="0 0 76 62"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M38 43C29 33 31 24 4 11Q20 12 32 18Q35 14 34 9Q39 12 38 17Q38 12 42 9Q41 14 44 18Q56 12 72 11C45 24 47 33 38 43ZM38 43C36 50 42 51 37 59" />
      <path d="M5 11Q30 20 38 34Q46 20 71 11M23 16L38 26L53 16M38 34V43M38 26V20" />
      <circle cx="38" cy="4" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  );
}

const glyphs = {
  sound: (
    <>
      <path d="M11 4 5.8 8.5H3v7h2.8L11 20zM15 8a5.5 5.5 0 0 1 0 8M18 4.5a10 10 0 0 1 0 15" />
    </>
  ),
  mute: <path d="M11 4 5.8 8.5H3v7h2.8L11 20zM16 9l6 6m-6 0 6-6" />,
  reset: (
    <>
      <path d="M4 5v5h5M4.4 9a8 8 0 1 1 1.9 8.6" />
    </>
  ),
  book: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M7.6 3v4M16.4 3v4M3 10h18M7.5 14h.1m4.4 0h.1m4.4 0h.1M7.5 17.6h.1m4.4 0h.1" />
    </>
  ),
  bulb: (
    <path d="M8.7 16.6c0-3.4-3.3-3.7-3.3-8a6.6 6.6 0 1 1 13.2 0c0 4.3-3.3 4.6-3.3 8zM9 19.3h6M10.8 22h2.4" />
  ),
  mouse: (
    <>
      <rect x="5.3" y="2" width="13.4" height="20" rx="6.7" />
      <path d="M12 6v4" />
    </>
  ),
  zoom: (
    <>
      <circle cx="10.3" cy="10.3" r="7.3" />
      <path d="m16 16 5 5M7.4 10.3h5.8M10.3 7.4v5.8" />
    </>
  ),
};
function Icon({ name }: { name: keyof typeof glyphs }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {glyphs[name]}
    </svg>
  );
}
export default function Page() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const room = useRef<ReturnType<typeof initRoom> | null>(null);
  const [booking, setBooking] = useState(false);
  const [seated, setSeated] = useState(false);
  const [lit, setLit] = useState(true);
  const audio = useRef<ReturnType<typeof soundscape> | null>(null);
  function toggleAudio() {
    if (!audio.current) audio.current = soundscape();
    audio.current.play(!sound);
    setSound(!sound);
  }
  const [sound, setSound] = useState(false);
  const [loading, setLoading] = useState<"loading" | "ready" | "error">("loading");
  const [bloom, setBloom] = useState(false);
  const timeout = useRef(0);
  const enabled = useRef(true);
  const open = useRef(false);
  function act(action: "light" | "red") {
    audio.current?.[action]();
    if (action === "light") {
      const value = !enabled.current;
      enabled.current = value;
      room.current?.setLights(value);
      setLit(value);
    } else {
      room.current?.press();
      setBloom(true);
      window.clearTimeout(timeout.current);
      timeout.current = window.setTimeout(() => setBloom(false), 16000);
    }
  }
  useEffect(() => {
    let disposed = false;
    import("./scene/room")
      .then(({ initRoom }) => {
        if (disposed) return;
        room.current = initRoom(canvas.current!, act, setSeated);
        room.current.pause(open.current);
        room.current.setLights(enabled.current);
        setLoading("ready");
      })
      .catch((e) => {
        console.error(e);
        setLoading("error");
      });
    return () => {
      disposed = true;
      room.current?.dispose();
      audio.current?.dispose();
      window.clearTimeout(timeout.current);
    };
  }, []);
  function show(value: boolean) {
    open.current = value;
    room.current?.pause(value);
    setBooking(value);
  }
  return (
    <main className="suite">
      <canvas
        ref={canvas}
        tabIndex={0}
        aria-label="Explore The Manta Suite. Drag to look, move with WASD, arrow keys to turn, scroll to zoom. L for lights, R for the red button, 0 to reset."
      />
      {loading !== "ready" && (
        <div className="loading">
          <Emblem />
          {loading === "loading" ? (
            <span>Descending to the reef</span>
          ) : (
            <p>Please enable WebGL 2 and reload to explore the room.</p>
          )}
        </div>
      )}
      <div className="vignette" />
      <header className="suite-top">
        <div className="identity">
          <Emblem />
          <div>
            <div className="smallcaps">Room 20</div>
            <h1>The Manta Suite</h1>
          </div>
        </div>
        <nav>
          <button
            className="circle"
            aria-label={sound ? "Mute ocean sounds" : "Enable ocean sounds"}
            data-tip={sound ? "Mute sounds" : "Ocean sounds"}
            aria-pressed={sound}
            onClick={toggleAudio}
          >
            <Icon name={sound ? "sound" : "mute"} />
          </button>
          <button className="book" onClick={() => show(true)}>
            <Icon name="book" /> Book a stay
          </button>
        </nav>
      </header>
      <footer className="suite-controls">
        <div className="directions">
          <span className="move">
            <kbd>W</kbd>
            <kbd>A</kbd>
            <kbd>S</kbd>
            <kbd>D</kbd>
            {seated ? "Stand up" : "Move"}
          </span>
          <span>
            <Icon name="mouse" />
            Drag to look
          </span>
          <span>
            <Icon name="zoom" />
            Scroll to zoom
          </span>
        </div>
        <nav>
          <button
            className="circle"
            aria-label="Reset view"
            data-tip="Reset view · 0"
            onClick={() => room.current?.reset()}
          >
            <Icon name="reset" />
          </button>
          <button
            className={"circle switch" + (lit ? " lit" : "")}
            aria-label="Light switch"
            aria-pressed={lit}
            data-tip={lit ? "Lights off · L" : "Lights on · L"}
            onClick={() => act("light")}
          >
            <Icon name="bulb" />
          </button>
          <button
            className={"circle red" + (bloom ? " active" : "")}
            aria-label="Press the red button"
            data-tip="Red button · R"
            onClick={() => act("red")}
          >
            <span />
          </button>
        </nav>
      </footer>
      {booking && <Booking onClose={() => show(false)} />}
    </main>
  );
}
