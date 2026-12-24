"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { Booking } from "@/lib/booking-service";
import type { RoomDetails } from "@/lib/room-config";
import {
  CAMERA_PRESETS,
  type CameraPresetId,
  HotelRoomSceneController,
} from "@/lib/three/scene-controller";
import { BookingDrawer } from "./BookingDrawer";

function formatNightlyRate(cents: number): string {
  return `$${(cents / 100).toFixed(0)}/night`;
}

export function HotelRoomExperience() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<HotelRoomSceneController | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [room, setRoom] = useState<RoomDetails | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [lightsOn, setLightsOn] = useState(true);
  const [miracleActive, setMiracleActive] = useState(false);
  const [miracleCount, setMiracleCount] = useState(0);
  const [audioMuted, setAudioMuted] = useState(false);
  const [activePreset, setActivePreset] = useState<CameraPresetId | null>(
    "overview"
  );
  const [hoverTip, setHoverTip] = useState<{
    label: string;
    x: number;
    y: number;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3600);
  }, []);

  const fetchBookings = useCallback(async () => {
    try {
      const res = await fetch("/api/bookings", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { bookings: Booking[] };
        setBookings(data.bookings);
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    fetch("/api/room", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: RoomDetails | null) => {
        if (d) setRoom(d);
      })
      .catch(() => {});

    fetchBookings();
  }, [fetchBookings]);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const ctrl = new HotelRoomSceneController(host, {
      onHoverChange: (label, x, y) => {
        setHoverTip(label ? { label, x, y } : null);
      },
      onLightsChange: (on) => setLightsOn(on),
      onMiracleChange: (active, count) => {
        setMiracleActive(active);
        setMiracleCount(count);
      },
      onAudioChange: (muted) => setAudioMuted(muted),
      onOpenBooking: () => setDrawerOpen(true),
      onPresetChange: (preset) => setActivePreset(preset),
      onToast: showToast,
    });
    controllerRef.current = ctrl;

    return () => {
      ctrl.dispose();
      controllerRef.current = null;
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [showToast]);

  const activeBookingCount = bookings.filter(
    (b) => b.status === "confirmed" || b.status === "held" || b.status === "waiting"
  ).length;

  return (
    <main className="suite-root">
      {/* Full-Viewport Interactive 3D Suite Canvas */}
      <div
        ref={canvasHostRef}
        className="suite-canvas-host"
        aria-label="Interactive 3D Christmas Hotel Suite 49"
      />

      {/* Top HUD Bar */}
      <header className="hud-top">
        <div className="hud-brand glass-panel">
          <h1 className="hud-brand-title font-serif-display">
            {room?.name ?? "Suite 49 · The Clockmaker's Alpine Observatory"}
          </h1>
          <div className="hud-brand-sub">
            <span className="tabular-nums">
              {room ? formatNightlyRate(room.pricePerNight) : "$349/night"}
            </span>
            <span>·</span>
            <span>Christmas Eve in the Alps</span>
          </div>
        </div>

        <div className="hud-actions">
          <button
            type="button"
            className="hud-btn"
            onClick={() => controllerRef.current?.toggleLights()}
            title="Toggle wall light switch (shortcut: L)"
          >
            <span
              className="status-dot"
              style={{
                background: lightsOn ? "#ffcf66" : "#6c8cc7",
                boxShadow: lightsOn
                  ? "0 0 8px #ffcf66"
                  : "0 0 6px rgba(136,178,255,0.8)",
              }}
            />
            {lightsOn ? "Lights On" : "Starlight Mode"}
          </button>

          <button
            type="button"
            className={`hud-btn hud-btn-ruby ${
              miracleActive ? "hud-btn-ruby-active" : ""
            }`}
            onClick={() => controllerRef.current?.triggerRedButton()}
            title="Press the Red Button for a repeatable Christmas surprise"
          >
            <span
              className="status-dot"
              style={{
                background: "#ff5c66",
                boxShadow: "0 0 10px #ff3b47",
              }}
            />
            {miracleActive
              ? "Miracle Playing…"
              : miracleCount > 0
                ? `Red Button (${miracleCount})`
                : "Red Button"}
          </button>

          <button
            type="button"
            className="hud-btn"
            onClick={() => controllerRef.current?.toggleAudio()}
            title="Toggle fireplace crackle & music-box audio"
          >
            {audioMuted ? "Sound Off" : "Sound On"}
          </button>

          <button
            type="button"
            className="hud-btn hud-btn-gold"
            onClick={() => setDrawerOpen(true)}
          >
            Reserve Suite
            {activeBookingCount > 0 && (
              <span className="hud-badge tabular-nums">{activeBookingCount}</span>
            )}
          </button>
        </div>
      </header>

      {/* Subtle Floating Toast */}
      {toast && (
        <div className="suite-toast glass-panel" role="status">
          {toast}
        </div>
      )}

      {/* Floating 3D Interactive Hover Tooltip */}
      {hoverTip && !drawerOpen && (
        <div
          className="hover-tooltip glass-panel"
          style={{ left: hoverTip.x, top: hoverTip.y }}
        >
          {hoverTip.label}
        </div>
      )}

      {/* Bottom Camera Presets & Exploration Hint */}
      <nav className="hud-bottom" aria-label="Room viewpoints">
        <div className="preset-strip glass-panel">
          {CAMERA_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`preset-pill ${
                activePreset === preset.id ? "preset-pill-active" : ""
              }`}
              onClick={() => controllerRef.current?.goToPreset(preset.id)}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <div className="controls-hint">
          Drag to look · WASD / Arrows to walk · Scroll to move · Click the
          switch, red button, hearth, train, telescope, or desk ledger
        </div>
      </nav>

      {/* Real-API Connected Booking Concierge Drawer */}
      <BookingDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        room={room}
        bookings={bookings}
        onRefreshBookings={fetchBookings}
      />
    </main>
  );
}
