"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Caption, Place, RoomController } from "@/scene/room";
import { addDays, api, today } from "./api";
import { Ledger } from "./Ledger";

const PLACES: { place: Place; label: string }[] = [
  { place: "window", label: "Clock window" },
  { place: "balcony", label: "Balcony" },
  { place: "button", label: "Red button" },
  { place: "ledger", label: "Book a stay" },
];

export function Suite() {
  const host = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const room = useRef<RoomController | null>(null);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [entered, setEntered] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [caption, setCaption] = useState<Caption | null>(null);
  const [lampsOn, setLampsOn] = useState(true);
  const [showing, setShowing] = useState(false);
  const [muted, setMuted] = useState(false);
  const [ledger, setLedger] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    let controller: RoomController | undefined;
    import("@/scene/room")
      .then(({ createRoom }) =>
        createRoom(
          host.current!,
          {
            onProgress: setProgress,
            onReady: () => setReady(true),
            onHover: setHover,
            onOpenLedger: () => setLedger(true),
            onLight: setLampsOn,
            onShow: setShowing,
            onCaption: setCaption,
          },
          abort.signal,
        ),
      )
      .then((created) => {
        controller = created;
        if (abort.signal.aborted) created.dispose();
        else room.current = created;
      })
      .catch((error) => {
        if (abort.signal.aborted) return;
        console.error(error);
        setFailed(true);
      });
    return () => {
      abort.abort();
      controller?.dispose();
      room.current = null;
    };
  }, []);

  // The board above the desk always shows the real booking system.
  const refreshBoard = useCallback(async () => {
    try {
      const from = today();
      const [info, nights] = await Promise.all([api.room(), api.nights(from, addDays(from, 28))]);
      room.current?.setNights(nights, info.pricePerNight);
    } catch {
      // The board keeps its last state; the ledger reports connection problems itself.
    }
  }, []);
  useEffect(() => {
    if (!ready) return;
    void refreshBoard();
    const timer = setInterval(refreshBoard, 10_000);
    return () => clearInterval(timer);
  }, [ready, refreshBoard]);

  useEffect(() => {
    room.current?.setBlocked(ledger);
  }, [ledger]);

  useEffect(() => {
    if (!caption || caption.kind === "count") return;
    const timer = setTimeout(() => setCaption(null), caption.kind === "title" ? 5600 : 6500);
    return () => clearTimeout(timer);
  }, [caption]);

  const enter = useCallback(() => {
    setEntered(true);
    room.current?.enter();
  }, []);

  useEffect(() => {
    if (!ready || entered) return;
    const onKey = (e: KeyboardEvent) => (e.key === "Enter" || e.key === " ") && enter();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ready, entered, enter]);

  const closeLedger = useCallback(() => setLedger(false), []);

  return (
    <main
      className="suite"
      onPointerMove={(e) => {
        if (tip.current) tip.current.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      }}
    >
      <div ref={host} className="stage" />

      {failed ? (
        <div className="door" role="alert">
          <h1>The room could not be opened</h1>
          <p>This suite needs WebGL 2. Turn on hardware acceleration in your browser, then reload the page.</p>
        </div>
      ) : (
        <div className="door" data-open={entered} data-ready={ready} onClick={ready && !entered ? enter : undefined} inert={entered}>
          <p className="door-number">Room 65</p>
          <h1>The Eleven Fifty-Nine</h1>
          <p>
            This suite flies west at exactly the speed of midnight. As long as the engines run, it is always one minute to New
            Year.
          </p>
          <button type="button" className="primary" disabled={!ready} onClick={enter}>
            {ready ? "Step inside" : `Mooring… ${Math.round(progress * 100)}%`}
          </button>
          <p className="door-help">Drag to look. Click the floor or press W A S D to walk. Sound on.</p>
        </div>
      )}

      {caption && (
        <p key={caption.text} className={`caption caption-${caption.kind}`} role="status">
          {caption.text}
        </p>
      )}

      <div ref={tip} className="tip" data-on={Boolean(hover) && entered && !ledger} aria-hidden>
        <span>{hover}</span>
      </div>

      {entered && (
        <nav className="bar" aria-label="Around the room" data-hidden={ledger}>
          {PLACES.map(({ place, label }) => (
            <button key={place} type="button" onClick={() => room.current?.goTo(place)}>
              {label}
            </button>
          ))}
          <i aria-hidden />
          <button type="button" aria-pressed={lampsOn} onClick={() => room.current?.toggleLight()}>
            {lampsOn ? "Lights off" : "Lights on"}
          </button>
          <button
            type="button"
            aria-pressed={!muted}
            onClick={() => {
              room.current?.setMuted(!muted);
              setMuted(!muted);
            }}
          >
            {muted ? "Sound on" : "Sound off"}
          </button>
          <button type="button" className="stop" disabled={showing} onClick={() => room.current?.pressButton()}>
            {showing ? "Midnight" : "Stop engines"}
          </button>
        </nav>
      )}

      {ledger && <Ledger onClose={closeLedger} onChange={refreshBoard} onSound={(name) => room.current?.sound(name)} />}
    </main>
  );
}
