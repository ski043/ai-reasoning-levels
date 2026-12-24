"use client";
import { useEffect, useRef, useState } from "react";
import type { explore } from "./room/explore";
import Desk from "./desk";

import { Icon, Crest } from "./icons";

export default function Home() {
  const canvas = useRef<HTMLCanvasElement>(null),
    button = useRef<HTMLButtonElement>(null),
    pull = useRef<HTMLButtonElement>(null);
  const engine = useRef<ReturnType<typeof explore> | null>(null);
  const [lit, setLit] = useState(true),
    [muted, setMuted] = useState(false),
    [desk, setDesk] = useState(false),
    [ready, setReady] = useState(false),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    import("./room/explore")
      .then(({ explore }) => {
        if (!alive) return;
        engine.current = explore(canvas.current!, button.current!, pull.current!, setLit);
        setReady(true);
      })
      .catch((e) => {
        console.error(e);
        setFailed(true);
      });
    return () => {
      alive = false;
      engine.current?.dispose();
      engine.current = null;
    };
  }, []);
  useEffect(() => engine.current?.pause(desk), [desk, ready]);
  return (
    <main>
      <canvas ref={canvas} aria-label="Explore the Aurora Suite using WASD and dragging or arrow keys." />
      <div className="shade" />
      {!ready && (
        <div className="loading">
          <Crest />
          {failed ? "Enable WebGL to explore the suite" : "Opening the suite…"}
        </div>
      )}
      <button aria-label="Press the red button" ref={button} className="spot surprise" hidden>
        <span>Press me</span>
      </button>
      <button
        aria-label={lit ? "Turn lights off" : "Turn lights on"}
        ref={pull}
        className="spot pull"
        hidden
      >
        <Icon name="light" />
        <span>Lights {lit ? "off" : "on"}</span>
      </button>
      <header>
        <div className="brand">
          <Crest />
          <div>
            <div className="eyebrow">Room 36</div>
            <h1>Aurora Suite</h1>
          </div>
        </div>
        <nav>
          <button
            className="round glass"
            aria-label={muted ? "Enable sound" : "Mute sound"}
            title={muted ? "Enable sound" : "Mute sound"}
            onClick={() => {
              engine.current?.mute(!muted);
              setMuted(!muted);
            }}
          >
            <Icon name={muted ? "mute" : "sound"} />
          </button>
          <button className="book" onClick={() => setDesk(true)}>
            <Icon name="calendar" />
            Book a stay
          </button>
        </nav>
      </header>
      <footer>
        <div className="guide glass">
          <div>
            <Icon name="mouse" />
            Drag to look
          </div>
          <i />
          <div>
            <b>
              {Array.from("WASD").map((k) => (
                <kbd key={k}>{k}</kbd>
              ))}
            </b>
            Move
          </div>
          <i />
          <button onClick={() => engine.current?.reset()} title="Reset view (R)">
            <Icon name="reset" />
            Reset view
          </button>
        </div>
      </footer>
      {desk && <Desk close={() => setDesk(false)} />}
    </main>
  );
}
