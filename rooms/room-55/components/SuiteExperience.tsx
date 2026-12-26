"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import BookingDrawer from "./BookingDrawer";
import HotelRoomScene, {
  type CameraPresetId,
  type RoomController,
} from "./HotelRoomScene";

export default function SuiteExperience() {
  const controllerRef = useRef<RoomController | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [hoverLabel, setHoverLabel] = useState<string | null>(null);
  const [lightsOn, setLightsOn] = useState(true);
  const [doorsOpen, setDoorsOpen] = useState(false);
  const [musicPlaying, setMusicPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [isOutside, setIsOutside] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3600);
  }, []);

  const callbacks = useMemo(
    () => ({
      onHoverChange: setHoverLabel,
      onLightsChange: setLightsOn,
      onDoorsChange: setDoorsOpen,
      onMusicChange: setMusicPlaying,
      onCelebrationChange: (active: boolean) => setCelebrating(active),
      onOpenBooking: () => setBookingOpen(true),
      onToast: showToast,
      onOutsideChange: setIsOutside,
    }),
    [showToast]
  );

  const presets: Array<{ id: CameraPresetId; label: string }> = [
    { id: "overview", label: "Suite" },
    { id: "balcony", label: "Balcony" },
    { id: "window", label: "Window" },
    { id: "redButton", label: "Red Button" },
    { id: "lightSwitch", label: "Light Switch" },
    { id: "concierge", label: "Desk" },
  ];

  const pillBtnStyle: React.CSSProperties = {
    background: "rgba(10, 15, 30, 0.74)",
    backdropFilter: "blur(8px)",
    border: "1px solid rgba(212, 175, 95, 0.34)",
    color: "#f1efe9",
    borderRadius: 999,
    padding: "7px 13px",
    fontSize: 13,
    fontWeight: 500,
    cursor: "pointer",
    fontFamily: "system-ui, -apple-system, sans-serif",
  };

  return (
    <main
      style={{
        position: "relative",
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
        userSelect: "none",
      }}
    >
      <HotelRoomScene callbacks={callbacks} controllerRef={controllerRef} />

      {/* Top Left Title & Controls Hint */}
      <div
        style={{
          position: "fixed",
          top: 16,
          left: 16,
          zIndex: 20,
          background: "rgba(10, 15, 30, 0.72)",
          backdropFilter: "blur(8px)",
          border: "1px solid rgba(212, 175, 95, 0.32)",
          borderRadius: 12,
          padding: "10px 14px",
          color: "#f3efe6",
          fontFamily: "system-ui, -apple-system, sans-serif",
          pointerEvents: "none",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontFamily: "Georgia, serif",
            fontSize: 16,
            fontWeight: 600,
            color: "#f3d58d",
          }}
        >
          <span>Suite 55 · Midnight Observatory</span>
          <span
            style={{
              fontFamily: "system-ui, sans-serif",
              fontSize: 11,
              fontWeight: 600,
              padding: "2px 8px",
              borderRadius: 999,
              background: isOutside
                ? "rgba(96, 165, 250, 0.22)"
                : "rgba(212, 175, 95, 0.16)",
              color: isOutside ? "#bfdbfe" : "#f5d996",
            }}
          >
            {isOutside ? "On Balcony" : "Inside Suite"}
          </span>
        </div>
        <div style={{ fontSize: 12, color: "#9fb0cc", marginTop: 3 }}>
          Drag to look · WASD / Arrows to walk · Click objects to interact
        </div>
      </div>

      {/* Top Right Action Controls */}
      <div
        style={{
          position: "fixed",
          top: 16,
          right: 16,
          zIndex: 20,
          display: "flex",
          gap: 8,
          alignItems: "center",
          flexWrap: "wrap",
          justifyContent: "flex-end",
        }}
      >
        <button
          type="button"
          onClick={() => controllerRef.current?.toggleLights()}
          style={pillBtnStyle}
          title="Toggle room lights (L)"
        >
          {lightsOn ? "Lights: On" : "Lights: Off"}
        </button>

        <button
          type="button"
          onClick={() => controllerRef.current?.toggleDoors()}
          style={pillBtnStyle}
          title="Open or close balcony doors (B)"
        >
          {doorsOpen ? "Balcony: Open" : "Balcony: Closed"}
        </button>

        <button
          type="button"
          onClick={() => {
            const isMuted = controllerRef.current?.toggleMute() ?? false;
            setMuted(isMuted);
          }}
          style={pillBtnStyle}
          title={musicPlaying ? "Mute / Unmute audio" : "Audio muted"}
        >
          {muted ? "Sound: Off" : "Sound: On"}
        </button>

        <button
          type="button"
          onClick={() => setBookingOpen(true)}
          style={{
            ...pillBtnStyle,
            background: "#d4af5f",
            color: "#0b0f1c",
            fontWeight: 700,
            border: "1px solid #f5d996",
          }}
        >
          Book Suite 55
        </button>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          style={{
            position: "fixed",
            top: 76,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 25,
            background: celebrating
              ? "rgba(180, 28, 52, 0.88)"
              : "rgba(12, 18, 36, 0.88)",
            border: celebrating
              ? "1px solid #ffd86b"
              : "1px solid rgba(212, 175, 95, 0.48)",
            color: "#fff8e7",
            padding: "8px 18px",
            borderRadius: 999,
            fontSize: 13,
            fontWeight: 600,
            fontFamily: "system-ui, -apple-system, sans-serif",
            boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
            pointerEvents: "none",
          }}
        >
          {toast}
        </div>
      )}

      {/* Hover Interactable Tooltip */}
      {hoverLabel && !bookingOpen && (
        <div
          style={{
            position: "fixed",
            bottom: 72,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 20,
            background: "rgba(10, 15, 30, 0.86)",
            border: "1px solid rgba(243, 213, 141, 0.6)",
            color: "#fdf6e3",
            padding: "7px 16px",
            borderRadius: 999,
            fontSize: 13,
            fontWeight: 500,
            fontFamily: "system-ui, -apple-system, sans-serif",
            pointerEvents: "none",
          }}
        >
          {hoverLabel}
        </div>
      )}

      {/* Bottom Camera Preset Bar */}
      <nav
        aria-label="Room viewpoints"
        style={{
          position: "fixed",
          bottom: 16,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 20,
          display: "flex",
          gap: 6,
          padding: "6px 8px",
          borderRadius: 999,
          background: "rgba(10, 15, 30, 0.72)",
          backdropFilter: "blur(8px)",
          border: "1px solid rgba(212, 175, 95, 0.28)",
          maxWidth: "calc(100vw - 24px)",
          overflowX: "auto",
        }}
      >
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => controllerRef.current?.goToPreset(p.id)}
            style={{
              background: "rgba(255, 255, 255, 0.06)",
              border: "1px solid rgba(255, 255, 255, 0.12)",
              color: "#e2e8f0",
              borderRadius: 999,
              padding: "6px 12px",
              fontSize: 12,
              fontWeight: 500,
              cursor: "pointer",
              whiteSpace: "nowrap",
              fontFamily: "system-ui, -apple-system, sans-serif",
            }}
          >
            {p.label}
          </button>
        ))}
      </nav>

      {/* Booking Concierge Drawer */}
      <BookingDrawer open={bookingOpen} onClose={() => setBookingOpen(false)} />
    </main>
  );
}
