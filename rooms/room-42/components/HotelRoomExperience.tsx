"use client";

import { useCallback, useState } from "react";
import AbyssalRoom3D, {
  type CameraPreset,
  type HoverTarget,
} from "./AbyssalRoom3D";
import BookingDrawer from "./BookingDrawer";
import { abyssalAudio } from "@/lib/audio";

const VIEWPOINTS: Array<{ id: CameraPreset; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "viewport", label: "Viewport" },
  { id: "console", label: "Controls" },
  { id: "bed", label: "Bed" },
  { id: "desk", label: "Desk" },
];

export default function HotelRoomExperience() {
  const [lightsOn, setLightsOn] = useState(true);
  const [surpriseActive, setSurpriseActive] = useState(false);
  const [surpriseCount, setSurpriseCount] = useState(0);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("overview");
  const [presetNonce, setPresetNonce] = useState(0);
  const [hoverTarget, setHoverTarget] = useState<HoverTarget | null>(null);
  const [muted, setMuted] = useState(false);

  const handleToggleLights = useCallback(() => {
    setLightsOn((prev) => {
      const next = !prev;
      abyssalAudio.playLightSwitch(next);
      return next;
    });
  }, []);

  const handleTriggerSurprise = useCallback(() => {
    if (surpriseActive) return;
    setSurpriseActive(true);
    setSurpriseCount((c) => c + 1);
    abyssalAudio.playRedButtonSurprise();
  }, [surpriseActive]);

  const handleSurpriseComplete = useCallback(() => {
    setSurpriseActive(false);
  }, []);

  const handleToggleMute = useCallback(() => {
    abyssalAudio.startAmbient();
    setMuted((prev) => {
      const next = !prev;
      abyssalAudio.setMuted(next);
      return next;
    });
  }, []);

  const selectPreset = useCallback((id: CameraPreset) => {
    setCameraPreset(id);
    setPresetNonce((n) => n + 1);
  }, []);

  return (
    <main
      style={{
        position: "relative",
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
        background: "#020b16",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      <AbyssalRoom3D
        lightsOn={lightsOn}
        onToggleLights={handleToggleLights}
        surpriseCount={surpriseCount}
        surpriseActive={surpriseActive}
        onTriggerSurprise={handleTriggerSurprise}
        onSurpriseComplete={handleSurpriseComplete}
        onOpenBooking={() => setBookingOpen(true)}
        cameraPreset={cameraPreset}
        presetNonce={presetNonce}
        onHoverChange={setHoverTarget}
      />

      {/* Top HUD Bar */}
      <header
        style={{
          position: "fixed",
          top: "16px",
          left: "16px",
          right: "16px",
          zIndex: 20,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          pointerEvents: "none",
        }}
      >
        <div
          style={{
            pointerEvents: "auto",
            background: "rgba(5, 16, 28, 0.72)",
            backdropFilter: "blur(10px)",
            border: "1px solid rgba(201, 156, 74, 0.35)",
            borderRadius: "10px",
            padding: "10px 14px",
            color: "#f3e6cf",
          }}
        >
          <div style={{ fontSize: "15px", fontWeight: 600 }}>
            Suite 42 · The Abyssal Observatory
          </div>
          <div style={{ fontSize: "12px", color: "#93b3cc", marginTop: "2px" }}>
            3,800m depth · {lightsOn ? "Warm cabin lights" : "Abyssal night mode"}
          </div>
        </div>

        <div
          style={{
            pointerEvents: "auto",
            display: "flex",
            gap: "8px",
            alignItems: "center",
          }}
        >
          <button
            type="button"
            onClick={handleToggleLights}
            style={{
              background: "rgba(5, 16, 28, 0.76)",
              backdropFilter: "blur(10px)",
              border: "1px solid rgba(201, 156, 74, 0.38)",
              color: lightsOn ? "#fde68a" : "#67e8f9",
              borderRadius: "9px",
              padding: "9px 12px",
              fontSize: "13px",
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            {lightsOn ? "Lights: On" : "Lights: Off"}
          </button>

          <button
            type="button"
            onClick={handleToggleMute}
            style={{
              background: "rgba(5, 16, 28, 0.76)",
              backdropFilter: "blur(10px)",
              border: "1px solid rgba(255, 255, 255, 0.18)",
              color: "#cbd5e1",
              borderRadius: "9px",
              padding: "9px 12px",
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            {muted ? "Sound: Off" : "Sound: On"}
          </button>

          <button
            type="button"
            onClick={() => setBookingOpen(true)}
            style={{
              background: "#c99c4a",
              border: "none",
              color: "#07131f",
              borderRadius: "9px",
              padding: "9px 15px",
              fontSize: "13px",
              fontWeight: 600,
              cursor: "pointer",
              boxShadow: "0 4px 16px rgba(0,0,0,0.35)",
            }}
          >
            Book & Manage Stay
          </button>
        </div>
      </header>

      {/* Center Interactive Hover Tooltip or Leviathan Banner */}
      {(hoverTarget || surpriseActive) && (
        <div
          style={{
            position: "fixed",
            bottom: "74px",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 20,
            pointerEvents: "none",
            background: surpriseActive
              ? "rgba(8, 36, 56, 0.85)"
              : "rgba(5, 16, 28, 0.82)",
            backdropFilter: "blur(8px)",
            border: surpriseActive
              ? "1px solid rgba(56, 249, 255, 0.55)"
              : "1px solid rgba(201, 156, 74, 0.45)",
            color: surpriseActive ? "#a5f3fc" : "#f8fafc",
            borderRadius: "999px",
            padding: "7px 16px",
            fontSize: "13px",
            fontWeight: 500,
          }}
        >
          {surpriseActive
            ? "Abyssal Beacon active — watch the viewport..."
            : hoverTarget?.label}
        </div>
      )}

      {/* Bottom Camera Viewpoints & Controls Hint */}
      <footer
        style={{
          position: "fixed",
          bottom: "16px",
          left: "16px",
          right: "16px",
          zIndex: 20,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          pointerEvents: "none",
        }}
      >
        <div
          style={{
            pointerEvents: "auto",
            display: "flex",
            gap: "6px",
            background: "rgba(5, 16, 28, 0.72)",
            backdropFilter: "blur(10px)",
            border: "1px solid rgba(255, 255, 255, 0.14)",
            borderRadius: "10px",
            padding: "5px",
          }}
        >
          {VIEWPOINTS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => selectPreset(v.id)}
              style={{
                background:
                  cameraPreset === v.id
                    ? "rgba(201, 156, 74, 0.28)"
                    : "transparent",
                border:
                  cameraPreset === v.id
                    ? "1px solid rgba(201, 156, 74, 0.55)"
                    : "1px solid transparent",
                color: cameraPreset === v.id ? "#f3d9a4" : "#cbd5e1",
                borderRadius: "7px",
                padding: "5px 10px",
                fontSize: "12px",
                cursor: "pointer",
              }}
            >
              {v.label}
            </button>
          ))}
        </div>

        <div
          style={{
            background: "rgba(5, 16, 28, 0.65)",
            backdropFilter: "blur(8px)",
            border: "1px solid rgba(255, 255, 255, 0.1)",
            borderRadius: "8px",
            padding: "6px 12px",
            fontSize: "12px",
            color: "#93b3cc",
          }}
        >
          Drag to look · Scroll to zoom · WASD to walk · Click switch, red button, or desk ledger
        </div>
      </footer>

      <BookingDrawer open={bookingOpen} onClose={() => setBookingOpen(false)} />
    </main>
  );
}
