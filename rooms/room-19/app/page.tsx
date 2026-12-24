"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { mount } from "./scene/world";
import { soundtrack } from "./sound";
import { Icon, Lettering, Whale, type SymbolName } from "./pixels";
import Reservations from "./Reservations";
import { room } from "@/lib/room";

function Control({
  icon,
  title,
  onClick,
  active,
}: {
  icon: SymbolName;
  title: string;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      className={"control pixel-box" + (active ? " on" : "")}
      aria-label={title}
      data-hint={title}
      aria-pressed={active}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  );
}

export default function Page() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const world = useRef<ReturnType<typeof mount> | null>(null);
  const audio = useRef<ReturnType<typeof soundtrack> | null>(null);
  const [booking, setBooking] = useState(false);
  const [sound, setSound] = useState(false);
  const [light, setLight] = useState(true);
  const [full, setFull] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const [error, setError] = useState(false);

  const showDesk = useCallback(() => {
    audio.current?.play("desk");
    world.current?.pause(true);
    setBooking(true);
  }, []);
  const closeDesk = useCallback(() => {
    setBooking(false);
    world.current?.pause(false);
    canvas.current?.focus();
  }, []);
  useEffect(() => {
    audio.current = soundtrack();
    try {
      world.current = mount(canvas.current!, label.current!, (action) => {
        if (action === "desk") {
          showDesk();
          return;
        }
        if (action === "music" && audio.current && !audio.current.isOn()) setSound(audio.current.toggle());
        audio.current?.play(action);
        if (action === "light") setLight((v) => !v);
      });
    } catch (e) {
      console.error(e);
      setError(true);
    }
    setCanExpand(document.fullscreenEnabled);
    function changed() {
      setFull(!!document.fullscreenElement);
    }
    document.addEventListener("fullscreenchange", changed);
    return () => {
      world.current?.destroy();
      audio.current?.dispose();
      document.removeEventListener("fullscreenchange", changed);
    };
  }, [showDesk]);

  return (
    <main>
      <canvas
        ref={canvas}
        aria-label="Whalesong Suite. Use WASD to move, drag or use the arrow keys to look around, and click objects to interact."
        tabIndex={-1}
      />
      {error && <div className="fallback">The 3D tour needs WebGL 2. You can still reserve the suite here.</div>}
      <div className="shade" />
      <header className="hud">
        <div className="brand">
          <Whale />
          <div>
            <h1 aria-label={room.name}>
              <Lettering value={room.name} />
            </h1>
            <div className="depth">
              ROOM 19 <span />{" "}
              <svg viewBox="0 0 16 10" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M0 1h3V0h3v1h4V0h3v1h3v2h-3V2h-3v1H6V2H3v1H0zM0 6h3V5h3v1h4V5h3v1h3v2h-3V7h-3v1H6V7H3v1H0z"
                />
              </svg>
              1,920 M
            </div>
          </div>
        </div>
        <nav aria-label="Room controls">
          <Control
            icon="lamp"
            title={light ? "Lights off (L)" : "Lights on (L)"}
            active={light}
            onClick={() => world.current?.trigger("light")}
          />
          <Control
            icon={sound ? "sound" : "mute"}
            active={sound}
            title={sound ? "Mute sound" : "Enable sound"}
            onClick={() => {
              world.current?.stopMusic();
              setSound(audio.current?.toggle() || false);
            }}
          />
          {canExpand && (
            <Control
              icon={full ? "shrink" : "expand"}
              title={full ? "Exit fullscreen" : "Fullscreen"}
              onClick={() => {
                void (
                  document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
                ).catch(() => setCanExpand(false));
              }}
            />
          )}
          <button aria-label="Book a stay" onClick={showDesk} className="book pixel-box">
            <Icon name="calendar" />
            <Lettering value="Book a stay" />
          </button>
        </nav>
      </header>
      <div ref={label} className="target" hidden />
      <div className="guide">
        <span>
          <span className="key-group">
            {"WASD".split("").map((k) => (
              <kbd key={k}>{k}</kbd>
            ))}
          </span>{" "}
          Move
        </span>
        <span>
          <Icon name="mouse" />
          Drag to look
        </span>
        <span>
          <Icon name="hand" />
          Click to interact
        </span>
        <button onClick={() => world.current?.home()}>
          <kbd>R</kbd>Reset view
        </button>
      </div>
      {booking && <Reservations onClose={closeDesk} />}
    </main>
  );
}
