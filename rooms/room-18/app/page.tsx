"use client";
import { useEffect, useRef, useState } from "react";
import type { start, Target } from "./scene/engine";
import { BookingDesk } from "./BookingDesk";
import { soundscape } from "./sound";
import { Icon, Manta } from "./icons";

export default function Page() {
  const audio = useRef<ReturnType<typeof soundscape> | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<ReturnType<typeof start> | null>(null);
  const [ready, setReady] = useState(false);
  const [moved, setMoved] = useState(false);
  const [sound, setSound] = useState(false);
  const [show, setShow] = useState(false);
  const [on, setOn] = useState(true);
  const [error, setError] = useState(false);
  const [hover, setHover] = useState<{ t: Target; x: number; y: number } | null>(null);
  const [dialog, setDialog] = useState<"book" | "help" | null>(null);
  const modal = useRef<HTMLDialogElement>(null);
  const trigger = useRef((t: Target) => {});
  trigger.current = (t) => {
    if (t === "light") {
      if (sound) audio.current?.click();
      engine.current?.light(!on);
      setOn(!on);
    } else if (!show) {
      if (sound) audio.current?.bloom();
      engine.current?.surprise();
      setShow(true);
    }
  };
  useEffect(() => {
    let disposed = false;
    import("./scene/engine")
      .then(({ start }) => {
        if (disposed) return;
        engine.current = start(canvas.current!, {
          ready: () => setReady(true),
          moved: setMoved,
          showEnd: () => setShow(false),
          trigger: (t) => trigger.current(t),
          hover: (t, x, y) => setHover(t ? { t, x, y } : null),
        });
      })
      .catch((err) => {
        console.error(err);
        setError(true);
      });
    return () => {
      disposed = true;
      engine.current?.dispose();
      audio.current?.dispose();
    };
  }, []);
  useEffect(() => {
    engine.current?.pause(!!dialog);
    if (dialog) modal.current?.showModal();
    else modal.current?.close();
  }, [dialog, ready]);

  return (
    <main>
      <canvas
        ref={canvas}
        aria-label="Explore The Manta Suite. Drag to look, use WASD to walk, L for lights and R for the red button."
      />
      {!ready && (
        <div className="loader">
          <Manta />
          {error ? "This room needs WebGL 2. Please enable hardware acceleration." : "Descending to the reef"}
        </div>
      )}
      <div className="shade" />
      <header>
        <div className="brand">
          <Manta />
          <div>
            <div className="eyebrow">
              Room 18 <i />
            </div>
            <h1>The Manta Suite</h1>
          </div>
        </div>
        <nav>
          <button
            className="round glass"
            title={sound ? "Mute sound" : "Enable sound"}
            aria-label={sound ? "Mute sound" : "Enable sound"}
            onClick={() => {
              audio.current ??= soundscape();
              audio.current.enabled(!sound);
              setSound(!sound);
            }}
          >
            <Icon name={sound ? "sound" : "mute"} />
          </button>
          <button
            className="round glass"
            title="Room controls"
            aria-label="Room controls"
            onClick={() => setDialog("help")}
          >
            <Icon name="help" size={21} />
          </button>
          <button className="reserve" onClick={() => setDialog("book")}>
            <Icon name="calendar" size={19} />
            Book a stay
          </button>
        </nav>
      </header>
      {ready && (
        <footer>
          {moved && (
            <button className="glass reset" onClick={() => engine.current?.reset()}>
              <Icon name="reset" size={17} />
              Reset view
            </button>
          )}
          <div className="guide glass">
            <span>
              <span className="keys">
                {"WASD".split("").map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </span>
              Move
            </span>
            <span>
              <Icon name="mouse" size={18} />
              Drag to look
            </span>
            <span>
              <Icon name="pointer" size={18} />
              Click to interact
            </span>
          </div>
        </footer>
      )}
      {hover && (
        <div
          className="tooltip glass"
          style={{
            left: Math.min(window.innerWidth - 85, Math.max(85, hover.x)),
            top: Math.max(60, hover.y),
          }}
        >
          {hover.t === "light"
            ? `Turn lights ${on ? "off" : "on"}`
            : show
              ? "In progress…"
              : "Press red button"}
        </div>
      )}
      <dialog
        className={dialog === "book" ? "booking" : ""}
        aria-label={dialog === "book" ? "Reservations" : "Room controls"}
        ref={modal}
        onCancel={() => setDialog(null)}
        onClick={(e) => {
          if (e.target === modal.current) setDialog(null);
        }}
      >
        <section>
          <button className="close round" aria-label="Close" onClick={() => setDialog(null)}>
            <Icon name="close" size={18} />
          </button>
          {dialog === "help" ? (
            <>
              <div className="eyebrow">Room 18</div>
              <h2>Room controls</h2>
              <p>Drag or use the arrow keys to look around. Walk with WASD or scroll to move.</p>
              <p>Use the console by the chair, choose an action below or press its shortcut.</p>
              <div className="shortcuts">
                <button
                  disabled={!ready}
                  onClick={() => {
                    setDialog(null);
                    trigger.current("light");
                  }}
                >
                  <Icon name="light" />
                  Turn lights {on ? "off" : "on"}
                  <kbd>L</kbd>
                </button>
                <button
                  disabled={!ready || show}
                  onClick={() => {
                    setDialog(null);
                    trigger.current("red");
                  }}
                >
                  <Icon name="push" />
                  {show ? "In progress…" : "Press red button"}
                  <kbd>R</kbd>
                </button>
                <button
                  disabled={!ready}
                  onClick={() => {
                    setDialog(null);
                    engine.current?.reset();
                  }}
                >
                  <Icon name="reset" />
                  Reset view<kbd>H</kbd>
                </button>
              </div>
            </>
          ) : dialog === "book" ? (
            <BookingDesk />
          ) : null}
        </section>
      </dialog>
    </main>
  );
}
