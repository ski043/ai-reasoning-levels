"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { hotel, money, shortDay, type RoomDetails } from "@/lib/booking/client";
import { addDays, dateAt } from "@/lib/booking/dates";
import type { PlaceId } from "@/lib/world/places";
import type { World } from "@/lib/world/world";
import { Letter } from "./letter";
import { Logbook } from "./logbook";
import { useStays } from "./use-stays";

const PLACES: [PlaceId, string][] = [
  ["door", "Door"], ["lamp", "Lamp switch"], ["horn", "Red button"], ["desk", "Desk"], ["bed", "Bed"], ["telescope", "Telescope"], ["chair", "Armchair"], ["chart", "Chart"],
];
const SITTING: Partial<Record<PlaceId, string>> = { bed: "Get up", telescope: "Step back", chair: "Get up", desk: "Step back" };

/** The room, and the few words laid over it. */
export function Room() {
  const canvas = useRef<HTMLCanvasElement>(null), world = useRef<World | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [progress, setProgress] = useState(0);
  const [failure, setFailure] = useState("");
  const [hover, setHover] = useState<{ label: string; x: number; y: number } | null>(null);
  const [place, setPlace] = useState<PlaceId | null>("door");
  const [caption, setCaption] = useState<string | null>(null);
  const [lamp, setLamp] = useState(true);
  const [visiting, setVisiting] = useState(false);
  const [music, setMusic] = useState(false);
  const [muted, setMuted] = useState(false);
  const [greeted, setGreeted] = useState(false);
  const [panel, setPanel] = useState<"book" | "letter" | null>(null);
  const [details, setDetails] = useState<RoomDetails | null>(null);
  const captionTimer = useRef(0);

  const say = useCallback((text: string | null) => {
    clearTimeout(captionTimer.current);
    setCaption(text);
    if (text) captionTimer.current = window.setTimeout(() => setCaption(null), 8000);
  }, []);

  const stays = useStays((stay) => {
    world.current?.sound.bell();
    say(`A place came free. Your stay from ${shortDay(stay.checkIn)} is booked.`);
  });

  // The page in the book on the desk, and the lantern beside it, show the real nights.
  const showNights = useCallback(async () => {
    const today = dateAt(Date.now());
    try {
      world.current?.setNights(await hotel.nights(today, addDays(today, 35)));
    } catch {}
  }, []);

  useEffect(() => {
    let gone = false;
    const refused = (text: string) => { setFailure(text); setState("failed"); };
    import("@/lib/world/world").then(({ World }) => {
      if (gone) return;
      world.current = new World(canvas.current!, {
        progress: setProgress,
        ready: () => { setState("ready"); void showNights(); },
        failed: refused,
        hover: (label, x, y) => setHover(label ? { label, x, y } : null),
        place: setPlace,
        openBook: () => setPanel("book"),
        openLetter: () => setPanel("letter"),
        caption: say,
        lamp: setLamp,
        visit: setVisiting,
        music: setMusic,
        moved: () => setGreeted(true),
      });
    }).catch(() => { if (!gone) refused("This browser cannot draw the room."); });
    hotel.room().then((r) => { if (!gone) setDetails(r); }, () => {});
    return () => { gone = true; world.current?.dispose(); world.current = null; };
  }, [say, showNights]);

  const { refresh } = stays;
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) { void showNights(); void refresh(); } }, 20_000);
    return () => clearInterval(timer);
  }, [showNights, refresh]);

  useEffect(() => {
    const w = world.current;
    if (!w) return;
    w.paused = panel !== null;
    if (panel) { w.release(); w.sound.wake(); w.sound.page(); }
  }, [panel]);

  const close = useCallback(() => { setPanel(null); canvas.current?.focus({ preventScroll: true }); }, []);
  const book = () => { setGreeted(true); if (state === "ready") world.current?.goTo("desk"); setPanel("book"); };
  const go = (id: PlaceId) => { setGreeted(true); world.current?.sound.wake(); world.current?.goTo(id); };

  return (
    <main className="room" data-state={state} data-dark={lamp ? undefined : ""}>
      <canvas ref={canvas} tabIndex={0} role="application" aria-label="The lantern room. Drag to look around, W A S D or the arrow keys to walk, L for the lamp." />

      {state !== "ready" && (
        <div className="curtain">
          <span className="spark" style={{ "--lit": state === "failed" ? 0 : progress } as React.CSSProperties} />
          <p role="status">{state === "failed" ? `${failure} You can still stay here.` : "Winding the clockwork"}</p>
        </div>
      )}

      <header className="title" data-away={state === "ready" && greeted ? "" : undefined}>
        <h1>The Drowned Light</h1>
        <p>The lantern room of Morrow Rock Light, which sank standing up on 14 November 1911 with its lamp lit.</p>
        {state === "ready" && <p className="how">Drag to look around. Click the floor to walk, or use W, A, S, D. Click things to use them.</p>}
      </header>

      <button type="button" className="stay-here" onClick={book}>
        Stay here{details && <span>{money(details.pricePerNight).replace(/\.00$/, "")} a night</span>}
      </button>

      {state === "ready" && (
        <footer className="controls">
          <nav aria-label="Go to">
            {PLACES.map(([id, label]) => (
              <button key={id} type="button" aria-current={place === id ? "location" : undefined} onClick={() => go(id)}>{label}</button>
            ))}
          </nav>
          <div className="switches">
            {place && SITTING[place] && <button type="button" onClick={() => world.current?.standUp()}>{SITTING[place]}</button>}
            {place === "desk" && <button type="button" onClick={() => setPanel("letter")}>Read the letter</button>}
            {(place === "chair" || music) && <button type="button" onClick={() => world.current?.toggleMusic()}>{music ? "Stop the record" : "Play the record"}</button>}
            {place === "horn" && <button type="button" disabled={visiting} onClick={() => world.current?.soundHorn()}>Press it</button>}
            <button type="button" onClick={() => world.current?.toggleLamp()}>{lamp ? "Put out the lamp" : "Light the lamp"}</button>
            <button type="button" aria-pressed={!muted} onClick={() => { const next = !muted; setMuted(next); world.current?.sound.wake(); world.current?.sound.mute(next); }}>{muted ? "Sound off" : "Sound on"}</button>
          </div>
        </footer>
      )}

      <p className="caption" role="status" data-shown={caption ? "" : undefined}>{caption}</p>
      {hover && !panel && <p className="hover" aria-hidden="true" style={{ left: hover.x, top: hover.y }}>{hover.label}</p>}

      <Logbook open={panel === "book"} onClose={close} room={details} stays={stays} onChange={showNights} onSound={(s) => world.current?.sound[s]()} />
      <Letter open={panel === "letter"} onClose={close} />
    </main>
  );
}
