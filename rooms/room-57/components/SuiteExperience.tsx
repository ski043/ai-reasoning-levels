"use client";

import React, { useEffect, useRef, useState } from "react";
import { BookingDrawer } from "./BookingDrawer";
import { RoomEngine } from "./scene/RoomEngine";
import type { RoomUiState, ViewpointId } from "./scene/types";

const INITIAL_UI_STATE: RoomUiState = {
  lightsOn: true,
  doorsOpen: false,
  onBalcony: false,
  musicPlaying: true,
  audioMuted: false,
  telescopeActive: false,
  midnightActive: false,
  midnightCount: 0,
  clockDisplay: "23:59:42",
  activeViewpoint: "lounge",
  hovered: null,
};

const VIEWPOINT_BUTTONS: Array<{ id: ViewpointId; label: string }> = [
  { id: "lounge", label: "Lounge" },
  { id: "window", label: "Window" },
  { id: "balcony", label: "Balcony" },
  { id: "redButton", label: "Red button" },
  { id: "bed", label: "Bed" },
  { id: "concierge", label: "Concierge" },
];

export function SuiteExperience() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RoomEngine | null>(null);
  const [ui, setUi] = useState<RoomUiState>(INITIAL_UI_STATE);
  const [bookingOpen, setBookingOpen] = useState(false);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new RoomEngine(el, {
      onStateChange: (next) => setUi(next),
      onOpenBooking: () => setBookingOpen(true),
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  return (
    <main className="suite-viewport">
      {/* Full-window 3D WebGL Canvas */}
      <div
        ref={mountRef}
        className="canvas-mount"
        aria-label="Interactive 3D view of Suite 57 — The Midnight Observatory"
      />

      {/* Brass Observatory Telescope Vignette Overlay */}
      {ui.telescopeActive && (
        <div className="telescope-overlay" aria-live="polite">
          <div className="telescope-lens-ring" />
          <div className="telescope-crosshair-h" />
          <div className="telescope-crosshair-v" />
          <button
            type="button"
            className="telescope-exit-btn"
            onClick={() => engineRef.current?.exitTelescope()}
          >
            Step back from telescope (Esc)
          </button>
        </div>
      )}

      {/* Midnight Finale Toast */}
      {ui.midnightActive && (
        <div className="midnight-banner" aria-live="polite">
          <div className="midnight-banner-time">{ui.clockDisplay}</div>
          <div className="midnight-banner-title">
            {ui.clockDisplay === "00:00:00"
              ? "Happy New Year from Suite 57"
              : "Countdown to midnight"}
          </div>
        </div>
      )}

      {/* Top HUD Bar */}
      <header className="hud-top">
        <div className="suite-badge">
          <span className="suite-badge-name">Suite 57 · Midnight Observatory</span>
          <span className="suite-badge-sep" aria-hidden="true">
            ·
          </span>
          <span className="suite-badge-clock">{ui.clockDisplay}</span>
          {ui.onBalcony && (
            <span className="suite-location-pill">On the balcony</span>
          )}
        </div>

        <div className="hud-actions">
          <button
            type="button"
            className={`hud-pill ${!ui.lightsOn ? "hud-pill-night" : ""}`}
            onClick={() => engineRef.current?.toggleLights()}
            title="Toggle room light switch (L)"
          >
            {ui.lightsOn ? "Lights on" : "Stargazer mode"}
          </button>

          <button
            type="button"
            className="hud-pill"
            onClick={() => engineRef.current?.toggleDoors()}
            title="Open or close French balcony doors"
          >
            {ui.doorsOpen ? "Close balcony" : "Open balcony"}
          </button>

          <button
            type="button"
            className="hud-pill"
            onClick={() => engineRef.current?.toggleAudioMute()}
            title="Mute or unmute ambient sound & effects"
          >
            {ui.audioMuted ? "Sound muted" : "Sound on"}
          </button>

          <button
            type="button"
            className="hud-cta"
            onClick={() => setBookingOpen(true)}
          >
            Book suite · $457/night
          </button>
        </div>
      </header>

      {/* Contextual 3D Hover Tooltip */}
      {ui.hovered && !bookingOpen && !ui.telescopeActive && (
        <div className="hover-tooltip" role="status">
          <span className="hover-tooltip-label">{ui.hovered.label}</span>
          <span className="hover-tooltip-hint">{ui.hovered.hint}</span>
        </div>
      )}

      {/* Bottom Viewpoint Navigation & Controls Hint */}
      <footer className="hud-bottom">
        <nav className="viewpoint-bar" aria-label="Room viewpoints">
          {VIEWPOINT_BUTTONS.map((vp) => (
            <button
              key={vp.id}
              type="button"
              className={`vp-btn ${
                ui.activeViewpoint === vp.id ? "active" : ""
              }`}
              onClick={() => engineRef.current?.goToViewpoint(vp.id)}
            >
              {vp.label}
            </button>
          ))}
        </nav>

        <div className="controls-hint">
          Drag to look · WASD / Arrows to walk · Click objects to interact · L
          for lights
        </div>
      </footer>

      {/* Live Connected Booking Drawer */}
      <BookingDrawer open={bookingOpen} onClose={() => setBookingOpen(false)} />
    </main>
  );
}
