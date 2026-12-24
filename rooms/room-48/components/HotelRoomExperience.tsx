"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Calendar,
  Lightbulb,
  LightbulbOff,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { BookingModal } from "./BookingModal";
import { RoomAudioEngine } from "./scene/audio";
import { type CameraPresetId, RoomSceneController } from "./scene/RoomSceneController";

interface RoomMeta {
  name: string;
  description: string;
  pricePerNight: number;
}

const PRESETS: Array<{ id: CameraPresetId; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "window", label: "Window View" },
  { id: "fireplace", label: "Fireplace" },
  { id: "tree", label: "Tree & Train" },
  { id: "red-button", label: "Red Button" },
  { id: "light-switch", label: "Light Switch" },
  { id: "desk", label: "Guest Ledger" },
  { id: "bed", label: "Canopy Bed" },
];

export function HotelRoomExperience() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<RoomSceneController | null>(null);
  const audioRef = useRef<RoomAudioEngine | null>(null);

  const [roomMeta, setRoomMeta] = useState<RoomMeta | null>(null);
  const [lightsOn, setLightsOn] = useState(true);
  const [soundOn, setSoundOn] = useState(false);
  const [surpriseActive, setSurpriseActive] = useState(false);
  const [surpriseCount, setSurpriseCount] = useState(0);
  const [hoverLabel, setHoverLabel] = useState<string | null>(null);
  const [activePreset, setActivePreset] = useState<CameraPresetId | null>("overview");
  const [bookingOpen, setBookingOpen] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/room")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setRoomMeta(data as RoomMeta);
      })
      .catch(() => {
        // Fallback title already rendered
      });
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const audio = new RoomAudioEngine();
    audioRef.current = audio;

    try {
      const controller = new RoomSceneController(container, audio, {
        onLightsChange: (on) => setLightsOn(on),
        onSurpriseStateChange: (active, count) => {
          setSurpriseActive(active);
          setSurpriseCount(count);
        },
        onHoverChange: (label) => setHoverLabel(label),
        onOpenBooking: () => setBookingOpen(true),
        onPresetChange: (preset) => setActivePreset(preset),
      });
      controllerRef.current = controller;

      return () => {
        controller.dispose();
        controllerRef.current = null;
        audio.dispose();
        audioRef.current = null;
      };
    } catch (err) {
      setWebglError(
        err instanceof Error ? err.message : "WebGL could not be initialized in this browser.",
      );
      audio.dispose();
      audioRef.current = null;
    }
  }, []);

  const handleToggleLights = () => {
    controllerRef.current?.toggleLights();
  };

  const handlePressRedButton = () => {
    // Enable sound automatically if the user hasn't explicitly muted? Keep user-controlled,
    // or if sound is already on, play the celesta melody cleanly.
    controllerRef.current?.pressRedButton();
  };

  const handleToggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    audioRef.current?.setEnabled(next);
  };

  const handleSelectPreset = (id: CameraPresetId) => {
    controllerRef.current?.setPreset(id);
  };

  const nightlyRate = roomMeta ? `$${(roomMeta.pricePerNight / 100).toFixed(0)} / night` : "$285 / night";

  return (
    <main className="room-viewport">
      {/* 3D WebGL Canvas Container */}
      <div ref={mountRef} className="room-canvas-host" aria-label="Interactive 3D Hotel Room Suite 48" />

      {webglError && (
        <div className="webgl-fallback">
          <h2>Suite 48 — The Snowglobe Conservatory</h2>
          <p>{webglError}</p>
          <button type="button" className="btn btn-primary" onClick={() => setBookingOpen(true)}>
            Open Booking Desk
          </button>
        </div>
      )}

      {/* Top HUD Bar */}
      <header className="hud-top">
        <div className="brand-badge">
          <h1>{roomMeta?.name ?? "Suite 48 — The Snowglobe Conservatory"}</h1>
          <span className="brand-rate">{nightlyRate}</span>
        </div>

        <div className="hud-actions">
          <button
            type="button"
            className={`hud-btn ${lightsOn ? "is-lit" : "is-dim"}`}
            onClick={handleToggleLights}
            title="Toggle room lights (or click the brass switch on the wall)"
            data-testid="hud-light-switch"
          >
            {lightsOn ? <Lightbulb size={16} /> : <LightbulbOff size={16} />}
            <span>{lightsOn ? "Lights On" : "Candlelight"}</span>
          </button>

          <button
            type="button"
            className={`hud-btn hud-btn-red ${surpriseActive ? "is-magic" : ""}`}
            onClick={handlePressRedButton}
            title="Press the red button for a Christmas surprise (repeatable!)"
            data-testid="hud-red-button"
          >
            <Sparkles size={16} />
            <span>{surpriseActive ? "Magic Active!" : "Red Button"}</span>
          </button>

          <button
            type="button"
            className={`hud-btn ${soundOn ? "is-lit" : ""}`}
            onClick={handleToggleSound}
            title={soundOn ? "Mute procedural room audio" : "Enable fireplace, clock & music-box audio"}
            data-testid="hud-sound-toggle"
          >
            {soundOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
            <span>{soundOn ? "Audio On" : "Audio Off"}</span>
          </button>

          <button
            type="button"
            className="hud-btn hud-btn-book"
            onClick={() => setBookingOpen(true)}
            data-testid="hud-open-booking"
          >
            <Calendar size={16} />
            <span>Book Stay</span>
          </button>
        </div>
      </header>

      {/* Celebratory Snowglobe Enchantment Banner */}
      {surpriseActive && (
        <div className="magic-banner" role="status" data-testid="magic-banner">
          <Sparkles size={16} />
          <span>
            The Snowglobe Conservatory awakens — look up at the starry glass dome and out the window!
            {surpriseCount > 1 ? ` (Encore #${surpriseCount})` : ""}
          </span>
        </div>
      )}

      {/* 3D Object Hover Label */}
      {hoverLabel && !bookingOpen && (
        <div className="hover-pill" aria-live="polite">
          {hoverLabel}
        </div>
      )}

      {/* Bottom Camera Presets & Navigation Hint */}
      <footer className="hud-bottom">
        <nav className="preset-bar" aria-label="Room viewpoints">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`preset-btn ${activePreset === p.id ? "active" : ""}`}
              onClick={() => handleSelectPreset(p.id)}
            >
              {p.label}
            </button>
          ))}
        </nav>
        <p className="controls-hint">
          Drag to look around · Scroll or WASD to move · Click the brass switch, red button, or guest ledger
        </p>
      </footer>

      {/* Connected Booking & Concierge Ledger Modal */}
      <BookingModal
        open={bookingOpen}
        onClose={() => setBookingOpen(false)}
        onBookingActionSuccess={() => audioRef.current?.playBookingChime()}
      />
    </main>
  );
}
