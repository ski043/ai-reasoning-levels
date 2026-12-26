"use client";

import React, { useEffect, useRef, useState } from "react";

import BookingModal from "./BookingModal";
import {
  RoomHudState,
  RoomSceneController,
  ViewpointId,
} from "@/scene/RoomScene";

const INITIAL_HUD: RoomHudState = {
  lightsOn: true,
  doorsOpen: false,
  isOnBalcony: false,
  celebrating: false,
  celebrationCount: 0,
  telescopeMode: false,
  hoveredLabel: null,
  hoveredId: null,
  countdownLabel: "23:58:38",
  soundMuted: false,
};

export default function RoomExperience() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<RoomSceneController | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [hud, setHud] = useState<RoomHudState>(INITIAL_HUD);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(true);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const showToast = (msg: string) => {
      setToast(msg);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 3600);
    };

    const controller = new RoomSceneController(container, {
      onHudChange: (next) => setHud(next),
      onOpenBooking: () => setBookingOpen(true),
      onToast: showToast,
    });
    controllerRef.current = controller;

    // Fade initial controls hint gently after 9 seconds
    const helpTimer = window.setTimeout(() => setShowHelp(false), 9000);

    return () => {
      window.clearTimeout(helpTimer);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      controller.dispose();
      controllerRef.current = null;
    };
  }, []);

  const jumpTo = (vp: ViewpointId) => {
    controllerRef.current?.goToViewpoint(vp);
  };

  return (
    <div className="suite-viewport">
      {/* Fullscreen Three.js 3D Room Canvas */}
      <div ref={mountRef} className="suite-canvas-host" />

      {/* Telescope Vignette Overlay when peeking through the brass refractor */}
      {hud.telescopeMode && (
        <div className="telescope-overlay" aria-live="polite">
          <div className="telescope-ring" />
          <div className="telescope-caption">
            Harbor Countdown Tower · Drag slightly to pan · Click or press Esc to step back
          </div>
        </div>
      )}

      {/* Top Bar: Suite Identity, Countdown Clock & Primary Actions */}
      <header className="hud-top">
        <div className="hud-brand">
          <span className="suite-number">Room 56</span>
          <div className="brand-copy">
            <h1>The Horologist&apos;s Observatory</h1>
            <p>
              {hud.isOnBalcony
                ? "Observatory Balcony · Winter Night Air"
                : hud.lightsOn
                  ? "New Year's Eve · Grand Chandelier Lit"
                  : "New Year's Eve · Midnight Star-Chart Mode"}
            </p>
          </div>
        </div>

        <div className={`hud-clock ${hud.celebrating ? "celebrating" : ""}`}>
          <span className="clock-time">{hud.countdownLabel}</span>
        </div>

        <div className="hud-top-actions">
          <button
            type="button"
            className="hud-btn"
            onClick={() => controllerRef.current?.toggleMute()}
            title="Toggle synthesized suite soundscape"
          >
            {hud.soundMuted ? "Sound Off" : "Sound On"}
          </button>
          <button
            type="button"
            className="hud-btn hud-btn-gold"
            onClick={() => setBookingOpen(true)}
          >
            Book &amp; Availability
          </button>
        </div>
      </header>

      {/* Interactive Object Hover Tooltip */}
      {hud.hoveredLabel && !bookingOpen && (
        <div className="hover-pill" aria-live="polite">
          Click · {hud.hoveredLabel}
        </div>
      )}

      {/* Transient Event Toast */}
      {toast && !bookingOpen && (
        <div className="suite-toast" role="status">
          {toast}
        </div>
      )}

      {/* Initial subtle navigation guide */}
      {showHelp && !bookingOpen && (
        <div className="controls-hint">
          Drag to look · WASD / Arrows to walk (step right out onto the balcony) · Click the
          light switch, red button, French doors, telescope, or booking ledger
        </div>
      )}

      {/* Bottom Dock: Instant Room Exploration & Interactive Controls */}
      <footer className="hud-dock">
        <div className="dock-group">
          <button type="button" className="dock-btn" onClick={() => jumpTo("suite")}>
            Suite Center
          </button>
          <button type="button" className="dock-btn" onClick={() => jumpTo("balcony")}>
            Step Onto Balcony
          </button>
          <button type="button" className="dock-btn" onClick={() => jumpTo("window")}>
            Window &amp; Telescope
          </button>
          <button type="button" className="dock-btn" onClick={() => jumpTo("desk")}>
            Concierge Desk
          </button>
        </div>

        <div className="dock-divider" />

        <div className="dock-group">
          <button
            type="button"
            className={`dock-btn ${hud.lightsOn ? "active-warm" : ""}`}
            onClick={() => controllerRef.current?.toggleLights()}
          >
            Light Switch: {hud.lightsOn ? "On" : "Off"}
          </button>
          <button
            type="button"
            className={`dock-btn ${hud.doorsOpen ? "active-warm" : ""}`}
            onClick={() => controllerRef.current?.toggleBalconyDoors()}
          >
            Balcony Doors: {hud.doorsOpen ? "Open" : "Closed"}
          </button>
          <button
            type="button"
            className={`dock-btn dock-btn-red ${hud.celebrating ? "pulsing" : ""}`}
            onClick={() => controllerRef.current?.pressRedButton()}
          >
            {hud.celebrating ? "Midnight Finale Active!" : "Press Red Button"}
          </button>
        </div>
      </footer>

      {/* Live Booking Ledger connected to /api/room, /api/availability, /api/bookings */}
      <BookingModal isOpen={bookingOpen} onClose={() => setBookingOpen(false)} />
    </div>
  );
}
