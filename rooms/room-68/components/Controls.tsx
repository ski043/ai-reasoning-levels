"use client";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Mode } from "@/scene/time";
import type { Place } from "@/scene/world";
import { money } from "./desk/format";

interface Props {
  places: Place[];
  mode: Mode;
  lamps: boolean;
  audible: boolean;
  telescope: boolean;
  price: number | null;
  deskOpen: boolean;
  onGo: (id: string) => void;
  onLamps: () => void;
  onSound: () => void;
  onPress: () => void;
  onDesk: () => void;
  onLeaveTelescope: () => void;
}

export function Controls(p: Props) {
  const [menu, setMenu] = useState(false);
  const [hint, setHint] = useState(true);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setHint(false), 9000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [menu]);

  return (
    <>
      <p className={`hint${hint && p.mode === "still" && !p.telescope && !p.deskOpen ? " on" : ""}`}>Drag to look, click to walk. The button under the clock is real.</p>
      <div className="controls">
        <div className="walkto" ref={box} onKeyDown={(e) => { if (e.key === "Escape") setMenu(false); }}>
          {menu && (
            <ul id="places">
              {p.places.map((place) => (
                <li key={place.id}><button type="button" onClick={() => { setMenu(false); p.onGo(place.id); }}>{place.name}</button></li>
              ))}
              <li className="apart"><button type="button" disabled={p.mode !== "still"} onClick={() => { setMenu(false); p.onPress(); }}>Press the red button</button></li>
            </ul>
          )}
          <button type="button" className="chip" aria-expanded={menu} aria-controls="places" onClick={() => setMenu(!menu)}>Walk to</button>
        </div>
        <Toggle on={p.lamps} label={p.lamps ? "Turn the lights off" : "Turn the lights on"} onClick={p.onLamps}>
          <path d="M10 2.5a5 5 0 0 0-3 9c.6.5 1 1.2 1 2h4c0-.8.4-1.5 1-2a5 5 0 0 0-3-9ZM8 16h4M8.7 18h2.6" />
        </Toggle>
        <Toggle on={p.audible} label={p.audible ? "Turn the sound off" : "Turn the sound on"} onClick={p.onSound}>
          <path d="M3 7.5h3l4-3.5v12l-4-3.5H3zM13 7.2a4 4 0 0 1 0 5.6M15.2 5a7 7 0 0 1 0 10" />
        </Toggle>
      </div>
      {p.telescope && <button type="button" className="chip step-back" onClick={p.onLeaveTelescope}>Step back from the telescope</button>}
      <button type="button" className="reserve" onClick={p.onDesk} hidden={p.deskOpen}>
        Reserve this room
        {p.price !== null && <span>{money(p.price)} a night</span>}
      </button>
    </>
  );
}

function Toggle({ on, label, onClick, children }: { on: boolean; label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`chip round${on ? "" : " off"}`} aria-label={label} title={label} onClick={onClick}>
      <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
        {!on && <path d="M3 3l14 14" />}
      </svg>
    </button>
  );
}
