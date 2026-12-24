"use client";

/** The page: the 3D room, and everything laid over it. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ViewName } from "@/lib/room/controls";
import { dayMonth, dollars } from "@/lib/room/dates";
import type { Room, RoomEvent } from "@/lib/room/engine";
import type { HotspotId } from "@/lib/room/interior";
import { NOTES } from "./notes";
import { Reservations, type Tab } from "./Reservations";
import { Countdown } from "./Stay";
import { useHouse } from "./useHouse";

const PLACES: [ViewName, string][] = [
  ["entry", "Door"],
  ["window", "Window"],
  ["seat", "Window seat"],
  ["bed", "Bed"],
  ["desk", "Desk"],
  ["switch", "Light switch"],
  ["button", "Red button"],
];

const PANEL_WIDTH = 440;

/** The references of the bookings made from this browser. */
function useMine() {
  const [mine, setMine] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("room13.mine") ?? "[]") as unknown;
      if (Array.isArray(stored)) setMine((now) => new Set([...now, ...stored.filter((x): x is string => typeof x === "string")]));
    } catch {
      // storage is off in this frame; the list then lasts until the page is reloaded
    }
  }, []);
  const add = useCallback((id: string) => {
    setMine((now) => {
      const next = new Set(now).add(id);
      try {
        localStorage.setItem("room13.mine", JSON.stringify([...next].slice(-60)));
      } catch {
        // see above
      }
      return next;
    });
  }, []);
  return [mine, add] as const;
}

export default function Hotel() {
  const stage = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  const [entered, setEntered] = useState(false);
  const [hover, setHover] = useState<{ label: string; x: number; y: number } | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const [lamps, setLamps] = useState(true);
  const [waking, setWaking] = useState(false);
  const [music, setMusic] = useState(false);
  const [muted, setMuted] = useState(false);
  const [help, setHelp] = useState(false);
  const [note, setNote] = useState<HotspotId | null>(null);
  const [panel, setPanel] = useState<Tab | null>(null);
  const [horizon, setHorizon] = useState("");
  const [mine, addMine] = useMine();
  const house = useHouse(horizon, panel !== null);

  // the room lives as long as the page does
  useEffect(() => {
    const host = stage.current;
    if (!host) return;
    const canvas = document.createElement("canvas");
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", "A hotel room at the bottom of the sea. Drag to look around.");
    host.appendChild(canvas);
    const abort = new AbortController();
    let made: Room | null = null;

    const heard = (event: RoomEvent) => {
      if (abort.signal.aborted) return;
      switch (event.type) {
        case "progress":
          setProgress(event.value);
          break;
        case "hover":
          setHover(event.label ? { label: event.label, x: event.x, y: event.y } : null);
          break;
        case "open":
          if (event.what === "ledger" || event.what === "bell" || event.what === "tidecal") {
            setNote(null);
            setPanel("book");
          } else setNote(event.what);
          break;
        case "say":
          setLine(event.line);
          break;
        case "lamps":
          setLamps(event.on);
          break;
        case "wake":
          setWaking(event.active);
          if (event.active) {
            setPanel(null);
            setNote(null);
            setHelp(false);
          }
          break;
        case "music":
          setMusic(event.playing);
          break;
      }
    };

    import("@/lib/room/engine")
      .then((engine) => engine.createRoom(canvas, heard, abort.signal))
      .then((created) => {
        if (abort.signal.aborted) created.dispose();
        else {
          made = created;
          setRoom(created);
          (window as unknown as { room13?: Room }).room13 = created;
        }
      })
      .catch((error) => {
        if (abort.signal.aborted) return;
        console.error(error);
        setFailed(true);
      });

    return () => {
      abort.abort();
      made?.dispose();
      canvas.remove();
      setRoom(null);
    };
  }, []);

  // the boards on the walls show what is in the book
  const { today, nights, bookings } = house;
  const price = house.room?.pricePerNight ?? 0;
  useEffect(() => {
    room?.setNews({ today, price, nights, bookings });
  }, [room, today, price, nights, bookings]);

  useEffect(() => {
    room?.setInset(panel ? Math.min(PANEL_WIDTH, window.innerWidth * 0.92) : 0);
  }, [room, panel]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPanel(null);
      setNote(null);
      setHelp(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const enter = (tab: Tab | null) => {
    room?.enter();
    setEntered(true);
    if (tab) setPanel(tab);
    stage.current?.querySelector("canvas")?.focus({ preventScroll: true });
  };
  const extend = useCallback((date: string) => setHorizon((now) => (date > now ? date : now)), []);
  const open = (tab: Tab) => {
    setNote(null);
    setHelp(false);
    setPanel(tab);
  };

  const holds = bookings.filter((b) => b.status === "held" && b.holdExpiresAt && mine.has(b.id));
  const card = note ? NOTES[note] : null;
  const tonight = nights.find((n) => n.date === today);
  const nextFree = nights.find((n) => n.date >= today && n.available);
  const waiting = bookings.filter((b) => b.status === "waiting" && b.checkIn >= today).length;

  return (
    <main className={`hotel ${panel ? "with-panel" : ""}`}>
      <div className="stage" ref={stage} />

      {!entered && !panel && (
        <section className="title" data-ui>
          <p className="eyebrow">The hotel at the bottom of the sea</p>
          <h1>Room 13</h1>
          <p className="tagline">Hill View · 3,812 metres down</p>
          {failed ? (
            <p className="trouble">
              This browser could not open the room itself (it needs WebGL). The front desk still works.
            </p>
          ) : (
            <p className="story">
              A warm room, one great round window, and outside it a hill that has not moved in nine hundred years. There is a red button.
              Housekeeping asks you to leave it alone.
            </p>
          )}
          {!failed &&
            (room ? (
              <button type="button" className="primary enter" onClick={() => enter(null)} autoFocus>
                Step inside
              </button>
            ) : (
              <div className="loading" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                <div style={{ width: `${Math.max(4, progress * 100)}%` }} />
                <span>Descending… {Math.round(progress * 3812).toLocaleString("en-US")} m</span>
              </div>
            ))}
          <button type="button" className="link" onClick={() => enter("book")}>
            Go straight to reservations
          </button>
          <p className="keys">
            Drag to look · <kbd>W</kbd>
            <kbd>A</kbd>
            <kbd>S</kbd>
            <kbd>D</kbd> to walk · scroll to zoom · click things. Sound on, if you can.
          </p>
        </section>
      )}

      {entered && (
        <div className={`hud ${waking ? "hushed" : ""}`} data-ui>
          <div className="brand">
            <strong>XIII</strong>
            <span>
              Hill View
              <small>3,812 m</small>
            </span>
          </div>

          <div className="toolbar">
            <button type="button" className="primary" onClick={() => (panel ? setPanel(null) : open("book"))} aria-expanded={panel !== null}>
              Reservations
            </button>
            {room && (
              <>
                <button type="button" onClick={() => room.toggleLamps()} aria-pressed={lamps}>
                  Lamps {lamps ? "on" : "off"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    room?.setMuted(!muted);
                    setMuted(!muted);
                  }}
                  aria-pressed={!muted}
                >
                  Sound {muted ? "off" : "on"}
                </button>
                <button type="button" onClick={() => setHelp(!help)} aria-expanded={help} aria-label="How to move">
                  ?
                </button>
              </>
            )}
          </div>

          {help && (
            <div className="help">
              <p>Drag to look around. <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> or arrow keys to walk.</p>
              <p>Scroll to zoom. Click the floor to walk there, click things to use or read them.</p>
              <p>The switch by the window works. So does the red button.</p>
            </div>
          )}

          {holds.length > 0 && panel === null && (
            <button type="button" className="holding" onClick={() => open("mine")}>
              Holding {dayMonth(holds[0].checkIn)} – {dayMonth(holds[0].checkOut)} ·{" "}
              <Countdown until={holds[0].holdExpiresAt!} onOut={() => void house.refresh()} />
            </button>
          )}

          {!room && !failed && (
            <p className="arriving" role="status">
              Descending to the room… {Math.round(progress * 3812).toLocaleString("en-US")} m
            </p>
          )}

          {room && (
            <nav className="places" aria-label="Places in the room">
              {PLACES.map(([view, label]) => (
                <button key={view} type="button" onClick={() => room.goTo(view)}>
                  {label}
                </button>
              ))}
              <button type="button" onClick={() => room.toggleMusic()} aria-pressed={music}>
                ♪ Gramophone
              </button>
            </nav>
          )}
        </div>
      )}

      {hover && !card && !waking && (
        <div className="tooltip" style={{ left: hover.x, top: hover.y }} aria-hidden>
          {hover.label}
        </div>
      )}

      <p className="subtitle" aria-live="polite">
        {line}
      </p>

      {note && (card || note === "slate") && (
        <aside className="note" data-ui>
          <button type="button" className="close" onClick={() => setNote(null)} aria-label="Close">
            ×
          </button>
          {note === "slate" ? (
            <>
              <h3>Today’s slate</h3>
              <p>
                Tonight the bed is {tonight?.available === false ? "taken" : "free"}.
                {nextFree && nextFree.date !== today && ` Next free night: ${dayMonth(nextFree.date)}.`}
                {waiting > 0 && ` ${waiting} waiting.`}
                {price > 0 && ` ${dollars(price)} a night.`}
              </p>
              <button type="button" className="link" onClick={() => open("book")}>
                Open the book
              </button>
            </>
          ) : (
            <>
              <h3>{card![0]}</h3>
              <p>{card![1]}</p>
            </>
          )}
        </aside>
      )}

      {panel && (
        <Reservations
          house={house}
          tab={panel}
          onTab={setPanel}
          onClose={() => setPanel(null)}
          onAnswer={(good) => room?.answer(good)}
          onHorizon={extend}
          mine={mine}
          onMine={addMine}
        />
      )}
    </main>
  );
}
