"use client";

import { useEffect, useRef, useState } from "react";
import type { Suite } from "@/scene/suite";
import Stay from "./Stay";

function Snowglobe() {
  return (
    <svg
      className="seal"
      aria-hidden
      viewBox="0 0 54 60"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d="M12 43a23 23 0 1 1 30 0ZM12 46h30l3 6H9zM7 55h40M27 17v23m-7-19 7 3 6-3m-16 7 10 4 9-4m-22 7 13 4 13-4" />
      <path
        fill="currentColor"
        strokeWidth=".6"
        d="m27 6 1.4 5.1 4.6 1.4-4.6 1.4L27 19l-1.4-5.1-4.6-1.4 4.6-1.4Z"
      />
      <path d="M11 23h4m-2-2v4m25-8h4m-2-2v4m-1 12h4m-2-2v4M18 13v1M9 30v1M34 24v1" />
    </svg>
  );
}
const icons = {
  calendar: "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM8 3v4m8-4v4M3 10h18M7 14h2m3 0h2m-7 3h2",
  on: "M14.5 19h-5M11 22h2M9 16.5v-.6c0-2.9-3-3.9-3-8a6 6 0 0 1 12 0c0 4.1-3 5.1-3 8v.6ZM1.5 8h1.6m17.8 0h1.6M3.2 2l1 1m15.6 0 1-1",
  off: "M14.5 19h-5M11 22h2M9 16.5v-.6c0-2.6-3-4-3-8a6 6 0 0 1 .4-2.1M9.6 2.5A6 6 0 0 1 18 8c0 1.8-.6 3.1-1.3 4.2M9 16.5h6L2 2m13 14.5 6 6",
  sound: "M3 9h4l5-4v14l-5-4H3zM15.6 8.7a4.6 4.6 0 0 1 0 6.6m2.9-9.5a8.7 8.7 0 0 1 0 12.4",
  mute: "M3 9h4l5-4v14l-5-4H3zM16 9.5l5 5m0-5-5 5",
  mouse: "M12 2a7 7 0 0 0-7 7v6a7 7 0 0 0 14 0V9a7 7 0 0 0-7-7ZM12 6v4",
  hand: "M7.5 10V5a1.5 1.5 0 1 1 3 0v8-2.8c0-2 3-1.9 3 0V13v-1.9c0-2 3-1.9 3 0V14v-1.9c0-2 3-1.9 3 0v4.3q0 3.2-2.7 5.1h-7Q8 20 6 17l-2.5-3.8c-1-1.6 1-3.2 2.4-1.8l1.6 1.8V10ZM3 8a6 6 0 0 1 11.8-1.8",
  reset: "M3 11a9 9 0 1 1 2 7m-2-7V4m0 7h7",
  expand: "M3 9V4h5m8 0h5v5m0 6v5h-5M8 20H3v-5",
  shrink: "M8 4v5H3m18 0h-5V4m0 16v-5h5M3 15h5v5",
};
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="21"
      height="21"
      aria-hidden
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      <path d={icons[name]} />
    </svg>
  );
}

export default function Page() {
  const stage = useRef<HTMLCanvasElement>(null),
    focus = useRef<HTMLButtonElement>(null);
  const suite = useRef<Suite | null>(null);
  const [ready, setReady] = useState(false),
    [failed, setFailed] = useState(false),
    [light, setLight] = useState(true),
    [sound, setSound] = useState(false),
    [full, setFull] = useState(false);
  const [fullscreenAllowed, setFullscreenAllowed] = useState(false);
  const [drawer, setDrawer] = useState(false),
    [moved, setMoved] = useState(false),
    [playing, setPlaying] = useState(false);
  useEffect(() => {
    let active = true;
    setFullscreenAllowed(document.fullscreenEnabled);
    const change = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", change);
    import("@/scene/suite")
      .then(({ build }) => {
        if (!active) return;
        suite.current = build(stage.current!, focus.current!, { setLight, setMoved, setPlaying });
        setReady(true);
      })
      .catch((e) => {
        console.error(e);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      document.removeEventListener("fullscreenchange", change);
      suite.current?.dispose();
      suite.current = null;
    };
  }, []);
  useEffect(() => {
    suite.current?.pause(drawer);
  }, [drawer, ready]);
  function fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }
  return (
    <main className="suite">
      <canvas
        ref={stage}
        aria-label="Explore the suite with W A S D or the arrow keys. Drag to look around."
      />
      <div className="vignette" />
      {!ready && (
        <div className="loading">
          <Snowglobe />
          {failed
            ? "This room needs WebGL 2. Enable hardware acceleration and reload."
            : "The Snowglobe Suite"}
        </div>
      )}
      <header className="suiteHeader">
        <div className="identity">
          <Snowglobe />
          <div>
            <div className="eyebrow">
              <span />
              Room 39
              <span />
            </div>
            <h1>The Snowglobe Suite</h1>
          </div>
        </div>
        <nav>
          <button
            className="round"
            disabled={!ready}
            title={sound ? "Mute sound" : "Turn on sound"}
            aria-label={sound ? "Mute sound" : "Turn on sound"}
            aria-pressed={sound}
            onClick={() => {
              suite.current?.sound(!sound);
              setSound(!sound);
            }}
          >
            <Icon name={sound ? "sound" : "mute"} />
          </button>
          <button
            className="round"
            disabled={!ready}
            title={light ? "Turn off lights" : "Turn on lights"}
            aria-label={light ? "Turn off lights" : "Turn on lights"}
            aria-pressed={light}
            onClick={() => suite.current?.switchLight()}
          >
            <Icon name={light ? "on" : "off"} />
          </button>
          <button className="reserve" onClick={() => setDrawer(true)}>
            <Icon name="calendar" />
            Book a stay
          </button>
        </nav>
      </header>
      <button
        className="press"
        disabled={playing}
        ref={focus}
        aria-label="Press the red button"
        onClick={() => suite.current?.press()}
      >
        <span>Press me</span>
      </button>
      <footer className={"guide" + (!ready || moved || playing ? " away" : "")}>
        <div className="walk">
          <span className="keys">
            {["W", "A", "S", "D"].map((k) => (
              <kbd key={k}>{k}</kbd>
            ))}
          </span>
          Move
        </div>
        <div>
          <Icon name="mouse" />
          Drag to look
        </div>
        <div>
          <Icon name="hand" />
          Click to interact
        </div>
      </footer>
      <aside className="tools">
        {moved && (
          <button
            className="round"
            onClick={() => suite.current?.reset()}
            aria-label="Reset view"
            title="Reset view"
          >
            <Icon name="reset" />
          </button>
        )}
        {fullscreenAllowed && (
          <button
            className="round fullscreen"
            aria-label={full ? "Exit fullscreen" : "Fullscreen"}
            title={full ? "Exit fullscreen" : "Fullscreen"}
            onClick={fullscreen}
          >
            <Icon name={full ? "shrink" : "expand"} />
          </button>
        )}
      </aside>
      {drawer && <Stay onClose={() => setDrawer(false)} />}
    </main>
  );
}
