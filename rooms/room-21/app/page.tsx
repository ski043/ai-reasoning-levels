"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Action, Suite, SuiteState } from "./suite/scene";
import { Icon, Emblem, type IconName } from "./icons";
import { Help } from "./dialog";
import { Reservations } from "./reservations";

function Tool({
  icon,
  label,
  pressed,
  shortcut,
  action,
  waiting = false,
}: {
  icon: IconName | "red";
  label: string;
  pressed?: boolean;
  shortcut?: string;
  action: () => void;
  waiting?: boolean;
}) {
  return (
    <button
      className={"tool " + (icon === "red" ? "ruby " : "") + (waiting ? "playing" : "")}
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      onClick={action}
    >
      {icon === "red" ? <span className="plunger" /> : <Icon name={icon} size={21} />}
      <span aria-hidden="true" className="tooltip">
        {label}
        {shortcut && <kbd>{shortcut}</kbd>}
      </span>
    </button>
  );
}

export default function Page() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hint = useRef<HTMLDivElement>(null);
  const suite = useRef<Suite | null>(null);
  const [view, setView] = useState<"help" | "book" | null>(null);
  const [state, setState] = useState<SuiteState>({
    lights: true,
    sound: false,
    active: false,
    atWindow: false,
    seat: null,
  });
  const [full, setFull] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState("");
  const [expandable, setExpandable] = useState(false);
  const open = useCallback((v: "book" | "help" | null) => {
    suite.current?.pause(v !== null);
    setView(v);
  }, []);
  useEffect(() => {
    let active = true;
    const fullscreen = () => setFull(Boolean(document.fullscreenElement));
    setExpandable(document.fullscreenEnabled);
    document.addEventListener("fullscreenchange", fullscreen);
    import("./suite/scene")
      .then(({ createSuite }) => {
        if (!active || !canvas.current || !hint.current) return;
        return createSuite(canvas.current, hint.current, { open, change: setState, notify: setNotice });
      })
      .then((controller) => {
        if (!controller) return;
        if (!active) {
          controller.dispose();
          return;
        }
        suite.current = controller;
        controller.pause(!!document.querySelector("dialog[open]"));
        setReady(true);
      })
      .catch((error) => {
        if (active) {
          console.error("Could not open the 3D suite", error);
          setFailed(true);
        }
      });
    return () => {
      active = false;
      suite.current?.dispose();
      suite.current = null;
      document.removeEventListener("fullscreenchange", fullscreen);
    };
  }, [open]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 2800);
    return () => clearTimeout(timer);
  }, [notice]);
  const act = (key: Action) => {
    if (suite.current) suite.current.perform(key);
    else if (key === "book" || key === "help") open(key);
  };
  function expand() {
    const change = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    change.catch(() => setNotice("Fullscreen is unavailable here."));
  }

  return (
    <main className="suite">
      <canvas
        ref={canvas}
        tabIndex={0}
        aria-label="Aurelia Suite. Walk with W A S D, drag to look, or open the room guide for shortcuts."
      />
      <div className="vignette" />
      <div className={"arrival " + (ready ? "away" : "")} aria-hidden={ready}>
        <Emblem />
        {failed ? (
          <>
            <p>Couldn’t open the 3D room. Your browser needs WebGL 2.</p>
            <button onClick={() => location.reload()} className="retry">
              Try again
            </button>
          </>
        ) : (
          <span>Arriving at Aurelia</span>
        )}
      </div>
      <header className="top">
        <div className="brand">
          <Emblem />
          <div>
            <h1>Aurelia</h1>
            <p>Suite 21</p>
          </div>
        </div>
        <nav aria-label="Guest services">
          {ready && (
            <div className="sound glass">
              <Tool
                label={state.sound ? "Mute sound" : "Enable sound"}
                pressed={state.sound}
                icon={state.sound ? "sound" : "muted"}
                shortcut="M"
                action={() => act("sound")}
              />
            </div>
          )}
          <button className="reserve" onClick={() => act("book")}>
            <Icon name="calendar" size={19} />
            Book a stay
            <Icon name="diagonal" size={17} />
          </button>
        </nav>
      </header>
      {ready && (
        <footer className="bottom">
          {state.seat ? (
            <button type="button" className="stand glass" onClick={() => act("stand")}>
              Stand up <kbd>Esc</kbd>
            </button>
          ) : (
            <div className="instructions" aria-hidden="true">
              <span className="keys">
                {"WASD".split("").map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </span>
              <span>Move</span>
              <i />
              <Icon name="mouse" size={19} />
              <span>Drag to look</span>
            </div>
          )}
          <nav aria-label="Room controls" className="deck glass">
            <Tool
              icon={state.lights ? "light" : "dark"}
              pressed={state.lights}
              label={state.lights ? "Switch lights off" : "Switch lights on"}
              shortcut="L"
              action={() => act("lights")}
            />
            <Tool
              icon="red"
              label="Press red button"
              shortcut="R"
              waiting={state.active}
              action={() => act("surprise")}
            />
            <Tool
              icon="view"
              label={state.atWindow ? "Back to the suite" : "Visit the window"}
              pressed={state.atWindow}
              shortcut="V"
              action={() => act("window")}
            />
            <i />
            <Tool icon="reset" label="Reset view" shortcut="H" action={() => act("reset")} />
            {expandable && (
              <Tool
                icon={full ? "shrink" : "expand"}
                label={full ? "Exit fullscreen" : "Fullscreen"}
                action={expand}
              />
            )}
            <Tool icon="help" label="Room guide" shortcut="?" action={() => act("help")} />
          </nav>
        </footer>
      )}
      <div className="object-hint" ref={hint} hidden />
      <div className="announcer" aria-live="polite">
        {state.active ? "A bloom of moon jellyfish is passing by the window." : ""}
      </div>
      {notice && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
      {view === "help" && <Help onClose={() => open(null)} />}
      {view === "book" && <Reservations onClose={() => open(null)} />}
    </main>
  );
}
