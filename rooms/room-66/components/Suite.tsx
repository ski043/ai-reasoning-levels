"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { addDays, api, money, today } from "@/lib/client";
import type { World, WorldState } from "@/world/world";
import { GuestBook } from "./GuestBook";

interface RoomInfo {
  name: string;
  description: string;
  pricePerNight: number;
}
type Stage = "loading" | "ready" | "inside" | "failed";

const START: WorldState = { lamps: true, outside: false, scope: false, resting: false, awake: false, music: true };

export function Suite({ room }: { room: RoomInfo }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const world = useRef<World | null>(null);
  const bookButton = useRef<HTMLButtonElement>(null);
  const [stage, setStage] = useState<Stage>("loading");
  const [progress, setProgress] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const [said, setSaid] = useState<{ text: string; id: number } | null>(null);
  const [state, setState] = useState(START);
  const [book, setBook] = useState(false);
  const [muted, setMuted] = useState(false);

  const refreshKeys = useCallback(async () => {
    const from = today();
    const nights = await api.availability(from, addDays(from, 14)).catch(() => null);
    if (nights) world.current?.setNights(nights);
  }, []);

  useEffect(() => {
    let gone = false;
    let made: World | null = null;
    import("@/world/world")
      .then(async ({ World }) => {
        if (gone || !canvas.current) return;
        made = new World(canvas.current, {
          onProgress: setProgress,
          onHover: setHover,
          onSay: (text) => setSaid({ text, id: Date.now() }),
          onGuestBook: () => setBook(true),
          onState: setState,
        });
        world.current = made;
        // Handle for debugging and for the browser tests.
        (window as unknown as { suite: World }).suite = made;
        await made.load();
        if (gone) return;
        await refreshKeys();
        setStage("ready");
      })
      .catch((error) => {
        console.error(error);
        if (!gone) setStage("failed");
      });
    const timer = setInterval(refreshKeys, 20_000);
    return () => {
      gone = true;
      clearInterval(timer);
      made?.dispose();
      world.current = null;
    };
  }, [refreshKeys]);

  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), 5200);
    return () => clearTimeout(t);
  }, [said]);

  const enter = () => {
    world.current?.enter();
    setStage("inside");
  };
  const closeBook = useCallback(() => {
    setBook(false);
    world.current?.closeBook();
    bookButton.current?.focus({ preventScroll: true });
    bookButton.current?.blur();
  }, []);

  useEffect(() => {
    world.current?.setEnabled(!book);
  }, [book]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (book) closeBook();
      else world.current?.leavePose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [book, closeBook]);

  /** Runs an action and hands the keyboard back to the room after a mouse click. */
  const press = (fn: (w: World) => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
    if (e.detail) e.currentTarget.blur();
    if (world.current) fn(world.current);
  };

  const inside = stage === "inside";
  return (
    <main className="suite">
      <canvas ref={canvas} aria-label="A cosy attic hotel room in 3D. Everything in it can also be reached with the buttons below." />
      <div className="vignette" />
      {state.scope && <div className="scope" />}

      {inside && !book && (
        <>
          <p className={`hint ${hover ? "on" : ""}`} aria-hidden>
            {hover}
          </p>
          <nav className="dock" aria-label="In the room">
            <button ref={bookButton} className="primary" onClick={press((w) => w.go("desk"))}>
              Guest book
            </button>
            {state.scope || state.resting ? (
              <button onClick={press((w) => w.leavePose())}>{state.scope ? "Step back" : "Get up"}</button>
            ) : (
              <button onClick={press((w) => w.go(state.outside ? "room" : "balcony"))}>{state.outside ? "Go inside" : "Balcony"}</button>
            )}
            <button aria-pressed={state.lamps} onClick={press((w) => w.toggleLamps())}>
              {state.lamps ? "Lights off" : "Lights on"}
            </button>
            <button className="alarm" disabled={state.awake} onClick={press((w) => w.pressButton())}>
              <i aria-hidden /> {state.awake ? "It is awake" : "Red button"}
            </button>
            <button
              aria-pressed={muted}
              onClick={press((w) => {
                w.sound.setMuted(!muted);
                setMuted(!muted);
              })}
            >
              {muted ? "Sound on" : "Sound off"}
            </button>
          </nav>
        </>
      )}
      <p className={`said ${said && !book ? "on" : ""}`} role="status" key={said?.id}>
        {said?.text}
      </p>

      {book && <GuestBook room={room} onClose={closeBook} onChange={refreshKeys} />}

      <section className={`door ${inside ? "open" : ""}`} aria-hidden={inside} inert={inside}>
        <div>
          <p className="when">New Year’s Eve, five to midnight</p>
          <h1>{room.name}</h1>
          <p className="about">{room.description}</p>
          {stage === "failed" ? (
            <p className="about" role="alert">
              The room could not be opened. It needs a browser with WebGL 2. You can still{" "}
              <button className="link" onClick={() => setBook(true)}>
                use the guest book
              </button>
              .
            </p>
          ) : (
            <button className="enter" disabled={stage !== "ready"} onClick={enter}>
              <span style={{ transform: `scaleX(${stage === "ready" ? 1 : progress * 0.96})` }} />
              <b>{stage === "ready" ? "Come in" : "Lighting the fire"}</b>
            </button>
          )}
          <p className="how">
            Drag to look around. Click the floor or use W A S D to walk. Click things to touch them.
            <br />
            {money(room.pricePerNight)} a night.
          </p>
        </div>
      </section>
    </main>
  );
}
