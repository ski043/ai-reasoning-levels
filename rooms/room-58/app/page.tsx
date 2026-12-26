"use client";
import { useEffect, useRef, useState } from "react";
import type { createRoom } from "./scene";
import Booking from "./booking";
export default function Page() {
  const canvas = useRef<HTMLCanvasElement>(null),
    room = useRef<ReturnType<typeof createRoom> | null>(null);
  const [on, setOn] = useState(true),
    [open, setOpen] = useState(false),
    [party, setParty] = useState(false);
  const timer = useRef(0);
  function act(action: string) {
    if (action === "light") setOn((v) => !v);
    else {
      room.current?.party();
      setParty(true);
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setParty(false), 6800);
    }
  }
  useEffect(() => {
    let live = true;
    import("./scene").then((m) => {
      if (live) room.current = m.createRoom(canvas.current!, act);
    });
    return () => {
      live = false;
      room.current?.dispose();
      clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => room.current?.light(on), [on]);
  useEffect(() => room.current?.pause(open), [open]);
  return (
    <main>
      <canvas ref={canvas} />
      <header>
        <div className="brand">
          <svg
            width="46"
            height="54"
            viewBox="0 0 46 54"
            fill="none"
            stroke="currentColor"
          >
            <path d="M2 51V24a21 21 0 0 1 42 0v27zM6 51V24a17 17 0 0 1 34 0v27M2 45h42M2 48h42" />
            <path
              fill="currentColor"
              d="M22 17a11 11 0 1 0 12 16Q16 36 22 17M30 16l1 5 4 1-4 1-1 5-1-5-4-1 4-1z"
            />
          </svg>
          <div>
            Moonrise<small>SUITE Nº 58</small>
          </div>
        </div>
        <nav>
          <button
            className="icon"
            title="Light switch"
            aria-label="Light switch"
            aria-pressed={on}
            onClick={() => act("light")}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              stroke="currentColor"
              fill={on ? "currentColor" : "none"}
              strokeWidth="1.5"
            >
              <circle cx="12" cy="12" r="4" />
              {Array.from({ length: 8 }, (_, i) => (
                <path
                  key={i}
                  transform={"rotate(" + i * 45 + " 12 12)"}
                  d="M12 2v3"
                />
              ))}
            </svg>
          </button>
          <button className="primary" onClick={() => setOpen(true)}>
            Book a stay <span>↗</span>
          </button>
        </nav>
      </header>
      {party && <h1>Happy New Year!</h1>}
      <footer>
        <div>
          <kbd>W</kbd>
          <kbd>A</kbd>
          <kbd>S</kbd>
          <kbd>D</kbd> Walk <b />{" "}
          <svg
            width="16"
            height="21"
            viewBox="0 0 16 21"
            stroke="currentColor"
            fill="none"
          >
            <rect x="1" y="1" width="14" height="19" rx="7" />
            <path d="M8 4v5" />
          </svg>{" "}
          Drag to look
        </div>
        <button onClick={() => act("red")}>
          <i />
          Press red button
        </button>
      </footer>
      {open && <Booking close={() => setOpen(false)} />}
    </main>
  );
}
