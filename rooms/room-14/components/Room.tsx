"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Ledger from "@/components/booking/Ledger";
import type { Panel, RoomEngine, RoomState, Seat } from "@/lib/room/engine";
import styles from "./Room.module.css";

type Overlay = Panel | "help" | null;

const ENTRIES: { text: string; by: string }[] = [
  { text: "Came down on the evening bell-boat. The room smells of walnut and salt, which it cannot possibly.", by: "M. Okafor, two nights" },
  { text: "Turned the lamps off so we could sleep. Did not sleep. There is a whole city out there and every window is lit.", by: "Teodor and Ana" },
  { text: "The night porter brought tea. Eight arms, and he only spilled two of the cups.", by: "R. Lindqvist" },
  { text: "I am a hydrographer. The window is 3.30 metres across. Her eye is wider. I have no further professional comment.", by: "Dr. P. Varga" },
  { text: "Knock on the glass. The little ones scatter, but they come back. They always come back.", by: "no name" },
  { text: "Look closely at the dark middle of her eye. You are in it. I stood there a long while, being seen.", by: "the woman from Room 9" },
  { text: "she waved with her eye", by: "Juno, age 7" },
];

const SEATS: { seat: Seat; label: string }[] = [
  { seat: "window", label: "Window" },
  { seat: "chair", label: "Armchair" },
  { seat: "bed", label: "Bed" },
  { seat: "desk", label: "Desk" },
];

/** Keeps keyboard focus on the room when a toolbar button is clicked. */
const keepFocus = (event: React.PointerEvent) => event.preventDefault();

export default function Room() {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<RoomEngine | null>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const captionTimer = useRef<number>(undefined);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [entered, setEntered] = useState(false);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [caption, setCaption] = useState<{ text: string; visible: boolean }>({ text: "", visible: false });
  const [state, setState] = useState<RoomState>({ lamps: true, muted: false, music: false, ringing: false, visits: 0 });

  const say = useCallback((text: string, seconds: number) => {
    window.clearTimeout(captionTimer.current);
    setCaption({ text, visible: true });
    captionTimer.current = window.setTimeout(() => setCaption((c) => ({ ...c, visible: false })), seconds * 1000);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let created: RoomEngine | null = null;
    import("@/lib/room/engine")
      .then(({ createRoom }) => {
        if (cancelled || !host.current) return null;
        return createRoom(host.current, {
          onProgress: (value) => !cancelled && setProgress(value),
          onHover: (label, x, y) => {
            setHover(label);
            const tip = tooltip.current;
            if (tip && label) {
              const flip = x > window.innerWidth - 240;
              tip.style.transform = `translate(${x + (flip ? -16 : 16)}px, ${y + 14}px) translateX(${flip ? "-100%" : "0"})`;
            }
          },
          onCaption: say,
          onOpen: setOverlay,
          onState: setState,
        });
      })
      .then((room) => {
        if (!room) return;
        if (cancelled) return room.dispose();
        created = engine.current = room;
        setReady(true);
      })
      .catch((error) => {
        console.error(error);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      created?.dispose();
      engine.current = null;
      window.clearTimeout(captionTimer.current);
    };
  }, [say]);

  // The ledger is a side panel, so the room stays alive behind it.
  const modal = overlay !== null && overlay !== "ledger";
  useEffect(() => {
    engine.current?.setBusy(modal);
  }, [modal, ready]);
  // Whatever was under the pointer is now under a panel.
  useEffect(() => {
    if (overlay !== null) setHover(null);
  }, [overlay]);

  const enter = () => {
    engine.current?.enter();
    setEntered(true);
    say("Drag to look around. W A S D to walk. Click whatever you're curious about.", 6);
  };

  const toggle = useCallback((next: Exclude<Overlay, null>) => {
    engine.current?.sound("page");
    setOverlay((current) => (current === next ? null : next));
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      if (event.key === "Escape") {
        setOverlay(null);
        return;
      }
      const target = event.target as Element | null;
      if (target?.closest?.('input, textarea, select, [data-ui="true"]')) return;
      if (!entered) return;
      if (event.code === "KeyR") {
        event.preventDefault();
        toggle("ledger");
      } else if (event.code === "KeyL") engine.current?.toggleLamps();
      else if (event.code === "KeyM") engine.current?.setMuted(!state.muted);
      else if (event.code === "KeyH" || event.key === "?") toggle("help");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [entered, state.muted, toggle]);

  const close = () => {
    setOverlay(null);
    host.current?.querySelector("canvas")?.focus({ preventScroll: true });
  };

  return (
    <main className={styles.room} data-dark={!state.lamps} data-ledger={overlay === "ledger"}>
      <div ref={host} className={styles.stage} />

      <header className={styles.title} data-hidden={state.ringing}>
        <p>Room 14 · 3,812 m</p>
        <h1>The Neighbour&rsquo;s Window</h1>
      </header>

      <div ref={tooltip} className={styles.tooltip} data-visible={!!hover && !modal}>
        {hover}
      </div>

      <p className={styles.caption} data-visible={caption.visible} aria-live="polite">
        {caption.text}
      </p>

      {entered && (
        <nav className={styles.bar} aria-label="Room controls">
          <button type="button" className={styles.primary} onPointerDown={keepFocus} onClick={() => toggle("ledger")}>
            Reservations <kbd>R</kbd>
          </button>
          <button type="button" onPointerDown={keepFocus} onClick={() => engine.current?.toggleLamps()} aria-pressed={state.lamps}>
            Lamps {state.lamps ? "on" : "off"} <kbd>L</kbd>
          </button>
          <span className={styles.seats}>
            {SEATS.map(({ seat, label }) => (
              <button key={seat} type="button" onPointerDown={keepFocus} onClick={() => engine.current?.goTo(seat)}>
                {label}
              </button>
            ))}
          </span>
          <button type="button" onPointerDown={keepFocus} onClick={() => engine.current?.setMuted(!state.muted)} aria-pressed={!state.muted}>
            Sound {state.muted ? "off" : "on"} <kbd>M</kbd>
          </button>
          <button type="button" onPointerDown={keepFocus} onClick={() => toggle("help")} aria-label="Help">
            ?
          </button>
        </nav>
      )}

      {!entered && (
        <div className={styles.intro}>
          <div className={styles.card}>
            <p className={styles.eyebrow}>The hotel at the bottom of the sea</p>
            <h2>Room 14</h2>
            <h3>The Neighbour&rsquo;s Window</h3>
            <p>
              One warm cabin, one window wider than you are tall, and one neighbour older than the hotel. Put the lamps
              out and the deep lights up. Ring the red bell and she will come to look at you.
            </p>
            {failed ? (
              <>
                <p className={styles.problem}>
                  This browser could not open the 3D room. You can still make a reservation.
                </p>
                <button type="button" className={styles.enter} onClick={() => setOverlay("ledger")}>
                  Open the reservation ledger
                </button>
              </>
            ) : (
              <button type="button" className={styles.enter} disabled={!ready} onClick={enter}>
                {ready ? "Step inside" : `Pressurising… ${Math.round(progress * 100)}%`}
              </button>
            )}
            <p className={styles.small}>Best with sound.</p>
          </div>
        </div>
      )}

      <Ledger open={overlay === "ledger"} onClose={close} onSound={(kind) => engine.current?.sound(kind)} />

      {modal && (
        <div className={styles.backdrop} data-ui="true" onClick={close}>
          <div
            className={overlay === "guestbook" || overlay === "help" ? styles.page : styles.frame}
            role="dialog"
            aria-modal="true"
            aria-label={overlay}
            onClick={(event) => event.stopPropagation()}
          >
            <button type="button" className={styles.close} onClick={close} autoFocus aria-label="Close">
              ×
            </button>
            {overlay === "guestbook" && <Guestbook visits={state.visits} />}
            {overlay === "help" && <Help />}
            {(overlay === "chart" || overlay === "drawing") && <Picture which={overlay} />}
          </div>
        </div>
      )}
    </main>
  );
}

function Guestbook({ visits }: { visits: number }) {
  return (
    <>
      <h2>Guestbook · Room 14</h2>
      <ul>
        {ENTRIES.map((entry) => (
          <li key={entry.by}>
            <p>{entry.text}</p>
            <span>{entry.by}</span>
          </li>
        ))}
        <li className={styles.tonight}>
          <p>
            {visits === 0
              ? "Tonight's page is still blank."
              : visits === 1
                ? "Tonight someone rang the bell once. She came."
                : `Tonight someone rang the bell ${visits} times. She came every time.`}
          </p>
          <span>you</span>
        </li>
      </ul>
    </>
  );
}

function Help() {
  return (
    <>
      <h2>How the room works</h2>
      <dl>
        <dt>Drag</dt>
        <dd>look around</dd>
        <dt>W A S D / arrows</dt>
        <dd>walk (Shift to hurry)</dd>
        <dt>Scroll</dt>
        <dd>look closer</dd>
        <dt>Click or E</dt>
        <dd>use what you are pointing at</dd>
        <dt>L · R · M</dt>
        <dd>lamps, reservations, sound</dd>
      </dl>
      <p>
        Things worth trying: the lamp switch by the desk, the red bell by the window, a knock on the glass, the ledger,
        the guestbook beside the bed, the gramophone, and lying down.
      </p>
    </>
  );
}

function Picture({ which }: { which: "chart" | "drawing" }) {
  const [source, setSource] = useState<string>("");
  useEffect(() => {
    let live = true;
    import("@/lib/room/textures").then((textures) => {
      const canvas = which === "chart" ? textures.chart() : textures.childDrawing();
      if (live) setSource(canvas.toDataURL("image/jpeg", 0.92));
    });
    return () => {
      live = false;
    };
  }, [which]);
  const label = which === "chart" ? "The survey chart of the abyssal plain" : "A child's drawing of a huge eye in the window";
  return (
    <figure>
      {/* Drawn in the browser a moment ago, so there is nothing for next/image to optimise. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {source && <img src={source} alt={label} />}
      <figcaption>
        {which === "chart"
          ? "Someone has added a route in red ink, from where she sleeps to your window."
          : "Pinned up by a guest who was not frightened at all."}
      </figcaption>
    </figure>
  );
}
