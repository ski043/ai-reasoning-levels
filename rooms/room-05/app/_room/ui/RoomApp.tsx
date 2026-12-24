"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { addDays, utcDate } from "@/lib/dates";
import type { Phase, Room, View } from "../scene/room";
import { api } from "./api";
import TideTable from "./TideTable";

export default function RoomApp() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const room = useRef<Room | null>(null);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [inside, setInside] = useState(false);
  const [broken, setBroken] = useState<string | null>(null);
  const [view, setView] = useState<View>("walk");
  const [phase, setPhase] = useState<Phase>("deep");
  const [light, setLight] = useState(true);
  const [muted, setMuted] = useState(false);
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null);
  const [table, setTable] = useState(false);
  const [pick, setPick] = useState<{ date: string } | null>(null);

  const nights = useCallback(async () => {
    const t = utcDate(Date.now());
    try { room.current?.setNights(await api.nights(t, addDays(t, 14))); } catch { /* the moons keep their last state */ }
  }, []);

  useEffect(() => {
    let r: Room | null = null, dead = false;
    const el = canvas.current!;
    (async () => {
      try {
        const { Room } = await import("../scene/room");
        if (dead) return;
        r = new Room(el, {
          hover(text, x, y) {
            const l = label.current;
            if (!l) return;
            l.style.opacity = text ? "1" : "0";
            if (text) { if (l.textContent !== text) l.textContent = text; l.style.transform = `translate(${Math.min(x + 16, innerWidth - l.offsetWidth - 12)}px, ${Math.min(y + 18, innerHeight - 44)}px)`; }
          },
          view(v) { setView(v); setTable(v === "desk"); },
          phase: setPhase, light: setLight,
          night(date) { setPick({ date }); room.current?.go("desk"); },
          say(text) { setToast({ text, n: Date.now() }); },
          lost() { setBroken("The picture was lost. Reload the page to come back in."); },
        });
        room.current = r;
        (window as unknown as { __room: Room }).__room = r;
        await r.load(setProgress);
        if (dead) return;
        setReady(true); void nights();
      } catch (e) {
        console.error(e);
        if (!dead) setBroken("This browser could not draw the room in 3D. You can still book it.");
      }
    })();
    const poll = setInterval(nights, 12000);
    return () => { dead = true; clearInterval(poll); r?.dispose(); room.current = null; };
  }, [nights]);

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 5200); return () => clearTimeout(t); }, [toast]);
  const enter = useCallback(() => { setInside(true); room.current?.enter(); }, []);
  useEffect(() => {
    if (!ready || inside) return;
    const k = (e: KeyboardEvent) => { if ((e.key === "Enter" || e.key === " ") && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); enter(); } };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [ready, inside, enter]);

  const go = (v: View) => { setInside(true); if (view === v) room.current?.leave(); else room.current?.go(v); };
  const book = () => { if (broken) { setTable((t) => !t); return; } go("desk"); };
  const closeTable = () => { setTable(false); if (!broken) room.current?.leave(); canvas.current?.focus(); };
  const buttonText = phase === "deep" ? "Red button" : phase === "falling" ? "Draining…" : phase === "low" ? "Call the sea back" : "Here it comes…";

  return (
    <main>
      <canvas ref={canvas} tabIndex={0} aria-label="A hotel room at the bottom of the ocean. Drag to look around, use W A S D or the arrow keys to walk, or use the buttons below." />
      <div ref={label} className="tip" aria-hidden="true" />

      {view === "telescope" && (
        <div className="scope">
          <p>{phase === "low" ? "There it is." : "Water, all the way up. It is a good telescope for a different room, or a different tide."}</p>
        </div>
      )}

      {!inside && !broken && (
        <div className="door">
          <h1>Low Tide</h1>
          <p>Room 05. The only room on the ocean floor<br />with a view of the moon.</p>
          {ready ? <button className="enter" onClick={enter} autoFocus>Come in</button> : <div className="bar" role="progressbar" aria-label="Loading the room" aria-valuenow={Math.round(progress * 100)}><i style={{ transform: `scaleX(${progress})` }} /></div>}
          <small>Best with sound. Drag to look, click the floor or use WASD to walk.</small>
        </div>
      )}
      {broken && <div className="door"><h1>Low Tide</h1><p>{broken}</p><div className="row"><button className="enter" onClick={() => location.reload()}>Reload</button><button className="enter" onClick={() => setTable(true)}>Book the room</button></div></div>}

      {inside && !broken && (
        <nav className={table ? "bar-nav beside" : "bar-nav"} aria-label="Things in the room">
          <button onClick={() => room.current?.toggleLight()} aria-pressed={light}>{light ? "Light off" : "Light on"}</button>
          <button className="red" onClick={() => { if (view === "bed" || view === "desk") room.current?.go("window"); room.current?.pressButton(); }} disabled={phase === "falling" || phase === "returning"}>{buttonText}</button>
          <button onClick={() => go("window")} aria-pressed={view === "window"}>Window</button>
          <button onClick={() => go("telescope")} aria-pressed={view === "telescope"}>Telescope</button>
          <button onClick={() => go("bed")} aria-pressed={view === "bed"}>Bed</button>
          {view !== "walk" && view !== "desk" && <button onClick={() => room.current?.leave()}>Get up</button>}
          <button onClick={() => { setMuted(!muted); room.current?.setMuted(!muted); }} aria-pressed={!muted}>{muted ? "Sound on" : "Sound off"}</button>
          <button className="book" onClick={book} aria-expanded={table}>{table ? "Leave the desk" : "Book this room"}</button>
        </nav>
      )}
      <div className="say" role="status" aria-live="polite">{toast && <p key={toast.n}>{toast.text}</p>}</div>

      <TideTable open={table} pickDate={pick} onClose={closeTable} onChanged={nights}
        onSound={(k) => { const a = room.current?.audio; if (k === "page") a?.page(); else a?.chime(k); }} />
    </main>
  );
}
