"use client";
import { useEffect, useRef, useState } from "react";
import { Icon, Shell } from "./icons";
import type { Controls, Action } from "./room/game";
import Reservations from "./reservations";

export default function Page() {
  const host = useRef<HTMLDivElement>(null);
  const game = useRef<Controls | null>(null);
  const pins = useRef({} as Record<Action, HTMLButtonElement>);
  const day = useRef<HTMLSpanElement>(null);
  const clock = useRef<HTMLTimeElement>(null);
  const [ready, setReady] = useState(false);
  const [sound, setSound] = useState(false);
  const [light, setLight] = useState(true);
  const [deck, setDeck] = useState(false);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    import("./room/game")
      .then(({ explore }) => {
        if (!active) return;
        game.current = explore({
          host: host.current!,
          points: pins.current,
          onLight: setLight,
          onDeck: setDeck,
          onSound: setSound,
          clock: clock.current!,
          day: day.current!,
        });
        setReady(true);
      })
      .catch((e) => {
        console.error(e);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      game.current?.dispose();
      game.current = null;
    };
  }, []);
  useEffect(() => game.current?.pause(open), [open, ready]);

  const labels = {
    music: sound ? "Stop gramophone" : "Play gramophone",
    switch: light ? "Lights off" : "Lights on",
    button: "Red button",
    balcony: deck ? "Back inside" : "Step outside",
  };
  return (
    <main>
      <div className="scene" ref={host} />
      <div className="vignette" />
      {!ready && (
        <div className="loading">
          <Shell />
          <h1>The Blue Hour</h1>
          <p>
            {failed
              ? "This room needs WebGL 2. Please enable hardware acceleration."
              : "Descending to 42 metres"}
          </p>
        </div>
      )}
      <div className="overlay">
        <header>
          <div className="brand">
            <Shell />
            <div>
              <h1>The Blue Hour</h1>
              <span>
                Suite 62 <i /> 42 m below
              </span>
            </div>
          </div>
          <div className="buttons">
            <button
              className="audio"
              aria-label={sound ? "Mute sound" : "Turn on sound"}
              title={sound ? "Mute sound" : "Turn on sound"}
              aria-pressed={sound}
              disabled={!ready}
              onClick={() => {
                game.current?.sound(!sound);
                setSound(!sound);
              }}
            >
              <Icon name={sound ? "sound" : "silent"} size={21} />
            </button>
            <button className="book" onClick={() => setOpen(true)}>
              <Icon name="calendar" size={17} />
              Book a stay
            </button>
          </div>
        </header>
        <div className="markers" style={{ visibility: ready ? "visible" : "hidden" }}>
          {(["switch", "button", "balcony", "music"] as const).map((id) => (
            <button
              key={id}
              className={"marker " + id + (id === "balcony" && deck ? " return" : "")}
              ref={(el) => {
                if (el) pins.current[id] = el;
              }}
              onClick={() => game.current?.act(id)}
              aria-label={labels[id]}
            >
              <Icon
                name={
                  id === "music"
                    ? "sound"
                    : id === "switch"
                      ? "lamp"
                      : id === "button"
                        ? "spark"
                        : deck
                          ? "back"
                          : "walk"
                }
                size={id === "balcony" ? 19 : 16}
              />
              <span>{labels[id]}</span>
            </button>
          ))}
        </div>
        <footer>
          <div className="hints">
            <div>
              <span className="keys">
                {"WASD".split("").map((k) => (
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
              <Icon name="click" />
              Click to interact
            </div>
          </div>
          <div className="date">
            <span ref={day}>31 Dec</span>
            <b />
            <time ref={clock}>23:58:00</time>
          </div>
        </footer>
      </div>
      {open && <Reservations onClose={() => setOpen(false)} />}
    </main>
  );
}
