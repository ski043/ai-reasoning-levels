"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { createView, Command } from "./scene/view";
import { Emblem, Icon } from "./icons";
import { BookingDesk } from "./booking";
import { Soundscape } from "./sound";

export default function Page() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<ReturnType<typeof createView> | null>(null);
  const track = useRef<Soundscape | null>(null);
  const [booking, book] = useState(false);
  const [lit, light] = useState(true);
  const [audible, sound] = useState(false);
  const [help, guide] = useState(false);
  const [ready, setReady] = useState(false);
  const [fail, setFail] = useState(false);
  const [tooltip, setTooltip] = useState("");
  const act = useCallback((action: Command) => {
    if (!view.current) return;
    if (action === "lights") light((prev) => !prev);
    if (action === "sound") {
      track.current ??= new Soundscape();
      sound(track.current.toggle());
    }
    if (!view.current.command(action)) return;
    if (action !== "sound") track.current?.play(action);
    guide(false);
  }, []);
  useEffect(() => {
    let active = true;
    import("./scene/view")
      .then(({ createView }) => {
        if (!active) return;
        view.current = createView(canvas.current!, act, setTooltip);
        setReady(true);
      })
      .catch((error) => {
        console.error(error);
        setFail(true);
      });
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") guide(false);
    };
    window.addEventListener("keydown", close);
    return () => {
      active = false;
      view.current?.dispose();
      track.current?.dispose();
      window.removeEventListener("keydown", close);
    };
  }, [act]);
  useEffect(() => {
    view.current?.pause(booking);
  }, [booking, ready]);

  return (
    <main>
      <canvas
        ref={canvas}
        tabIndex={0}
        aria-label="Explore Suite 38. Drag to look, use WASD or arrows to move. L switches the lights. B presses the red button. R resets the view."
        onPointerDown={() => guide(false)}
      />
      {!ready && (
        <div className="loading">
          <Emblem />
          {fail ? (
            <p>The room needs WebGL 2. Enable graphics acceleration and reload to explore.</p>
          ) : (
            <span>Preparing your suite</span>
          )}
        </div>
      )}
      <div className="shade" />
      <header className="mast">
        <div className="brand">
          <Emblem />
          <div>
            <h1>Northstar Express</h1>
            <div className="byline">
              Sleeper Suite <i /> No. 38
            </div>
          </div>
        </div>
        <div className="actions">
          <button
            className="round"
            title={audible ? "Mute sound (M)" : "Turn on sound (M)"}
            aria-label={audible ? "Mute sound" : "Turn on sound"}
            aria-pressed={audible}
            onClick={() => act("sound")}
          >
            <Icon name={audible ? "audio" : "mute"} />
          </button>
          <button
            className="reserve"
            onClick={() => {
              book(true);
              guide(false);
            }}
          >
            <Icon name="calendar" size={19} />
            Book a stay
          </button>
        </div>
      </header>
      <div className="hud">
        <div className="instructions">
          <span>
            <Icon name="mouse" size={21} />
            Drag to look
          </span>
          <i />
          <span>
            <b>
              {["W", "A", "S", "D"].map((k) => (
                <kbd key={k}>{k}</kbd>
              ))}
            </b>
            Move
          </span>
        </div>
        {tooltip && !help && <div className="tip">{tooltip}</div>}
        <div className="tools">
          <button className="reset" onClick={() => act("reset")} title="Reset view (R)">
            <Icon name="reset" size={17} />
            Reset view
          </button>
          <button
            className="info"
            aria-label="Room controls"
            onClick={() => guide((v) => !v)}
            aria-expanded={help}
          >
            <Icon name={help ? "close" : "help"} size={23} />
          </button>
        </div>
      </div>
      {help && (
        <div className="guide">
          <h2>Room controls</h2>
          <p>Drag to look around. Walk with WASD or the arrow keys, or scroll to move closer.</p>
          <button onClick={() => act("lights")}>
            <Icon name="bulb" />
            Turn lights {lit ? "off" : "on"}
            <kbd>L</kbd>
          </button>
          <button onClick={() => act("surprise")}>
            <Icon name="button" />
            Press the red button<kbd>B</kbd>
          </button>
          <button onClick={() => act("sound")}>
            <Icon name={audible ? "audio" : "mute"} />
            {audible ? "Mute sound" : "Turn on sound"}
            <kbd>M</kbd>
          </button>
          <button onClick={() => act("reset")}>
            <Icon name="reset" />
            Reset view<kbd>R</kbd>
          </button>
        </div>
      )}
      {booking && <BookingDesk close={() => book(false)} />}
    </main>
  );
}
