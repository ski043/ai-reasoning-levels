"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Crest, Icon } from "./icons";
import Reservations from "./stays/Reservations";
import type { Room } from "./room/engine";
import { CarriageAudio } from "./room/audio";
import { type RoomAction, type ViewName, viewNames, views } from "./room/views";
import type { Booking } from "@/lib/stays";

export default function Page() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Room | null>(null);
  const audio = useRef<CarriageAudio | null>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const viewButton = useRef<HTMLButtonElement>(null);
  const status = useRef({ lights: true, sound: false });
  const [lights, setLights] = useState(true);
  const [sound, setSound] = useState(false);
  const [menu, setMenu] = useState(false);
  const [booking, setBooking] = useState(false);
  const [fromDesk, setFromDesk] = useState(false);
  const [pass, setPass] = useState<Booking>();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [clean, setClean] = useState(false);
  const [flying, setFlying] = useState(false);
  const [explored, setExplored] = useState(false);

  const activate = useCallback((action: RoomAction) => {
    const room = engine.current;
    setMenu(false);
    switch (action) {
      case "ticket":
      case "booking":
        setFromDesk(action === "ticket");
        setBooking(true);
        break;
      case "lights": {
        const enabled = (status.current.lights = !status.current.lights);
        room?.switchLights(enabled);
        audio.current?.click(enabled);
        setLights(enabled);
        break;
      }
      case "button":
        room?.pause(false);
        room?.press();
        break;
      case "sound": {
        const on = !status.current.sound;
        audio.current?.toggle(on);
        status.current.sound = on;
        room?.setSound(on);
        setSound(on);
        break;
      }
    }
  }, []);
  useEffect(() => {
    let disposed = false;
    audio.current = new CarriageAudio();
    import("./room/engine")
      .then(async ({ createRoom }) => {
        if (disposed || !canvas.current) return;
        const room = await createRoom(canvas.current, {
          action: activate,
          cursor(label, x, y) {
            const tip = cursor.current;
            if (!tip) return;
            if (tip.textContent !== label) tip.textContent = label;
            if (!label) return;
            const left = Math.min(x + 16, window.innerWidth - tip.offsetWidth - 16);
            const top = y > window.innerHeight - 69 ? y - 44 : y + 22;
            tip.style.transform = "translate3d(" + left + "px," + top + "px,0)";
          },
          explore: () => setExplored(true),
          flying(state) {
            audio.current?.flight(state);
            setFlying(state);
          },
        });
        if (disposed) {
          room.dispose();
          return;
        }
        engine.current = room;
        room.switchLights(status.current.lights);
        room.setSound(status.current.sound);
        setReady(true);
      })
      .catch((error) => {
        console.error("The carriage renderer could not start", error);
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      audio.current?.dispose();
      engine.current?.dispose();
      engine.current = null;
    };
  }, [activate]);
  useEffect(() => {
    engine.current?.pause(menu || booking);
  }, [menu, booking, ready]);
  useEffect(() => {
    engine.current?.displayPass(pass);
  }, [pass, ready]);
  const syncPass = useCallback((record: Booking) => {
    setPass((current) => {
      if (current?.id !== record.id) return current;
      if (record.status !== "confirmed") return undefined;
      return record.checkIn === current.checkIn && record.checkOut === current.checkOut ? current : record;
    });
  }, []);
  const goTo = useCallback((name: ViewName) => {
    setMenu(false);
    engine.current?.pause(false);
    engine.current?.goTo(name);
    if (name === "suite") setExplored(false);
    canvas.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || booking) return;
      if (e.key === "Escape") {
        if (flying) engine.current?.finishFlight();
        else if (menu) {
          setMenu(false);
          viewButton.current?.focus();
        } else setClean(false);
        return;
      }
      if (flying) return;
      const k = e.key.toLowerCase();
      if (k === "b") activate("booking");
      if (k === "m") activate("sound");
      if (!ready) return;
      if (k === "v") {
        setClean(false);
        setMenu((open) => !open);
      }
      if (k === "h") {
        setMenu(false);
        setClean((hidden) => !hidden);
      }
      if (k === "r") activate("button");
      if (k === "l") activate("lights");
      if (viewNames[Number(k) - 1]) goTo(viewNames[Number(k) - 1]);
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [ready, menu, booking, flying, activate, goTo]);

  return (
    <main
      className={["experience", clean ? "clean" : "", flying ? "flying" : "", ready ? "ready" : ""].join(
        " ",
      )}
    >
      <canvas
        ref={canvas}
        tabIndex={0}
        aria-label="The Northstar sleeper. Drag to look around, use WASD to walk, or select a view."
      />
      <div className="shade" />
      {!ready && (
        <div className="arrival">
          <Crest />
          <h1>The Northstar</h1>
          {failed ? (
            <>
              <p>The 3D room couldn’t start. Check that WebGL is enabled.</p>
              <button className="glass pill" type="button" onClick={() => location.reload()}>
                Try again
              </button>
            </>
          ) : (
            <div className="progress-line" role="status" aria-label="Lighting the carriage" />
          )}
        </div>
      )}
      <div className="hud" inert={booking || flying || clean}>
        <header className="masthead">
          <div className="identity" aria-label="The Northstar · Sleeper suite 40">
            <Crest />
            <div>
              <span className="title">The Northstar</span>
              <span className="eyebrow">
                Sleeper suite <i /> Nº 40
              </span>
            </div>
          </div>
          <div className="cluster">
            <button
              type="button"
              className="glass round hint"
              aria-label={sound ? "Mute sound" : "Enable sound"}
              data-tip={sound ? "Mute sound · M" : "Enable sound · M"}
              aria-pressed={sound}
              onClick={() => activate("sound")}
            >
              <Icon name={sound ? "sound" : "silent"} size={20} />
            </button>
            <button type="button" className="booking-button" onClick={() => activate("booking")}>
              <Icon name="key" size={21} />
              Book a stay
            </button>
          </div>
        </header>
        {ready && (
          <>
            {menu && <div className="menu-scrim" onClick={() => setMenu(false)} />}
            <footer className="footbar">
              <div className="view-menu">
                {menu && (
                  <nav id="view-choices" aria-label="Room views" className="view-list glass">
                    <h2>Explore the suite</h2>
                    {viewNames.map((v, i) => (
                      <button type="button" key={v} onClick={() => goTo(v)}>
                        <kbd>{i + 1}</kbd>
                        {views[v]}
                        <Icon name="right" size={15} />
                      </button>
                    ))}
                    <p>
                      Drag to look · WASD to walk
                      <br />
                      Click the floor to move there
                    </p>
                  </nav>
                )}
                <button
                  ref={viewButton}
                  type="button"
                  className="pill glass"
                  aria-expanded={menu}
                  aria-controls="view-choices"
                  onClick={() => setMenu(!menu)}
                >
                  <Icon name="views" size={20} />
                  Views
                  <Icon name="up" size={14} />
                </button>
              </div>
              <div className={"instructions" + (explored || menu ? " fade" : "")}>
                <div className="keys">
                  <kbd>W</kbd>
                  <kbd>A</kbd>
                  <kbd>S</kbd>
                  <kbd>D</kbd>
                </div>
                Move
                <span className="separator" />
                <Icon name="mouse" size={19} /> Drag to look
                <span className="separator" />
                <Icon name="pointer" size={18} /> Interact
              </div>
              <div className="cluster">
                <button
                  type="button"
                  className="round glass hint"
                  data-tip={lights ? "Lights off · L" : "Lights on · L"}
                  onClick={() => activate("lights")}
                  aria-pressed={lights}
                  aria-label={lights ? "Turn off lights" : "Turn on lights"}
                >
                  <Icon name={lights ? "bulb" : "dark"} size={22} />
                </button>
                <button
                  type="button"
                  className="round glass hint red"
                  data-tip="Press the red button · R"
                  aria-label="Press the red button"
                  onClick={() => activate("button")}
                >
                  <span />
                </button>
              </div>
            </footer>
          </>
        )}
        <div ref={cursor} className="cursor-hint" aria-hidden />
      </div>
      {flying && (
        <button type="button" className="glass pill skip" onClick={() => engine.current?.finishFlight()}>
          Back to suite <Icon name="next" size={16} />
        </button>
      )}
      {booking && (
        <Reservations
          close={() => setBooking(false)}
          initialStay={fromDesk ? pass : undefined}
          syncPass={syncPass}
          showPass={
            ready
              ? (stay) => {
                  setPass(stay);
                  setBooking(false);
                  goTo("pass");
                }
              : undefined
          }
        />
      )}
    </main>
  );
}
