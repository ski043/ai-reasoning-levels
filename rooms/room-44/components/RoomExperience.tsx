"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  RoomEngine,
  type HoveredInfo,
  type VantageId,
} from "@/lib/scene/RoomEngine";
import { BookingDrawer } from "./BookingDrawer";

const VANTAGE_BUTTONS: Array<{ id: VantageId; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "window", label: "Panoramic window" },
  { id: "red-button", label: "Red button" },
  { id: "light-switch", label: "Light switch" },
  { id: "desk", label: "Concierge desk" },
  { id: "bed", label: "Bedside" },
];

export function RoomExperience() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RoomEngine | null>(null);

  const [lightsOn, setLightsOn] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [eventActive, setEventActive] = useState(false);
  const [activeVantage, setActiveVantage] = useState<VantageId | null>("overview");
  const [hovered, setHovered] = useState<HoveredInfo | null>(null);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [activeBookingsCount, setActiveBookingsCount] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (message: string, durationMs = 4200) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, durationMs);
  };

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new RoomEngine(el, {
      onHoverChange: (info) => setHovered(info),
      onLightsChange: (on) => {
        setLightsOn(on);
        showToast(
          on
            ? "Cabin lamps switched on — warm sanctuary lighting restored."
            : "Cabin lamps switched off — abyssal bioluminescence illuminated.",
          3200
        );
      },
      onSoundChange: (enabled) => {
        setSoundEnabled(enabled);
        showToast(
          enabled
            ? "Hydrophone active — listening to the Mariana abyss at 3,840 m."
            : "Hydrophone muted.",
          2600
        );
      },
      onEventChange: (active, count) => {
        setEventActive(active);
        if (active) {
          showToast(
            count > 1
              ? `Sonar lure pulse #${count} emitted — something colossal returns from the trench…`
              : "Sonar lure emitted — colossal bioluminescent contact approaching the viewport…",
            8600
          );
        } else {
          showToast(
            "The Abyssal Leviathan has returned to the trench. Sonar lure ready again.",
            3600
          );
        }
      },
      onOpenBooking: () => setBookingOpen(true),
      onVantageChange: (vantage) => setActiveVantage(vantage),
    });

    engineRef.current = engine;

    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  return (
    <div className="suite-root">
      {/* Full-viewport 3D WebGL Canvas */}
      <div ref={mountRef} className="suite-canvas-mount" />

      {/* Top HUD Bar */}
      <header className="hud-top">
        <div className="suite-badge">
          <div className="suite-badge-title">
            Suite 44 — The Bathysphere Conservatory
          </div>
          <div className="suite-badge-meta">
            <span>Depth 3,840 m</span>
            <span className="meta-sep">•</span>
            <span>{eventActive ? "Hull alert: 392 ATM" : "385 ATM"}</span>
            <span className="meta-sep">•</span>
            <span>{lightsOn ? "Cabin lamps on" : "Bioluminescence mode"}</span>
          </div>
        </div>

        <div className="hud-actions">
          <button
            type="button"
            className={`hud-btn ${lightsOn ? "" : "active-cyan"}`}
            onClick={() => engineRef.current?.toggleLights()}
            title="Toggle cabin lights (shortcut: L)"
          >
            {lightsOn ? "Lights: On" : "Lights: Off"}
          </button>

          <button
            type="button"
            className={`hud-btn ${soundEnabled ? "active-cyan" : ""}`}
            onClick={() => engineRef.current?.toggleSound()}
            title="Toggle abyssal hydrophone audio (shortcut: M)"
          >
            {soundEnabled ? "Sound: On" : "Sound: Off"}
          </button>

          <button
            type="button"
            className="hud-btn hud-btn-book"
            onClick={() => setBookingOpen(true)}
          >
            <span>Book &amp; manage stay</span>
            {activeBookingsCount > 0 && (
              <span className="hud-count-pill">{activeBookingsCount}</span>
            )}
          </button>
        </div>
      </header>

      {/* Center Interactive Hover Tooltip */}
      {hovered && !bookingOpen && (
        <div className="hover-tooltip" role="status">
          <div className="hover-tooltip-title">{hovered.label}</div>
          <div className="hover-tooltip-hint">
            {hovered.id === "red-button" && eventActive
              ? "Sonar lure active — watching the abyssal visitor…"
              : hovered.id === "light-switch"
                ? lightsOn
                  ? "Click to turn cabin lamps off"
                  : "Click to turn cabin lamps on"
                : hovered.hint}
          </div>
        </div>
      )}

      {/* Event / Feedback Toast */}
      {toast && !bookingOpen && (
        <div
          className={`suite-toast ${eventActive ? "alert" : ""}`}
          role="status"
          aria-live="polite"
        >
          {toast}
        </div>
      )}

      {/* Bottom Camera Vantage & Controls Bar */}
      <footer className="hud-bottom">
        <nav className="vantage-bar" aria-label="Room viewpoints">
          {VANTAGE_BUTTONS.map((btn) => (
            <button
              key={btn.id}
              type="button"
              className={`vantage-btn ${
                activeVantage === btn.id ? "active" : ""
              } ${btn.id === "red-button" ? "vantage-red" : ""}`}
              onClick={() => engineRef.current?.goToVantage(btn.id)}
            >
              {btn.label}
            </button>
          ))}
        </nav>
        <div className="controls-hint">
          Drag to look · WASD or Arrow keys to walk · Scroll to move · Click brass
          controls to interact
        </div>
      </footer>

      {/* Real-API Booking & Concierge Drawer */}
      <BookingDrawer
        open={bookingOpen}
        onClose={() => setBookingOpen(false)}
        onBookingsCountChange={setActiveBookingsCount}
      />
    </div>
  );
}
