"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Engine, NoteId } from "@/scene/engine";
import { api, type Booking, money, today } from "./booking-api";
import Ledger from "./Ledger";

const NOTES: Record<NoteId, { title: string; text: string[] }> = {
  rules: {
    title: "House rules",
    text: [
      "The lamps are yours.",
      "The window is hers.",
      "Please do not call her after midnight.",
      "If she looks at you, it is polite to wave.",
      "Never tap the glass. She taps back.",
    ],
  },
  postcard: {
    title: "A postcard, never sent",
    text: ["Dear M., she came at quarter past two. I waved. She blinked, slowly. I have booked again. — R."],
  },
  sketches: {
    title: "Studies of her",
    text: [
      "The Night Porter has drawn her for forty years. Nobody has seen all of her at once.",
      "“Her iris is about an arm's span. Her pupil closes when the lamps are on, so put them out if you want her to see you properly.”",
    ],
  },
  chart: {
    title: "The Quiet Trench",
    text: ["The hotel stands on the lip of the trench. The red cross is us. The other note, further out, says: where she sleeps."],
  },
  gauge: {
    title: "4,012 metres",
    text: ["About four hundred times the pressure you are used to. The glass is older than the hotel and has not complained yet."],
  },
  door: {
    title: "The hallway",
    text: [
      "The corridor lamps are red after midnight. If a shadow passes the glass, it is only a neighbour of the ordinary size.",
      "Breakfast comes by diving bell at eight.",
    ],
  },
  bonsai: {
    title: "The only tree for 4,012 metres",
    text: ["A juniper, sixty-one years old. It has never seen the sun and does not seem to mind."],
  },
  cup: {
    title: "A cup of tea",
    text: ["Still warm. If its surface starts to ring, look out of the window."],
  },
  card: {
    title: "The reservation card",
    text: ["The card shows who has the room tonight. Book tonight in the ledger and your name appears on it."],
  },
};

type Hover = { label: string; x: number; y: number } | null;
type Panel = null | "ledger" | "help" | NoteId;

export default function Room() {
  const mount = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  const [entered, setEntered] = useState(false);
  const [hover, setHover] = useState<Hover>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [lamps, setLamps] = useState(true);
  const [caption, setCaption] = useState<string | null>(null);
  const [visiting, setVisiting] = useState(false);
  const [canWave, setCanWave] = useState(false);
  const [seated, setSeated] = useState<null | "seat" | "bed" | "telescope">(null);
  const [muted, setMuted] = useState(false);
  const [price, setPrice] = useState(40_120);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const captionTimer = useRef(0);
  const ready = progress >= 1;

  const refresh = useCallback(async () => {
    try {
      setBookings(await api.bookings());
    } catch {
      // the next poll will try again
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let instance: Engine | null = null;
    const say = (text: string | null) => {
      window.clearTimeout(captionTimer.current);
      setCaption(text);
      if (text) captionTimer.current = window.setTimeout(() => setCaption(null), 7000);
    };
    (async () => {
      try {
        const { Engine } = await import("@/scene/engine");
        if (cancelled) return;
        let last = "";
        instance = new Engine(mount.current!, {
          onProgress: setProgress,
          onHover: (next) => {
            // called every frame: only re-render when something changed
            const key = next ? `${next.label}|${Math.round(next.x)}|${Math.round(next.y)}` : "";
            if (key !== last) setHover(next);
            last = key;
          },
          onLedger: () => setPanel("ledger"),
          onNote: (id) => setPanel(id),
          onLamps: setLamps,
          onCaption: say,
          onSurprise: setVisiting,
          onCanWave: setCanWave,
          onSeated: setSeated,
        });
        engine.current = instance;
        await instance.load();
      } catch (error) {
        console.error(error);
        if (!cancelled) setFailed(true);
      }
    })();
    api.room().then((room) => setPrice(room.pricePerNight)).catch(() => {});
    void refresh();
    const timer = window.setInterval(() => void refresh(), 12_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.clearTimeout(captionTimer.current);
      instance?.dispose();
      engine.current = null;
    };
  }, [refresh]);

  // the room reflects the ledger: tonight's card and the lanterns outside
  useEffect(() => {
    const day = today();
    const tonight = bookings.find((b) => (b.status === "confirmed" || b.status === "held") && b.checkIn <= day && day < b.checkOut);
    engine.current?.setRoomState({
      tonight: tonight ? { name: tonight.guestName, held: tonight.status === "held" } : null,
      waiting: bookings.filter((b) => b.status === "waiting" && b.checkIn >= day).length,
    });
  }, [bookings, ready]);

  useEffect(() => {
    engine.current?.setInputEnabled(panel === null);
  }, [panel]);

  const toggleSound = useCallback(() => {
    setMuted((m) => {
      engine.current?.sound.start();
      engine.current?.sound.setMuted(!m);
      return !m;
    });
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const typing = (e.target as HTMLElement)?.closest?.("input, textarea, select");
      if (e.key === "Escape") {
        if (panel) setPanel(null);
        else engine.current?.stand();
        return;
      }
      if (typing || !entered) return;
      if (e.code === "KeyB") setPanel((p) => (p === "ledger" ? null : "ledger"));
      else if (e.code === "KeyL") engine.current?.toggleLamps();
      else if (e.code === "KeyM") toggleSound();
      else if (e.code === "KeyH") setPanel((p) => (p === "help" ? null : "help"));
      else if (e.code === "KeyV") engine.current?.wave();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [panel, entered, toggleSound]);

  const enter = () => {
    engine.current?.sound.start();
    setEntered(true);
  };

  const note = panel && panel !== "ledger" && panel !== "help" ? NOTES[panel] : null;

  return (
    <main className={`room ${panel === "ledger" ? "with-ledger" : ""}`}>
      <div ref={mount} className="stage" />
      {seated === "telescope" && <div className="scope" />}

      {entered && hover && !panel && (
        <div className="tooltip" style={{ left: hover.x, top: hover.y }}>
          {hover.label}
        </div>
      )}

      {entered && (
        <>
          <div className="title">
            <h1>Room 12</h1>
            <p>4,012 m below the surface</p>
          </div>

          {caption && (
            <p className="caption" role="status" key={caption}>
              {caption}
            </p>
          )}

          <div className="moment">
            {canWave && (
              <button type="button" className="wave" onClick={() => engine.current?.wave()}>
                👋 Wave <kbd>V</kbd>
              </button>
            )}
            {seated && (
              <button type="button" onClick={() => engine.current?.stand()}>
                Stand up <kbd>Esc</kbd>
              </button>
            )}
          </div>

          <nav className="hud" aria-label="Room controls">
            <button type="button" onClick={() => setPanel(panel === "ledger" ? null : "ledger")}>
              Guest ledger <kbd>B</kbd>
            </button>
            <button type="button" onClick={() => engine.current?.toggleLamps()} aria-pressed={lamps}>
              Lamps {lamps ? "on" : "off"} <kbd>L</kbd>
            </button>
            <button type="button" onClick={() => engine.current?.pressButton()} disabled={visiting} className="call">
              {visiting ? "She is here" : "Red button"}
            </button>
            <button type="button" onClick={toggleSound} aria-pressed={!muted}>
              Sound {muted ? "off" : "on"} <kbd>M</kbd>
            </button>
            <button type="button" onClick={() => setPanel(panel === "help" ? null : "help")} aria-label="Help">
              ?
            </button>
          </nav>
        </>
      )}

      {panel === "ledger" && (
        <Ledger
          pricePerNight={price}
          bookings={bookings}
          refresh={refresh}
          onClose={() => setPanel(null)}
          onBooked={() => engine.current?.sound.bell()}
        />
      )}

      {(note || panel === "help") && (
        <div className="scrim" onClick={() => setPanel(null)}>
          <article className="note" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={note?.title ?? "How to move"}>
            <h2>{note?.title ?? "How to be here"}</h2>
            {note ? (
              note.text.map((line) => <p key={line}>{line}</p>)
            ) : (
              <>
                <p>Drag to look around. Walk with W A S D or the arrow keys, or click the floor. Scroll to zoom.</p>
                <p>Small golden rings mark things you can touch: the bed, the window seat, the telescope, the gramophone and more.</p>
                <p>Try the lamps. Then try the red button.</p>
              </>
            )}
            <button type="button" onClick={() => setPanel(null)} autoFocus>
              Close
            </button>
          </article>
        </div>
      )}

      {!entered && (
        <div className={`intro ${ready ? "ready" : ""}`}>
          <div className="intro-card">
            <p className="kicker">The hotel at the bottom of the sea</p>
            <h1>Room 12</h1>
            <h2>The Neighbour&rsquo;s Window</h2>
            <p>One bed, one round window three metres wide, and a neighbour older than the hotel. {money(price)} a night.</p>
            {failed ? (
              <>
                <p className="message bad">This browser cannot draw the room (WebGL is unavailable). You can still book it.</p>
                <button type="button" className="enter" onClick={() => setPanel("ledger")}>
                  Open the guest ledger
                </button>
              </>
            ) : (
              <>
                <button type="button" className="enter" onClick={enter} disabled={!ready} key={ready ? "ready" : "loading"} autoFocus={ready}>
                  {ready ? "Step inside" : `Filling the lamps… ${Math.round(progress * 100)}%`}
                </button>
                <p className="keys">Drag to look · W A S D to walk · click what glows · sound on</p>
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
