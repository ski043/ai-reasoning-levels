"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomInfo } from "@/lib/booking/config";
import type { Booking } from "@/lib/booking/service";
import type { InteractableMeta } from "@/lib/room/interior";
import {
  CAMERA_PRESETS,
  type CameraPresetId,
  RoomScene,
} from "@/lib/room/RoomScene";
import { BookingDrawer } from "./BookingDrawer";

export function RoomExperience() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<RoomScene | null>(null);

  const [webglError, setWebglError] = useState<string | null>(null);
  const [lightsOn, setLightsOn] = useState(true);
  const [muted, setMuted] = useState(false);
  const [activePreset, setActivePreset] = useState<CameraPresetId | null>(
    "overview"
  );
  const [surpriseActive, setSurpriseActive] = useState(false);
  const [surpriseText, setSurpriseText] = useState<string | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    meta: InteractableMeta;
    x: number;
    y: number;
  } | null>(null);

  // Booking system state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [roomInfo, setRoomInfo] = useState<RoomInfo | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);

  const fetchBookings = useCallback(async () => {
    try {
      const res = await fetch("/api/bookings", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { bookings: Booking[] };
      setBookings(data.bookings);
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/room", { cache: "no-store" });
        if (res.ok) {
          setRoomInfo((await res.json()) as RoomInfo);
        }
      } catch {
        // fallback handled in drawer
      }
    })();
    void fetchBookings();
  }, [fetchBookings]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let instance: RoomScene | null = null;
    try {
      instance = new RoomScene(host, {
        onHoverChange: (meta, x, y) => {
          setHoverInfo(meta ? { meta, x, y } : null);
        },
        onLightsChange: (on) => setLightsOn(on),
        onSurpriseChange: (active, phaseText) => {
          setSurpriseActive(active);
          setSurpriseText(phaseText);
        },
        onOpenBooking: () => setDrawerOpen(true),
        onPresetChange: (preset) => setActivePreset(preset),
        onMuteChange: (isMuted) => setMuted(isMuted),
      });
      sceneRef.current = instance;
    } catch (err) {
      setWebglError(
        err instanceof Error
          ? err.message
          : "WebGL could not be initialized in this browser."
      );
    }

    return () => {
      sceneRef.current = null;
      if (instance) {
        instance.dispose();
      }
    };
  }, []);

  const activeBookingsCount = bookings.filter(
    (b) => b.status === "confirmed" || b.status === "held"
  ).length;

  return (
    <main className="room-root">
      <div
        ref={hostRef}
        className="room-canvas-host"
        aria-label="3D view of Suite 45 — The Bathysphere Observatory"
      />

      {webglError && (
        <div className="webgl-fallback">
          <h1 className="hud-brand-title" style={{ fontSize: 22 }}>
            Suite 45 — The Bathysphere Observatory
          </h1>
          <p style={{ color: "#9eb3c4", maxWidth: 440, marginTop: 10 }}>
            3D WebGL preview is unavailable ({webglError}). You can still view
            availability and manage reservations below.
          </p>
          <button
            type="button"
            className="hud-btn hud-btn-primary"
            style={{ marginTop: 14 }}
            onClick={() => setDrawerOpen(true)}
          >
            Open booking desk
          </button>
        </div>
      )}

      {/* Top HUD */}
      <header className="hud-top">
        <div className="hud-brand">
          <h1 className="hud-brand-title">
            {roomInfo?.name ?? "Suite 45 — The Bathysphere Observatory"}
          </h1>
          <p className="hud-brand-sub">
            <span className="hud-depth-dot" />
            <span>Depth 3,842 m · Hadal Trench Wing</span>
          </p>
        </div>

        <div className="hud-actions">
          <button
            type="button"
            className={`hud-btn ${!lightsOn ? "hud-btn-active-night" : ""}`}
            onClick={() => sceneRef.current?.toggleLights()}
            title="Toggle cabin lights (or click the brass switch on the wall, or press L)"
          >
            <span>{lightsOn ? "☀" : "✦"}</span>
            <span>{lightsOn ? "Lights on" : "Night mode"}</span>
          </button>

          <button
            type="button"
            className="hud-btn"
            onClick={() => sceneRef.current?.toggleMute()}
            title="Toggle underwater audio and sound effects"
          >
            <span>{muted ? "🔇" : "🔊"}</span>
            <span>{muted ? "Muted" : "Sound"}</span>
          </button>

          <button
            type="button"
            className="hud-btn hud-btn-primary"
            onClick={() => setDrawerOpen(true)}
          >
            <span>Book &amp; manage stay</span>
            {activeBookingsCount > 0 && (
              <span className="hud-pill-badge">{activeBookingsCount}</span>
            )}
          </button>
        </div>
      </header>

      {/* Red Button Surprise Live Status Banner */}
      {surpriseActive && surpriseText && (
        <div className="surprise-banner" role="status" aria-live="polite">
          <span className="surprise-pulse" />
          <span>{surpriseText}</span>
        </div>
      )}

      {/* Bottom Camera Presets & Navigation Hint */}
      <nav className="hud-bottom" aria-label="Room viewpoints">
        <div className="preset-bar">
          {CAMERA_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`preset-btn ${activePreset === preset.id ? "preset-btn-active" : ""}`}
              onClick={() => sceneRef.current?.goToPreset(preset.id)}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <div className="hud-controls-hint">
          Drag to look around · WASD or arrow keys to walk · Scroll to step ·
          Click switch, red button, or concierge desk
        </div>
      </nav>

      {/* Diegetic 3D Hover Tooltip */}
      {hoverInfo && !drawerOpen && (
        <div
          className="hover-tooltip"
          style={{ left: hoverInfo.x, top: hoverInfo.y }}
        >
          <div className="hover-tooltip-title">{hoverInfo.meta.label}</div>
          <div className="hover-tooltip-hint">
            {hoverInfo.meta.id === "red-button" && surpriseActive
              ? "Deep Resonator active — resetting once the Leviathan passes"
              : hoverInfo.meta.hint}
          </div>
        </div>
      )}

      {/* Live Connected Booking Concierge Drawer */}
      <BookingDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        room={roomInfo}
        bookings={bookings}
        onRefreshBookings={fetchBookings}
      />
    </main>
  );
}
