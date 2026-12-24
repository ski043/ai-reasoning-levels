"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadNights, prettyDate, today, addDays } from "./api";
import { LogBook } from "./LogBook";
import type { RoomScene } from "./scene";

export default function Experience() {
  const canvas = useRef<HTMLCanvasElement>(null), scene = useRef<RoomScene | null>(null), tip = useRef<HTMLDivElement>(null), capTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [progress, setProgress] = useState(0), [entered, setEntered] = useState(false), [book, setBook] = useState(false), [caption, setCaption] = useState(""), [scope, setScope] = useState(false), [seated, setSeated] = useState(false), [muted, setMuted] = useState(false), [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true, made: RoomScene | undefined;
    const say = (t: string) => { setCaption(t); clearTimeout(capTimer.current); capTimer.current = setTimeout(() => setCaption(""), 6500); };
    import("./scene").then((m) => m.createScene(canvas.current!, {
      progress: (p) => live && setProgress(p), caption: say, book: () => setBook(true), scope: setScope, posture: setSeated,
      hover: (l, x, y) => { const t = tip.current; if (!t) return; if (l === null) { t.style.opacity = "0"; return; } if (t.textContent !== l) t.textContent = l; t.style.opacity = "1"; t.style.transform = `translate(${Math.min(x + 18, innerWidth - t.offsetWidth - 12)}px, ${Math.min(y + 18, innerHeight - 48)}px)`; },
    })).then((s) => { if (!s) return; if (!live) return s.dispose(); made = s; scene.current = s; (window as unknown as { __room: RoomScene }).__room = s; void refresh(); }).catch((e) => { console.error(e); if (live) setFailed(true); });
    const timer = setInterval(() => void refresh(), 20000);
    return () => { live = false; clearInterval(timer); clearTimeout(capTimer.current); made?.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refresh = useCallback(async () => { try { const n = await loadNights(today(), addDays(today(), 180)); const free = n.find((x) => x.available); scene.current?.setBoard({ tonight: n[0].available, next: free ? prettyDate(free.date) : null }); } catch { /* the board keeps its last state */ } }, []);
  useEffect(() => scene.current?.setUi(book), [book]);
  const close = useCallback(() => { setBook(false); scene.current?.page(); void refresh(); }, [refresh]);

  return (
    <main className="room">
      <canvas ref={canvas} aria-label="A 3D room in the lantern of a sunken lighthouse" />
      <div className="vignette" /><div className={`scope ${scope ? "on" : ""}`} />
      <div ref={tip} className="tip" />
      <p className={`caption ${caption && !book ? "on" : ""}`} role="status">{caption}</p>
      {entered && !book && (
        <nav className="hud">
          {seated && <button onClick={() => scene.current?.stand()}>{scope ? "Step away" : "Stand up"}</button>}
          <button onClick={() => { scene.current?.page(); setBook(true); }}>Stays &amp; bookings</button>
          <button aria-pressed={muted} onClick={() => { scene.current?.mute(!muted); setMuted(!muted); }}>{muted ? "Sound off" : "Sound on"}</button>
        </nav>
      )}
      {book && <LogBook onClose={close} onDone={() => { scene.current?.bell(); void refresh(); }} />}
      <section className={`title ${entered ? "gone" : ""}`} aria-hidden={entered}>
        <h1>The Drowned Light</h1>
        <p>This lighthouse sank in 1911. The lamp never went out, so the hotel put a bed under it.</p>
        {failed ? <><p className="fail">The 3D room needs WebGL, which this browser could not start. You can still book it.</p><button onClick={() => { setEntered(true); setBook(true); }}>Open the log book</button></> : (
          <button disabled={progress < 1 || entered} onClick={() => { scene.current?.enter(); setEntered(true); }}>{progress < 1 ? <>Descending <i style={{ transform: `scaleX(${progress})` }} /></> : "Come in"}</button>
        )}
        <small>Drag to look. Walk with W A S D or click the floor. Click things to touch them.</small>
      </section>
    </main>
  );
}
