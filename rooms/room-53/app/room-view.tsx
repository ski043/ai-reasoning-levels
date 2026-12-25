"use client";

// The page around the 3D room: the doorway, a few discreet controls, the words
// that appear now and then, and the guest ledger.

import { useCallback, useEffect, useRef, useState } from "react";
import BookingPanel from "../components/booking/BookingPanel.tsx";
import type { RoomEngine, RoomState } from "../room/engine/engine.ts";
import s from "./room-view.module.css";

const INITIAL: RoomState = { lightsOn: true, muted: false, surprise: false, peek: null };

export default function RoomView() {
  const stage = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const engine = useRef<RoomEngine | null>(null);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [entered, setEntered] = useState(false);
  const [booking, setBooking] = useState(false);
  const [room, setRoom] = useState<RoomState>(INITIAL);
  const [caption, setCaption] = useState<{ text: string; key: number } | null>(null);
  const bookButton = useRef<HTMLButtonElement>(null);
  // set when the ledger was opened from the keyboard, to hand focus back after
  const refocus = useRef(false);
  // the controls are put away while the room is shaken; same courtesy there
  const redButton = useRef<HTMLButtonElement>(null);
  const refocusRed = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let instance: RoomEngine | null = null;
    let captions = 0;
    const canvas = document.createElement("canvas");
    canvas.className = s.canvas;
    canvas.setAttribute("aria-label", "Room 53 in 3D. Drag to look around, use W A S D or click the floor to walk.");
    stage.current!.appendChild(canvas);

    void (async () => {
      try {
        const { RoomEngine } = await import("../room/engine/engine.ts");
        const created = await RoomEngine.create(canvas, {
          progress: (f) => !cancelled && setProgress(f),
          hover: (text, x, y) => {
            const el = label.current;
            if (!el) return;
            if (!text) {
              el.dataset.on = "false";
              return;
            }
            if (el.textContent !== text) el.textContent = text;
            const half = el.offsetWidth / 2 + 8;
            const cx = Math.max(half, Math.min(window.innerWidth - half, x));
            el.style.transform = `translate(${cx}px, ${y}px) translate(-50%, ${y < 80 ? "26px" : "-190%"})`;
            el.dataset.on = "true";
          },
          caption: (text) => !cancelled && setCaption(text ? { text, key: ++captions } : null),
          openBooking: () => !cancelled && setBooking(true),
          state: (next) => !cancelled && setRoom(next),
        });
        if (cancelled) return created.dispose();
        instance = created;
        engine.current = created;
        // handy for the hotel's own checks
        (window as unknown as { room53?: RoomEngine }).room53 = created;
        setReady(true);
      } catch (error) {
        console.error(error);
        if (cancelled) return;
        setFailure(
          document.createElement("canvas").getContext("webgl2")
            ? "The room could not be loaded. Reload to try again; the guest ledger still works."
            : "This room needs a browser with WebGL 2. The guest ledger still works.",
        );
      }
    })();

    return () => {
      cancelled = true;
      instance?.dispose();
      engine.current = null;
      canvas.remove();
    };
  }, []);

  useEffect(() => {
    engine.current?.setBookingOpen(booking);
  }, [booking, ready]);

  // "Just book a stay" may be chosen before the room has finished loading.
  useEffect(() => {
    if (ready && entered) engine.current?.enter();
  }, [ready, entered]);

  useEffect(() => {
    if (booking || !refocus.current) return;
    refocus.current = false;
    bookButton.current?.focus();
  }, [booking]);

  useEffect(() => {
    if (room.surprise || !refocusRed.current) return;
    refocusRed.current = false;
    redButton.current?.focus();
  }, [room.surprise]);

  // Without the 3D room there is nobody else to listen for B.
  useEffect(() => {
    if (!failure) return;
    const open = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest("input, textarea, [role=dialog]");
      if (e.code === "KeyB" && !e.metaKey && !e.ctrlKey && !e.altKey && !typing) setBooking(true);
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, [failure]);

  const enter = () => {
    setEntered(true);
    engine.current?.enter();
  };
  const closeBooking = useCallback(() => setBooking(false), []);

  return (
    <>
      <main className={s.room} data-surprise={room.surprise} data-booking={booking}>
        <div ref={stage} className={s.stage} />
        <div className={s.vignette} aria-hidden="true" />
        <div className={s.bars} aria-hidden="true" />

        <div ref={label} className={s.label} data-on="false" aria-hidden="true" />

        {caption && (
          <p key={caption.key} className={s.caption} role="status">
            <span>{caption.text}</span>
          </p>
        )}

        {(entered || failure) && !room.surprise && (
          <>
            <header className={s.plaque}>
              <span className={s.number}>53</span>
              <span>
                <strong>The Snow Globe Suite</strong>
                <em>Christmas at the hotel</em>
              </span>
            </header>
            {!booking && (
              <nav className={s.controls} aria-label="Room controls">
                <button
                  ref={bookButton}
                  type="button"
                  className={s.primary}
                  onClick={(e) => {
                    refocus.current = e.detail === 0;
                    setBooking(true);
                  }}
                >
                  Book this room <kbd>B</kbd>
                </button>
                {!failure && (
                  <>
                    <button type="button" onClick={() => engine.current?.toggleLights()}>
                      {room.lightsOn ? "Lights off" : "Lights on"} <kbd>L</kbd>
                    </button>
                    <button type="button" onClick={() => engine.current?.setMuted(!room.muted)}>
                      {room.muted ? "Sound on" : "Sound off"} <kbd>M</kbd>
                    </button>
                    <button
                      ref={redButton}
                      type="button"
                      className={s.danger}
                      onClick={(e) => {
                        refocusRed.current = e.detail === 0;
                        engine.current?.pressButton();
                      }}
                    >
                      Press the red button
                    </button>
                  </>
                )}
              </nav>
            )}
            {room.peek && (
              <button type="button" className={s.back} onClick={() => engine.current?.stepBack()}>
                Step back <kbd>Esc</kbd>
              </button>
            )}
            {!failure && !booking && !room.peek && (
              <p className={s.keys} aria-hidden="true">
                <kbd>W</kbd>
                <kbd>A</kbd>
                <kbd>S</kbd>
                <kbd>D</kbd> walk · drag to look · scroll to zoom · click things
              </p>
            )}
          </>
        )}

        {!entered && !failure && (
          <section className={s.doorway} aria-label="Welcome">
            <div className={s.card}>
              <p className={s.over}>It is Christmas at the hotel</p>
              <h1>
                Room <b>53</b>
              </h1>
              <p className={s.sub}>The Snow Globe Suite</p>
              <p className={s.blurb}>
                There is a fire, a cat, a snow globe on the table, and a red button you are asked not to press.
              </p>
              <button type="button" className={s.enter} onClick={enter} disabled={!ready}>
                {ready ? "Come in" : "Warming the room…"}
                <i style={{ transform: `scaleX(${ready ? 1 : progress})` }} />
              </button>
              <button
                type="button"
                className={s.skip}
                onClick={() => {
                  if (ready) enter();
                  else setEntered(true);
                  setBooking(true);
                }}
              >
                Just book a stay
              </button>
              <p className={s.fine}>Best with sound.</p>
            </div>
          </section>
        )}

        {failure && (
          <p className={s.failure} role="alert">
            {failure}
          </p>
        )}

      </main>
    <BookingPanel
      open={booking}
      onClose={closeBooking}
      onSound={(kind) => engine.current?.bookingSound(kind)}
      onBookingsChanged={() => engine.current?.refreshCalendar()}
    />
    </>
  );
}
