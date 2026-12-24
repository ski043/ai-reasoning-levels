"use client";

import React, { useCallback, useRef, useState } from "react";
import { roomAudio } from "@/lib/audio";
import BookingDrawer from "./BookingDrawer";
import ChristmasRoomScene, {
  CameraPresetId,
  RoomSceneHandle,
} from "./ChristmasRoomScene";

export default function HotelRoomApp() {
  const sceneRef = useRef<RoomSceneHandle | null>(null);
  const [lightsOn, setLightsOn] = useState(true);
  const [surpriseActive, setSurpriseActive] = useState(false);
  const [surpriseCount, setSurpriseCount] = useState(0);
  const [muted, setMuted] = useState(false);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [hoverLabel, setHoverLabel] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 4200);
  }, []);

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    roomAudio.setMuted(next);
  };

  const handlePreset = (id: CameraPresetId) => {
    sceneRef.current?.goToPreset(id);
  };

  return (
    <main className="room-viewport">
      <ChristmasRoomScene
        lightsOn={lightsOn}
        onLightsChange={setLightsOn}
        onSurpriseStateChange={(active, count) => {
          setSurpriseActive(active);
          setSurpriseCount(count);
        }}
        onOpenBooking={() => setBookingOpen(true)}
        onHoverLabelChange={setHoverLabel}
        onToast={showToast}
        sceneRef={sceneRef}
      />

      {/* Top HUD */}
      <div className="hud-top">
        <div className="room-badge">
          <h1>The St. Nicholas Observatory</h1>
          <p>Suite 47 · Drag to look · WASD / Arrows to walk · Click objects to interact</p>
        </div>

        <div className="hud-actions">
          <button
            type="button"
            className="hud-btn"
            onClick={() => sceneRef.current?.toggleLights()}
            title="Toggle room lights (or click the brass wall switch / press L)"
          >
            {lightsOn ? "Lights: On" : "Lights: Off"}
          </button>

          <button
            type="button"
            className={`hud-btn hud-btn-red ${surpriseActive ? "is-active" : ""}`}
            onClick={() => {
              sceneRef.current?.goToPreset("overview");
              sceneRef.current?.triggerSurprise();
            }}
            title="Press the Red Button on the mantel for a Christmas surprise"
          >
            {surpriseActive
              ? "Surprise Active!"
              : surpriseCount > 0
              ? "Press Red Button Again"
              : "Red Button"}
          </button>

          <button
            type="button"
            className="hud-btn"
            onClick={handleToggleMute}
            title="Mute or unmute room audio"
          >
            {muted ? "Sound: Off" : "Sound: On"}
          </button>

          <button
            type="button"
            className="hud-btn hud-btn-gold"
            onClick={() => setBookingOpen(true)}
          >
            Book Room
          </button>
        </div>
      </div>

      {/* Hover Tooltip */}
      {hoverLabel && !bookingOpen && (
        <div className="hover-pill">{hoverLabel}</div>
      )}

      {/* Toast Message */}
      {toast && <div className="toast-pill">{toast}</div>}

      {/* Bottom Camera Presets */}
      <nav className="preset-bar" aria-label="Room viewpoints">
        <button type="button" onClick={() => handlePreset("overview")}>
          Overview
        </button>
        <button type="button" onClick={() => handlePreset("window")}>
          Snowy Window
        </button>
        <button type="button" onClick={() => handlePreset("fireplace")}>
          Fireplace & Red Button
        </button>
        <button type="button" onClick={() => handlePreset("tree")}>
          Tree & Train
        </button>
        <button type="button" onClick={() => handlePreset("switch")}>
          Light Switch & Desk
        </button>
      </nav>

      {/* Booking Drawer */}
      <BookingDrawer open={bookingOpen} onClose={() => setBookingOpen(false)} />
    </main>
  );
}
