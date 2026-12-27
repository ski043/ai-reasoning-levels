"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PlaceId, Room } from "@/room3d/engine";
import type { Booking } from "@/lib/booking/types";
import Ledger from "./Ledger";

const PLACES: [PlaceId, string][] = [
  ["clock", "The great clock"],
  ["balcony", "The balcony"],
  ["button", "The red button"],
  ["ledger", "The guest register"],
  ["fire", "The fireside"],
  ["bed", "The bed"],
];

export default function HotelRoom() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const room = useRef<Room | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [dark, setDark] = useState(false);
  const [entered, setEntered] = useState(false);
  const [clock, setClock] = useState({ label: "23:58:15", left: 105 });
  const [hover, setHover] = useState<{ label: string; x: number; y: number } | null>(null);
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [ledger, setLedger] = useState(false);
  const [places, setPlaces] = useState(false);
  const [help, setHelp] = useState(false);
  const [lights, setLights] = useState(true);
  const [muted, setMuted] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [surprise, setSurprise] = useState(false);

  /** Writes the real upcoming guests into the register lying on the desk. */
  const readRegister = useCallback(async () => {
    try {
      const data: { bookings: Booking[] } = await (await fetch("/api/bookings", { cache: "no-store" })).json();
      const today = new Date().toISOString().slice(0, 10);
      const lines = data.bookings
        .filter((b) => b.status === "confirmed" && b.checkOut > today)
        .sort((a, b) => a.checkIn.localeCompare(b.checkIn))
        .map((b) => `${new Date(`${b.checkIn}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}  ${b.guestName}`);
      room.current?.drawRegister(lines);
    } catch {}
  }, []);

  useEffect(() => {
    let gone = false;
    void import("@/room3d/engine").then(({ createRoom }) => {
      if (gone || !canvas.current) return;
      room.current = createRoom(canvas.current, {
        onReady: () => {
          setReady(true);
          void readRegister();
        },
        onError: setError,
        onClock: (label, left) => setClock({ label, left }),
        onHover: (label, x, y) => setHover(label ? { label, x, y } : null),
        onToast: (text) => setToast({ text, key: Date.now() }),
        onLedger: () => setLedger(true),
        onLights: setLights,
        onBanner: setBanner,
        onZoom: setZoomed,
        onSurprise: setSurprise,
        onPicture: (visible) => setDark(!visible),
      });
      (window as unknown as { room73?: Room }).room73 = room.current;
    });
    const poll = setInterval(readRegister, 15_000);
    return () => {
      gone = true;
      clearInterval(poll);
      room.current?.dispose();
      room.current = null;
    };
  }, [readRegister]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5500);
    return () => clearTimeout(timer);
  }, [toast]);

  const mute = useCallback(() => {
    setMuted((old) => {
      room.current?.setMuted(!old);
      return !old;
    });
  }, []);

  useEffect(() => {
    if (!entered) return;
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if ((e.target as HTMLElement).closest?.("input, textarea, [data-ui-panel]")) return;
      if (e.code === "KeyB") setLedger(true);
      if (e.code === "KeyM") mute();
      if (e.code === "KeyH") setHelp((v) => !v);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [entered, mute]);

  const enter = () => {
    room.current?.enter();
    setEntered(true);
    setHelp(true);
    canvas.current?.focus();
  };

  useEffect(() => {
    if (!help) return;
    const timer = setTimeout(() => setHelp(false), 14_000);
    return () => clearTimeout(timer);
  }, [help]);

  const closeLedger = useCallback(() => {
    setLedger(false);
    canvas.current?.focus();
  }, []);

  return (
    <main>
      <canvas ref={canvas} tabIndex={0} aria-label="Room 73, a three-dimensional hotel room. Drag to look around, use W A S D to walk." />

      {!entered && (
        <div className="welcome">
          <div className="card">
            <p className="kicker">The hotel presents</p>
            <h1>
              <span>Room 73</span>
              The Last Minute
            </h1>
            <p>
              It is New Year’s Eve, and your room is <em>behind the great clock</em> of the hotel tower — so from in here,
              time reads backwards. There are two minutes left of the old year.
            </p>
            <p className="rule">On the pedestal is a red button. You can guess what it says.</p>
            <ul>
              <li><b>Drag</b> to look</li>
              <li><b>W A S D</b> or click the floor to walk</li>
              <li><b>Click</b> anything that answers</li>
            </ul>
            {error ? (
              <p className="warn">{error}</p>
            ) : (
              <button className="enter" disabled={!ready} onClick={enter}>
                {ready ? "Open the door" : "Lighting the fire…"}
              </button>
            )}
            <p className="small">Best with sound.</p>
          </div>
        </div>
      )}

      {entered && (
        <>
          <div className={`clock ${clock.left > 0 && clock.left <= 10 ? "soon" : ""}`}>
            <b>{clock.label}</b>
            <span>{surprise ? "time is standing still" : clock.left > 0 ? "New Year’s Eve" : "New Year’s Day"}</span>
          </div>

          <div className="toolbar">
            <button className="primary" onClick={() => setLedger(true)}>
              Reserve this room <kbd>B</kbd>
            </button>
            <div className="menu">
              <button onClick={() => setPlaces((v) => !v)} aria-expanded={places}>
                Take me to…
              </button>
              {places && (
                <ul>
                  {PLACES.map(([id, label]) => (
                    <li key={id}>
                      <button
                        onClick={() => {
                          room.current?.goTo(id);
                          setPlaces(false);
                          canvas.current?.focus();
                        }}
                      >
                        {label}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button onClick={() => room.current?.toggleLights()} aria-pressed={lights}>
              Lamps {lights ? "on" : "off"} <kbd>L</kbd>
            </button>
            <button onClick={mute} aria-pressed={!muted}>
              Sound {muted ? "off" : "on"} <kbd>M</kbd>
            </button>
            <button onClick={() => setHelp((v) => !v)} aria-label="How to move">
              ?
            </button>
          </div>

          {help && (
            <div className="help">
              <b>Drag</b> look · <b>W A S D</b> walk · <b>Shift</b> hurry · <b>← →</b> turn · <b>click</b> floor to stroll, things to use them
            </div>
          )}
          {dark && (
            <div className="dark" role="alert">
              <p>The picture went out. It usually comes back by itself.</p>
              <button onClick={() => location.reload()}>Reload the room</button>
            </div>
          )}
          {banner && (
            <div key={banner} className={`banner ${banner.length > 2 ? "year" : ""}`} aria-live="polite">
              {banner.length > 2 && <small>Happy New Year</small>}
              {banner}
            </div>
          )}
          {toast && (
            <div key={toast.key} className="toast" role="status">
              {toast.text}
            </div>
          )}
          {zoomed && <div className="scope" />}
          {hover && !ledger && (
            <div className="hover" style={{ left: hover.x, top: hover.y }}>
              {hover.label}
            </div>
          )}
        </>
      )}

      {ledger && (
        <Ledger
          onClose={closeLedger}
          onChanged={(celebrate) => {
            if (celebrate) room.current?.celebrate();
            void readRegister();
          }}
        />
      )}
    </main>
  );
}
