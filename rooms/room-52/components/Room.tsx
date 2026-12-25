"use client";

// The page around the 3D room: title card, toolbar, captions, the guest ledger
// and the letter. The room itself lives in engine/.

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Booking, Engine, EngineEvents, Panel } from "@/engine/engine";
import { addDays, api, money, todayUtc, type RoomInfo } from "@/lib/client/api";
import { Ledger, loadStays, saveStays } from "./Ledger";
import { Letter } from "./Letter";

type Phase = "loading" | "ready" | "inside" | "failed";

const VIEW_BUTTONS = [
  ["room", "Room"],
  ["window", "Window"],
  ["globe", "Snow globe"],
  ["fire", "Fireside"],
  ["desk", "Desk"],
] as const;

const LEDGER_SPACE = 440;

export function Room() {
  const viewport = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [progress, setProgress] = useState(0);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [surprising, setSurprising] = useState(false);
  const [lights, setLights] = useState(true);
  const [music, setMusic] = useState(false);
  const [muted, setMuted] = useState(false);
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [stays, setStays] = useState<string[]>([]);

  // ── the 3D room ──
  useEffect(() => {
    const host = viewport.current!;
    // a canvas of our own per mount: a disposed renderer can't be reused
    const canvas = document.createElement("canvas");
    canvas.className = "scene";
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", "The Snow Globe Suite, in 3D");
    host.appendChild(canvas);

    let gone = false;
    let made: Engine | null = null;
    let captionTimer = 0;
    const events: EngineEvents = {
      hover: setHover,
      open: (which, id) => {
        setFocus(id ?? null);
        setPanel(which);
      },
      caption: (text, seconds = 3) => {
        window.clearTimeout(captionTimer);
        setCaption(text);
        if (text) captionTimer = window.setTimeout(() => setCaption(""), seconds * 1000);
      },
      surprise: (active) => {
        setSurprising(active);
        if (active) setPanel(null);
      },
      lights: setLights,
      music: setMusic,
    };

    import("@/engine/engine")
      .then(({ Engine }) => (gone ? null : Engine.create(canvas, events, (f) => !gone && setProgress(f))))
      .then((created) => {
        if (!created) return;
        if (gone) {
          created.dispose();
          return;
        }
        made = created;
        engine.current = created;
        if (window.location.search.includes("debug")) {
          (window as unknown as { __room?: unknown }).__room = { ...created.debug(), engine: created };
        }
        setPhase("ready");
      })
      .catch((error) => {
        console.error(error);
        if (!gone) setPhase("failed");
      });

    return () => {
      gone = true;
      window.clearTimeout(captionTimer);
      made?.dispose();
      engine.current = null;
      canvas.remove();
    };
  }, []);

  // ── the hotel's books ──
  const refresh = useCallback(async () => {
    try {
      const today = todayUtc();
      const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
      const monday = addDays(today, -weekday);
      const [all, nights] = await Promise.all([api.bookings(), api.availability(monday, addDays(monday, 35))]);
      setBookings(all);
      engine.current?.setHotel({ today, nights, bookings: all });
    } catch {
      // the next round will try again
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 4000);
    const wake = () => !document.hidden && void refresh();
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", wake);
    };
    // `phase` is listed so a freshly built room is dressed at once
  }, [refresh, phase]);

  useEffect(() => {
    setStays(loadStays());
    api.room().then(setRoom, () => undefined);
  }, []);

  const remember = useCallback((id: string) => {
    setStays((list) => {
      if (list.includes(id)) return list;
      const next = [...list, id];
      saveStays(next);
      return next;
    });
  }, []);
  const forget = useCallback((id: string) => {
    setStays((list) => {
      const next = list.filter((x) => x !== id);
      saveStays(next);
      return next;
    });
  }, []);

  const show = useCallback((booking: Booking) => engine.current?.show(booking.status), []);

  // keep the view clear of the open ledger
  useEffect(() => {
    const fit = () => engine.current?.setInset(panel === "ledger" && window.innerWidth > 2 * LEDGER_SPACE ? LEDGER_SPACE : 0);
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [panel]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && setPanel(null);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const enter = (withSound: boolean) => {
    engine.current?.enter(withSound);
    setMuted(!withSound);
    setPhase("inside");
  };

  const openLedger = () => {
    setFocus(null);
    setPanel("ledger");
    engine.current?.goTo("desk");
  };

  const toggleSound = () => {
    engine.current?.setMuted(!muted);
    setMuted(!muted);
  };

  const follow = (e: ReactPointerEvent) => {
    const node = tip.current;
    if (!node) return;
    const flip = e.clientX + node.offsetWidth + 24 > window.innerWidth;
    const x = flip ? e.clientX - node.offsetWidth - 12 : e.clientX + 14;
    node.style.transform = `translate(${x}px, ${e.clientY + 18}px)`;
  };

  return (
    <main className={`stage${surprising ? " surprising" : ""}${panel === "ledger" ? " with-ledger" : ""}`} onPointerMove={follow}>
      <div ref={viewport} className="viewport" />

      {(phase === "loading" || phase === "ready") && (
        <section className="card">
          <p className="kicker">Christmas at the hotel · Room 52</p>
          <h1>The Snow Globe Suite</h1>
          <p>A cabin, a fire, a sleeping cat. And on the table, a snow globe that looks strangely familiar.</p>
          {phase === "loading" ? (
            <div className="progress" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-label="Loading the room">
              <div style={{ width: `${Math.round(progress * 100)}%` }} />
              <span>Lighting the fire…</span>
            </div>
          ) : (
            <div className="enter">
              <button type="button" className="primary" onClick={() => enter(true)}>Come in</button>
              <button type="button" onClick={() => enter(false)}>Come in quietly</button>
            </div>
          )}
          <p className="keys">Drag to look around · <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> to walk · click on things</p>
        </section>
      )}

      {phase === "failed" && !panel && (
        <section className="card">
          <p className="kicker">Room 52</p>
          <h1>The Snow Globe Suite</h1>
          <p>The room couldn’t be opened in 3D. It needs a browser with WebGL 2; if yours has it, reloading may help. The front desk is still open.</p>
          <div className="enter">
            <button type="button" className="primary" onClick={() => setPanel("ledger")}>Open the guest ledger</button>
          </div>
        </section>
      )}

      {phase === "inside" && (
        <>
          <div className="brand">
            <strong>The Snow Globe Suite</strong>
            <span>Room 52{room ? ` · ${money(room.pricePerNight)} a night` : ""}</span>
          </div>
          <p className="hint">Drag to look · WASD or arrows to walk · click on things</p>
          <nav className="toolbar" aria-label="Room controls">
            <div className="group">
              {VIEW_BUTTONS.map(([view, label]) => (
                <button key={view} type="button" onClick={() => engine.current?.goTo(view)}>{label}</button>
              ))}
            </div>
            <div className="group">
              <button type="button" aria-pressed={lights} onClick={() => engine.current?.toggleLights()}>Lamps {lights ? "on" : "off"}</button>
              <button type="button" aria-pressed={music} onClick={() => engine.current?.toggleMusic()}>Music box {music ? "on" : "off"}</button>
              <button type="button" aria-pressed={!muted} onClick={toggleSound}>Sound {muted ? "off" : "on"}</button>
              <button type="button" className="primary" onClick={openLedger}>Book this room</button>
            </div>
          </nav>
        </>
      )}

      <div className="bars" aria-hidden="true">
        <i />
        <i />
      </div>
      <p className="caption" aria-live="polite">{caption}</p>
      <div ref={tip} className={`tip${hover && phase === "inside" && !surprising ? " on" : ""}`}>{hover}</div>

      {panel === "ledger" && (
        <Ledger
          room={room}
          bookings={bookings}
          stays={stays}
          focus={focus}
          refresh={refresh}
          remember={remember}
          forget={forget}
          show={show}
          close={() => setPanel(null)}
        />
      )}
      {panel === "letter" && <Letter close={() => setPanel(null)} />}
    </main>
  );
}
