"use client";

import React, { useCallback, useEffect, useState } from "react";
import Room3D from "./Room3D";
import BookingDrawer from "./BookingDrawer";
import { roomAudio } from "@/lib/procedural-audio";

export default function HotelSuiteExperience() {
  const [bookingOpen, setBookingOpen] = useState(false);
  const [lightsOn, setLightsOn] = useState(true);
  const [muted, setMuted] = useState(false);
  const [surpriseCount, setSurpriseCount] = useState(0);

  const handleToggleLights = useCallback(() => {
    setLightsOn((prev) => {
      const next = !prev;
      roomAudio.playLightSwitch(next);
      return next;
    });
  }, []);

  const handleTriggerSurprise = useCallback(() => {
    roomAudio.startFireplace();
    roomAudio.playRedButtonSurprise();
    setSurpriseCount((c) => c + 1);
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      roomAudio.setMuted(next);
      return next;
    });
  }, []);

  useEffect(() => {
    return () => {
      roomAudio.dispose();
    };
  }, []);

  return (
    <main className="suite-shell">
      <Room3D
        onOpenBooking={() => setBookingOpen(true)}
        lightsOn={lightsOn}
        onToggleLights={handleToggleLights}
        surpriseCount={surpriseCount}
        onTriggerSurprise={handleTriggerSurprise}
      />

      <header className="hud-top">
        <div className="hud-brand">
          <h1>The Starlight Chalet · Suite 46</h1>
          <p>Drag to look · WASD / Arrows to walk · Click objects to interact</p>
        </div>

        <div className="hud-actions">
          <button
            type="button"
            className={`hud-btn ${lightsOn ? "hud-btn-lit" : ""}`}
            onClick={handleToggleLights}
            title="Toggle room lights (L)"
          >
            {lightsOn ? "Lights: On" : "Lights: Off"}
          </button>
          <button
            type="button"
            className="hud-btn hud-btn-red"
            onClick={handleTriggerSurprise}
            title="Press the red button (R)"
          >
            Red Button
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={handleToggleMute}
            title="Mute or unmute sound"
          >
            {muted ? "Sound: Off" : "Sound: On"}
          </button>
          <button
            type="button"
            className="hud-btn hud-btn-primary"
            onClick={() => setBookingOpen(true)}
          >
            Book Suite · $280/night
          </button>
        </div>
      </header>

      <BookingDrawer open={bookingOpen} onClose={() => setBookingOpen(false)} />
    </main>
  );
}
