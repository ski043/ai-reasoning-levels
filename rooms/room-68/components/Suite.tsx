"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Sound } from "@/scene/sound";
import type { Mode } from "@/scene/time";
import { PLACES, World } from "@/scene/world";
import { Controls } from "./Controls";
import { Welcome } from "./Welcome";
import { Desk, type DeskEvent } from "./desk/Desk";
import { desk } from "./desk/client";
import { useAvailability } from "./desk/useAvailability";

declare global {
  interface Window {
    /** For the tests: the running room. */
    room68?: World;
  }
}

export function Suite() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const world = useRef<World | null>(null);
  const sound = useRef<Sound | null>(null);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState<string | null>(null);
  const [inside, setInside] = useState(false);
  const [mode, setMode] = useState<Mode>("still");
  const [lamps, setLamps] = useState(true);
  const [audible, setAudible] = useState(true);
  const [telescope, setTelescope] = useState(false);
  const [deskOpen, setDeskOpen] = useState(false);
  const [price, setPrice] = useState<number | null>(null);
  const availability = useAvailability();
  const board = useRef(availability.board);

  useEffect(() => {
    board.current = availability.board;
    world.current?.setNights(availability.board);
  }, [availability.board]);

  useEffect(() => {
    desk.room().then((room) => setPrice(room.pricePerNight), () => {});
  }, []);

  useEffect(() => {
    let gone = false;
    const noise = new Sound();
    sound.current = noise;
    World.create(canvas.current!, board.current, noise, {
      onProgress: (share) => !gone && setProgress(share),
      onHover: (label, x, y) => {
        const t = tip.current;
        if (!t) return;
        t.dataset.on = label ? "yes" : "no";
        if (label) {
          t.textContent = label;
          const wide = t.offsetWidth / 2 + 10;
          t.style.transform = `translate(${Math.min(window.innerWidth - wide, Math.max(wide, x))}px, ${y > 70 ? y - 22 : y + 52}px) translate(-50%, -100%)`;
        }
      },
      onMode: (next) => !gone && setMode(next),
      onLamps: (on) => !gone && setLamps(on),
      onDesk: () => !gone && setDeskOpen(true),
      onTelescope: (looking) => !gone && setTelescope(looking),
    }).then(
      (made) => {
        if (gone) {
          made.dispose();
          return;
        }
        world.current = window.room68 = made;
        made.setNights(board.current);
        setReady(true);
      },
      (e: Error) => {
        console.error(e);
        if (!gone) setBroken(e.message);
      },
    );
    return () => {
      gone = true;
      world.current?.dispose();
      world.current = null;
      noise.dispose();
    };
  }, []);

  const enter = useCallback(() => {
    sound.current?.start();
    world.current?.enter();
    setInside(true);
  }, []);

  const closeDesk = useCallback(() => {
    setDeskOpen(false);
    canvas.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (deskOpen) sound.current?.ding();
  }, [deskOpen]);

  const onDeskEvent = useCallback((event: DeskEvent) => {
    if (event === "confirmed" || event === "moved") sound.current?.stamp();
    else sound.current?.ding();
  }, []);

  return (
    <main className={`suite${inside ? " inside" : ""}${deskOpen ? " at-desk" : ""}`}>
      <canvas ref={canvas} tabIndex={inside ? 0 : -1} aria-label="Room 68 in 3D. Use W A S D or the arrow keys to walk, and Enter to use what is in front of you." />
      <div className="tip" ref={tip} data-on="no" aria-hidden="true" />
      {!inside && <Welcome progress={progress} ready={ready} broken={broken} onEnter={enter} onDesk={() => setDeskOpen(true)} />}
      {inside && (
        <Controls
          places={PLACES} mode={mode} lamps={lamps} audible={audible} telescope={telescope} price={price} deskOpen={deskOpen}
          onGo={(id) => world.current?.go(id)}
          onLamps={() => world.current?.setLamps(!world.current.lampsOn)}
          onSound={() => { sound.current?.audible(!audible); setAudible(!audible); }}
          onPress={() => world.current?.press()}
          onDesk={() => setDeskOpen(true)}
          onLeaveTelescope={() => world.current?.leaveTelescope()}
        />
      )}
      <Desk open={deskOpen} onClose={closeDesk} availability={availability} price={price} onEvent={onDeskEvent} />
    </main>
  );
}
