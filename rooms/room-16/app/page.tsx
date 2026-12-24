"use client";
import { useEffect, useRef, useState } from "react";
import { room } from "./room";
import BookingPanel from "./panel";
import "./style.css";

const paths = {
  lamp: "M9 18h6M10 21h4M9 15C9 12 5 12 5 8a7 7 0 1 1 14 0c0 4-4 4-4 7Z",
  audio: "M2 10v4h4l5 4V6L6 10Zm13-2q4 4 0 8m3-11q7 7 0 14",
  mute: "M2 10v4h4l5 4V6L6 10Zm13 0 6 6m0-6-6 6",
  reset: "M4 10a8 8 0 1 1 1 7M4 4v6h6",
  calendar: "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16m-12 5h2m4 0h2",
  mouse: "M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0ZM12 6v4",
};
function Icon({ name }: { name: keyof typeof paths }) {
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
    >
      <path d={paths[name]} />
    </svg>
  );
}
export default function Page() {
  const view = useRef<HTMLDivElement>(null),
    controls = useRef({ light: true, flash: -100000, reset: 0, paused: false });
  const [open, setOpen] = useState(false),
    [light, setLight] = useState(true),
    [sound, setSound] = useState(false),
    [ready, setReady] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  useEffect(() => {
    let active = true,
      dispose: (() => void) | undefined;
    import("./scene").then(({ mount }) => {
      if (active) {
        dispose = mount(view.current!, controls.current);
        setReady(true);
      }
    });
    return () => {
      active = false;
      dispose?.();
      audio.current?.close();
    };
  }, []);
  function toggleSound() {
    if (!audio.current) {
      const ctx = (audio.current = new AudioContext());
      for (const f of [55, 82.41, 110.35, 164.81, 220]) {
        const osc = ctx.createOscillator(),
          gain = ctx.createGain(),
          mod = ctx.createOscillator(),
          depth = ctx.createGain();
        osc.frequency.value = f;
        gain.gain.value = 0.027;
        mod.frequency.value = f * 0.00063;
        depth.gain.value = 0.021;
        mod.connect(depth).connect(gain.gain);
        osc.connect(gain).connect(ctx.destination);
        osc.start();
        mod.start();
      }
    }
    if (sound) audio.current.suspend();
    else audio.current.resume();
    setSound(!sound);
  }
  function surprise() {
    controls.current.reset++;
    controls.current.flash = performance.now();
    const ctx = audio.current;
    if (sound && ctx)
      [440, 659.25, 880, 987.77, 1318.51, 1760].forEach((f, i) => {
        const osc = ctx.createOscillator(),
          g = ctx.createGain(),
          t = ctx.currentTime + i * 0.38;
        osc.frequency.value = f;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.045, t + 0.15);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 3);
        osc.connect(g).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 3);
      });
  }
  return (
    <main>
      <div className="view" ref={view} />
      <div className="vignette" />
      <header>
        <div className="brand">
          <svg
            width="64"
            height="49"
            viewBox="0 0 80 60"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="M40 52Q39 32 29 31Q17 29 4 8Q22 11 31 17L35 12Q40 17 45 12L49 17Q58 11 76 8Q63 29 51 31Q41 32 40 52Z" />
            <path d="M8 10Q34 21 40 36Q46 21 72 10M40 19v9" />
          </svg>
          <div>
            <small>ROOM 16</small>
            <h1>{room.name}</h1>
          </div>
        </div>
        <button
          className="book"
          onClick={() => {
            controls.current.paused = true;
            setOpen(true);
          }}
        >
          <Icon name="calendar" />
          Book a stay
        </button>
      </header>
      {!ready && <div className="loading">Descending…</div>}
      <footer>
        <div className="tips">
          <span>
            <kbd>W</kbd>
            <kbd>A</kbd>
            <kbd>S</kbd>
            <kbd>D</kbd> Move
          </span>
          <span>
            <Icon name="mouse" /> Drag to look
          </span>
        </div>
        <div className="dock">
          <button
            title={light ? "Turn lights off" : "Turn lights on"}
            aria-pressed={light}
            onClick={() => {
              controls.current.light = !light;
              setLight(!light);
            }}
          >
            <Icon name="lamp" />
          </button>
          <button
            title={sound ? "Mute sound" : "Play ambience"}
            aria-pressed={sound}
            onClick={toggleSound}
          >
            <Icon name={sound ? "audio" : "mute"} />
          </button>
          <button title="Reset view" onClick={() => controls.current.reset++}>
            <Icon name="reset" />
          </button>
          <i />
          <button title="Press the red button" onClick={surprise}>
            <b />
          </button>
        </div>
        <div className="depth">
          <svg
            width="28"
            height="18"
            viewBox="0 0 28 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
          >
            <path d="M1 6q3-4 7 0t7 0 7 0 6 0M1 12q3-4 7 0t7 0 7 0 6 0" />
          </svg>{" "}
          1,640 M BELOW
        </div>
      </footer>
      {open && (
        <BookingPanel
          close={() => {
            controls.current.paused = false;
            setOpen(false);
          }}
        />
      )}
    </main>
  );
}
