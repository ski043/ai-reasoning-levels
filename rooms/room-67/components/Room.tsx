"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { addDays, utcDate } from "@/lib/dates";
import type { Place, RoomHandle } from "@/scene/engine";
import { desk } from "./api";
import { Register } from "./Register";

const PLACES: [Place, string][] = [["room", "Room"], ["balcony", "Balcony"], ["bed", "Bed"], ["button", "Red button"]];

export function Room() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const room = useRef<RoomHandle | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [booking, setBooking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [lamps, setLamps] = useState(true);
  const [greeting, setGreeting] = useState(true);

  const refreshBoard = useCallback(async () => {
    const today = utcDate(Date.now());
    const nights = await desk.nights(today, addDays(today, 28)).catch(() => null);
    if (nights) room.current?.setNights(nights);
  }, []);

  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        const { createRoom } = await import("@/scene/engine");
        if (gone) return;
        const handle = await createRoom(canvas.current!, {
          onProgress: (p) => !gone && setProgress(Math.min(1, p)),
          onReady: () => !gone && setReady(true),
          onHover: setHover,
          onOpenBooking: () => setBooking(true),
          onLamps: setLamps,
          onShow: (running) => running && setGreeting(false),
        });
        if (gone) return handle.dispose();
        room.current = handle;
        (window as unknown as { keepsake: RoomHandle }).keepsake = handle;
        void refreshBoard();
      } catch (e) {
        console.error(e);
        if (!gone) setFailed(true);
      }
    })();
    const t = setInterval(refreshBoard, 10_000);
    return () => {
      gone = true;
      clearInterval(t);
      room.current?.dispose();
      room.current = null;
    };
  }, [refreshBoard]);

  const closeBooking = useCallback(() => {
    setBooking(false);
    canvas.current?.focus({ preventScroll: true });
  }, []);

  // Keep the room centred in the part of the window that the booking panel leaves open.
  useEffect(() => {
    if (!ready) return;
    const update = () => room.current?.setCovered(booking && window.innerWidth > 760 ? 432 : 0);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [booking, ready]);

  return (
    <main
      onPointerMove={(e) => {
        if (tip.current) tip.current.style.transform = `translate(${e.clientX + 16}px, ${e.clientY + 18}px)`;
      }}
      onPointerDown={() => greeting && ready && setGreeting(false)}
      onKeyDown={() => greeting && ready && setGreeting(false)}
    >
      <canvas ref={canvas} tabIndex={0} aria-label="Room 67 in 3D. Drag to look around, click the floor or use W A S D to walk." className={ready ? "ready" : ""} />
      <div ref={tip} className={`tip ${hover ? "on" : ""}`} aria-hidden="true">{hover}</div>

      {!ready && (
        <div className="loading" role="status">
          <h1>Room 67</h1>
          {failed ? <p>This room needs WebGL. Please turn on hardware acceleration, or open it in another browser.</p> : <div className="bar"><i style={{ transform: `scaleX(${progress})` }} /></div>}
          {failed && <button type="button" onClick={() => setBooking(true)}>Book a stay anyway</button>}
        </div>
      )}

      {ready && (
        <>
          <div className={`greeting ${greeting && !booking ? "" : "away"}`}>
            <h1>Room 67</h1>
            <p>The Keepsake. It is nearly midnight. Drag to look around, click the floor to walk, and touch what you like. The village is out on the balcony.</p>
          </div>
          <nav className={booking ? "shifted" : ""} aria-label="Room">
            {PLACES.map(([place, label]) => <button key={place} type="button" onClick={() => room.current?.go(place)}>{label}</button>)}
            <button type="button" onClick={() => room.current?.toggleLamps()} aria-pressed={lamps}>{lamps ? "Lights off" : "Lights on"}</button>
            <button type="button" onClick={() => { room.current?.setMuted(!muted); setMuted(!muted); }} aria-pressed={muted}>{muted ? "Sound on" : "Sound off"}</button>
            <button type="button" className="main" onClick={() => { setBooking(!booking); if (!booking) room.current?.go("calendar"); }} aria-expanded={booking}>Book this room</button>
          </nav>
        </>
      )}
      {booking && <Register onClose={closeBooking} onChange={refreshBoard} />}
    </main>
  );
}
