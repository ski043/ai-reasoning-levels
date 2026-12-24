"use client";

import { useEffect, useRef, useState } from "react";
import type { explore } from "./scene/explore";
import { sound } from "./scene/sound";
import BookingPanel from "./BookingPanel";
import "./style.css";

import { Icon } from "./Icon";
export default function Page() {
  const canvas = useRef<HTMLCanvasElement>(null),
    world = useRef<ReturnType<typeof explore> | null>(null),
    audio = useRef<ReturnType<typeof sound> | null>(null);
  const [lights, setLights] = useState(true),
    [audible, setAudible] = useState(false),
    [ready, setReady] = useState(false),
    [show, setShow] = useState(false),
    [failed, setFailed] = useState(false);
  const on = useRef(true);
  function interact(index: number) {
    if (index === 0) {
      on.current = !on.current;
      world.current?.lights(on.current);
      audio.current?.click();
      setLights(on.current);
    } else {
      world.current?.surprise();
      audio.current?.bloom();
    }
  }
  useEffect(() => {
    let active = true;
    import("./scene/explore")
      .then(({ explore }) => {
        if (!active) return;
        world.current = explore(canvas.current!, interact);
        world.current.lights(on.current);
        setReady(true);
      })
      .catch((e) => {
        console.error(e);
        setFailed(true);
      });
    return () => {
      active = false;
      world.current?.destroy();
      audio.current?.stop();
    };
  }, []);
  function toggleSound() {
    if (audio.current) {
      audio.current.stop();
      audio.current = null;
    } else audio.current = sound();
    setAudible(!!audio.current);
  }

  return (
    <main>
      <canvas
        ref={canvas}
        aria-label="Explore Manta Suite. Drag to look around, use WASD to move, R to reset."
      />
      {!ready && (
        <div className="loading">
          {failed ? "The room needs WebGL 2 to open." : "Descending to the ocean floor…"}
        </div>
      )}
      <div className="shade" />
      <header>
        <div className="brand">
          <svg
            viewBox="0 0 68 52"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M34 44C34 17 10 27 2 7c11 8 17-3 27 5l-1-7c4 6 8 6 12 0l-1 7C49 4 55 15 66 7 58 27 34 17 34 44v5" />
            <path d="M13 14c11 2 15-3 21 12 6-15 10-10 21-12M34 14v2" />
          </svg>
          <div>
            <h1>Manta Suite</h1>
            <div className="location">
              ROOM 17 <i /> 3,800 M DEEP
            </div>
          </div>
        </div>
        <nav>
          <button
            className="glass round"
            title={audible ? "Mute sound" : "Enable sound"}
            aria-pressed={audible}
            onClick={toggleSound}
          >
            <Icon name={audible ? "sound" : "mute"} />
          </button>
          {ready && document.fullscreenEnabled && (
            <button
              className="glass round"
              title="Toggle fullscreen"
              onClick={() => {
                if (document.fullscreenElement) void document.exitFullscreen();
                else document.documentElement.requestFullscreen().catch(() => {});
              }}
            >
              <Icon name="full" />
            </button>
          )}
          <button className="book" onClick={() => setShow(true)}>
            <Icon name="calendar" />
            Book a stay
          </button>
        </nav>
      </header>
      <footer>
        <div className="help">
          <span className="keys">
            {"WASD".split("").map((key) => (
              <kbd key={key}>{key}</kbd>
            ))}
          </span>
          Move
          <span className="divider" />
          <Icon name="mouse" />
          Drag to look
        </div>
        <div className="controls">
          <button className="glass" onClick={() => interact(0)} aria-pressed={lights}>
            <Icon name="light" />
            Lights {lights ? "on" : "off"}
          </button>
          <button className="glass" onClick={() => interact(1)}>
            <i className="red" />
            Red button
          </button>
          <button className="glass round" title="Reset view (R)" onClick={() => world.current?.reset()}>
            <Icon name="reset" />
          </button>
        </div>
      </footer>
      {show && <BookingPanel close={() => setShow(false)} />}
    </main>
  );
}
