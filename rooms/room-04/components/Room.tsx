"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SPOTS, type RoomEngine as Engine, type SpotId } from "@/room/engine";
import Ledger from "./Ledger";
import { addDays, api, today } from "./api";

type Phase = "loading" | "ready" | "inside" | "failed";

export default function Room({ name, description, price }: { name: string; description: string; price: number }) {
  const host = useRef<HTMLDivElement>(null), engine = useRef<Engine | null>(null), markers = useRef<Partial<Record<SpotId, HTMLElement>>>({});
  const [phase, setPhase] = useState<Phase>("loading"), [depth, setDepth] = useState(0), [view, setView] = useState<SpotId | null>(null), [open, setOpen] = useState(false), [lamp, setLamp] = useState(true), [caption, setCaption] = useState<string | null>(null), [muted, setMuted] = useState(false), [hint, setHint] = useState(true);

  const refreshBoards = useCallback(() => {
    const from = today();
    api.nights(from, addDays(from, 14)).then((n) => engine.current?.setNights(n, price)).catch(() => {});
  }, [price]);

  useEffect(() => {
    let live = true, made: Engine | null = null;
    (async () => {
      try {
        const { RoomEngine } = await import("@/room/engine");
        if (!live || !host.current) return;
        made = new RoomEngine(host.current, { progress: setDepth, ready: () => setPhase("ready"), spot: (id) => { if (id === "log") setOpen(true); }, lamp: setLamp, view: setView, caption: setCaption });
        engine.current = made; made.markers = markers.current;
        (window as unknown as { __room: Engine }).__room = made;
        await made.start(); refreshBoards();
      } catch (error) {
        console.error(error); if (live) setPhase("failed");
      }
    })();
    const timer = setInterval(refreshBoards, 15_000);
    return () => { live = false; clearInterval(timer); made?.dispose(); engine.current = null; };
  }, [refreshBoards]);

  const enter = useCallback(() => { engine.current?.enter(); setPhase("inside"); setTimeout(() => setHint(false), 14_000); }, []);
  useEffect(() => { if (engine.current) engine.current.paused = open; }, [open]);
  const close = useCallback(() => { setOpen(false); if (engine.current?.view === "log") engine.current.leave(); refreshBoards(); }, [refreshBoards]);
  const openLog = () => { if (phase === "ready") enter(); if (phase === "failed" || engine.current?.view === "log") setOpen(true); else engine.current?.use("log"); setOpen(true); };

  return (
    <main className="room">
      <div className="stage" ref={host} aria-label="A 3D view of the lamp room. Drag to look around." />

      {phase === "inside" && (
        <div className="markers">
          {SPOTS.map((s) => (
            <button key={s.id} className="marker" style={{ visibility: "hidden" }} ref={(el) => { if (el) markers.current[s.id] = el; }} onClick={() => engine.current?.use(s.id)}>
              <i /><span>{s.id === "lamp" ? `Light switch: ${lamp ? "put the lamp out" : "light the lamp"}` : s.label}</span>
            </button>
          ))}
        </div>
      )}

      {phase !== "inside" && (
        <section className={`cover ${phase}`}>
          <h1>{name}</h1>
          {phase === "failed" ? (
            <>
              <p>This browser could not draw the room, but the log is open and you can still book it.</p>
              <button className="brass" onClick={() => setOpen(true)}>Open the log</button>
            </>
          ) : (
            <>
              <p>{description}</p>
              {phase === "loading" ? <div className="depth" role="status"><b style={{ width: `${depth * 100}%` }} /><span>{Math.round(depth * 3811).toLocaleString("en-US")} m down</span></div>
                : <div className="row"><button className="brass" onClick={enter} autoFocus>Step inside</button><button className="plain" onClick={openLog}>Book a stay</button></div>}
            </>
          )}
        </section>
      )}

      {phase === "inside" && (
        <>
          <nav className="hud" aria-label="Room controls">
            {view && !open && <button className="plain" onClick={() => engine.current?.leave()}>{view === "telescope" || view === "slate" ? "Step back" : "Get up"}</button>}
            <button className="plain" onClick={() => { const m = !muted; setMuted(m); engine.current?.audio.setMuted(m); }} aria-pressed={muted}>{muted ? "Sound off" : "Sound on"}</button>
            <button className="brass" onClick={openLog}>Book a stay</button>
          </nav>
          <p className={`hint ${hint && !view && !open ? "on" : ""}`}>Drag to look. Click the floor or use <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> to walk. Click things to use them.</p>
          {view === "telescope" && !open && <p className="hint on">Drag to aim. Scroll to zoom.</p>}
          <p className={`caption ${caption && !open ? "on" : ""}`} aria-live="polite">{caption}</p>
        </>
      )}

      {open && <Ledger price={price} onClose={close} onChange={refreshBoards} />}
    </main>
  );
}
