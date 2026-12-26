"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Engine } from "../scene/engine";
import type { Item } from "../scene/places";
import type { Markers, WalkEvents } from "../scene/walk";
import { Crest, Icon } from "./icons";
import { Desk } from "./desk";

type Panel = "desk" | "help" | "tea";
type Action = Parameters<WalkEvents["onAction"]>[0];

function Modal({
  children,
  close,
  label,
  kind,
}: {
  children: ReactNode;
  close: () => void;
  label: string;
  kind: Panel;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={"modal " + kind}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="panel">
        <button className="dismiss" onClick={close} aria-label="Close">
          <Icon name="close" size={19} />
        </button>
        {children}
      </div>
    </dialog>
  );
}

function Guide({ execute }: { execute: (key: Action | "home") => void }) {
  return (
    <div className="guide">
      <Crest size={40} />
      <p className="eyebrow">Suite 64</p>
      <h2>Exploring Tsukimi</h2>
      <p>
        Drag to look around. Use <strong>WASD</strong>, scroll, or click the floor to move. The left and right
        arrow keys turn you around.
      </p>
      <div className="guide-list">
        {(
          [
            ["map", "balcony", "Walk to the balcony or return", "B"],
            ["light", "bulb", "Toggle the room lights", "L"],
            ["tea", "tea", "Read the innkeeper’s note", "T"],
            ["button", "button", "Press the red button", "R"],
            ["sound", "speaker", "Toggle sound", "M"],
            ["desk", "key", "Open the reservation desk", "K"],
            ["home", "home", "Return to the entrance", "Home"],
          ] as const
        ).map(([key, icon, label, command]) => (
          <button key={key} onClick={() => execute(key)}>
            <Icon name={icon} size={19} />
            {label}
            <kbd>{command}</kbd>
          </button>
        ))}
      </div>
      <p className="small-print">
        Click objects to interact, or face one and press E. Press Esc to close a panel.
      </p>
    </div>
  );
}

export default function Page() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const markers = useRef<Markers>({ button: null, light: null, phone: null, tea: null });
  const engine = useRef<Engine | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [outside, setOutside] = useState(false);
  const [moved, setMoved] = useState(false);
  const [lamp, setLamp] = useState(true);
  const [sound, setSound] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [notice, setNotice] = useState("");
  const timer = useRef(0);
  const [midnight, setMidnight] = useState(false);
  const active = useRef<(key: Action | "home") => void>(() => {});
  const showNotice = (message: string) => {
    clearTimeout(timer.current);
    setNotice(message);
    timer.current = window.setTimeout(() => setNotice(""), 1900);
  };
  const action = (key: Action | "home") => {
    const service = engine.current;
    if (key === "desk" || key === "phone") {
      setPanel("desk");
      return;
    }
    if (key === "help" || key === "tea") {
      setPanel(key);
      return;
    }
    if (key === "sound") {
      try {
        service?.sound(!sound);
        setSound(!sound);
        showNotice(sound ? "Sound off" : "Sound on");
      } catch {
        showNotice("Audio is unavailable in this browser.");
      }
      return;
    }
    if (key === "map") service?.travel();
    if (key === "home") service?.travel(false);
    if (key === "light") {
      service?.lamp(!lamp);
      setLamp(!lamp);
      showNotice(lamp ? "Lights off" : "Lights on");
    }
    if (key === "button") service?.press();
  };
  active.current = action;
  useEffect(() => {
    let stale = false;
    function failed(err: unknown) {
      console.error(err);
      if (!stale) setError(true);
    }
    import("../scene/engine")
      .then(({ launch }) => {
        if (stale || !canvas.current) return;
        engine.current = launch(
          canvas.current,
          {
            onOutside: setOutside,
            onMidnight: setMidnight,
            onAction: (key) => active.current(key),
            onMove: () => setMoved(true),
            markers: markers.current,
          },
          () => setReady(true),
          failed
        );
      })
      .catch(failed);
    return () => {
      stale = true;
      engine.current?.dispose();
      engine.current = null;
      clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => engine.current?.pause(!!panel), [panel, ready]);

  const items: Record<Item, string> = {
    light: lamp ? "Turn off lights" : "Turn on lights",
    button: "Press red button",
    phone: "Call the front desk",
    tea: "Read the tea note",
  };
  return (
    <main className={ready ? "hotel ready" : "hotel"}>
      <canvas ref={canvas} aria-label="Tsukimi, an interactive 3D mountain suite" tabIndex={0} />
      <div className="shade" />
      <div className="objects" inert={!ready}>
        {(Object.keys(items) as Item[]).map((id) => (
          <button
            key={id}
            ref={(el) => {
              markers.current[id] = el;
            }}
            className={"object " + id}
            aria-label={items[id]}
            onClick={() => action(id)}
          >
            <span>{items[id]}</span>
          </button>
        ))}
      </div>
      <header className="mast" inert={!ready}>
        <div className="brand">
          <Crest />
          <div>
            <h1>Tsukimi</h1>
            <p>Suite 64</p>
          </div>
        </div>
        <nav aria-label="Room controls">
          <button
            className="glass circle"
            aria-label={sound ? "Mute sound" : "Enable sound"}
            aria-pressed={sound}
            title={sound ? "Mute sound (M)" : "Enable sound (M)"}
            onClick={() => action("sound")}
          >
            <Icon name={sound ? "speaker" : "mute"} size={20} />
          </button>
          <button
            className="glass circle"
            aria-label="Exploration guide"
            title="Exploration guide"
            onClick={() => action("help")}
          >
            <Icon name="help" size={21} />
          </button>
          <button className="book" onClick={() => action("desk")}>
            <Icon name="calendar" size={18} />
            Book a stay
          </button>
        </nav>
      </header>
      <footer className="hud" inert={!ready}>
        <div className="time">
          <Icon name="moon" size={23} />
          <div>
            <span>
              {midnight ? "12:00" : "11:59"} <small>{midnight ? "AM" : "PM"}</small>
            </span>
            <p>{midnight ? "New Year’s Day" : "New Year’s Eve"}</p>
          </div>
        </div>
        <div className={"hint glass " + (moved ? "moved" : "")}>
          <span className="keys">
            <kbd>W</kbd>
            <kbd>A</kbd>
            <kbd>S</kbd>
            <kbd>D</kbd>
          </span>
          Move
          <i />
          <Icon name="drag" size={21} />
          Drag to look
          <i />
          <Icon name="cursor" size={17} />
          Interact
        </div>
        <button className="glass route" onClick={() => action("map")}>
          <Icon name={outside ? "home" : "balcony"} size={18} />
          {outside ? "Back inside" : "Balcony"}
          <Icon name={outside ? "back" : "northEast"} size={15} />
        </button>
      </footer>
      <div className={"notice" + (notice ? " shown" : "")} role="status">
        {notice}
      </div>
      {!ready && (
        <div className="loading" role="status">
          <Crest size={65} />
          <p>Tsukimi</p>
          {error ? (
            <>
              <span>WebGL could not open the room.</span>
              <button onClick={() => location.reload()}>Try again</button>
              <button onClick={() => action("desk")}>Book a stay</button>
            </>
          ) : (
            <div className="line" />
          )}
        </div>
      )}
      {panel && (
        <Modal
          label={
            panel === "desk"
              ? "Tsukimi reservations"
              : panel === "help"
                ? "Exploration guide"
                : "A New Year’s wish"
          }
          close={() => setPanel(null)}
          kind={panel}
        >
          {panel === "desk" ? (
            <Desk />
          ) : panel === "help" ? (
            <Guide
              execute={(key) => {
                setPanel(null);
                active.current(key);
              }}
            />
          ) : (
            <div className="letter">
              <Crest />
              <p className="eyebrow">A note with your tea</p>
              <h2>One last minute</h2>
              <p>
                There’s a story here that the first two wishes of the year turn into fish. On this night, they swim
                up from the lake to visit the moon.
              </p>
              <p>When you’re ready, press the red button beside your tea.</p>
              <p className="signature">Your innkeeper</p>
            </div>
          )}
        </Modal>
      )}
    </main>
  );
}
