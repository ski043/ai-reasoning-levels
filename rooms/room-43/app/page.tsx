"use client";

import { useRef, useState } from "react";
import { OceanRoomCanvas, OceanRoomHandle, ViewPreset } from "@/components/OceanRoomCanvas";
import { BookingPanel } from "@/components/BookingPanel";

const PRESET_ITEMS: Array<{ id: ViewPreset; label: string }> = [
  { id: "overview", label: "Suite" },
  { id: "dome", label: "Dome Window" },
  { id: "console", label: "Control Console" },
  { id: "desk", label: "Concierge Desk" },
];

const SURPRISE_NAMES = [
  "Bioluminescent Cyan Leviathan gliding past the dome…",
  "Royal Hadal Violet Leviathan answering the sonar lure…",
  "Hydrothermal Amber Leviathan sweeping across the trench…",
];

export default function Page() {
  const roomRef = useRef<OceanRoomHandle | null>(null);
  const [lightsOn, setLightsOn] = useState(true);
  const [surpriseActive, setSurpriseActive] = useState(false);
  const [surpriseVariant, setSurpriseVariant] = useState(0);
  const [muted, setMuted] = useState(false);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [activePreset, setActivePreset] = useState<ViewPreset>("overview");

  function handlePreset(preset: ViewPreset) {
    setActivePreset(preset);
    roomRef.current?.goToPreset(preset);
  }

  return (
    <main className="room-shell">
      <OceanRoomCanvas
        ref={roomRef}
        lightsOn={lightsOn}
        onLightsChange={setLightsOn}
        onSurpriseStateChange={(active, variant) => {
          setSurpriseActive(active);
          if (active) setSurpriseVariant(variant);
        }}
        onOpenBooking={() => setBookingOpen(true)}
        muted={muted}
      />

      <header className="hud-top">
        <div className="suite-badge">
          <h1>The Bathysphere Suite</h1>
          <div className="suite-meta">
            Depth -3,812 m · {lightsOn ? "Warm Cabin Lights" : "Abyssal Bioluminescence"}
          </div>
        </div>

        <div className="hud-actions">
          <button
            type="button"
            className="hud-btn"
            onClick={() => roomRef.current?.toggleLights()}
          >
            {lightsOn ? "Lights: On" : "Lights: Off"}
          </button>

          <button
            type="button"
            className="hud-btn hud-btn-red"
            disabled={surpriseActive}
            onClick={() => roomRef.current?.pressRedButton()}
          >
            {surpriseActive ? "Sonar Active…" : "Press Red Button"}
          </button>

          <button
            type="button"
            className="hud-btn"
            onClick={() => setMuted((m) => !m)}
          >
            {muted ? "Sound: Off" : "Sound: On"}
          </button>

          <button
            type="button"
            className="hud-btn hud-btn-book"
            onClick={() => setBookingOpen(true)}
          >
            Reservations
          </button>
        </div>
      </header>

      {surpriseActive && (
        <div className="surprise-toast" role="status">
          {SURPRISE_NAMES[surpriseVariant % SURPRISE_NAMES.length]}
        </div>
      )}

      <footer className="hud-bottom">
        <nav className="preset-bar" aria-label="Camera viewpoints">
          {PRESET_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`preset-btn ${activePreset === item.id ? "preset-btn-active" : ""}`}
              onClick={() => handlePreset(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="controls-hint">
          Drag to look · Scroll to zoom · WASD to walk · Click the switch, red button, or desk
        </div>
      </footer>

      <BookingPanel open={bookingOpen} onClose={() => setBookingOpen(false)} />
    </main>
  );
}
