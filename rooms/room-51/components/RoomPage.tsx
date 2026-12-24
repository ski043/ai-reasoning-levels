"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Booking } from "@/lib/booking/types";
import { eachNight } from "@/lib/booking/dates";
import type { DrawerNight } from "@/room/drawers";
import type { RoomHandle } from "@/room/engine";
import { shortDate, stayText } from "./format";
import styles from "./hud.module.css";
import { Register } from "./Register";
import { ACTIONS, STORIES, STORY_COUNT, isStory, type StoryName } from "./stories";
import { useDesk } from "./useDesk";

type Stage = "loading" | "arriving" | "inside" | "failed";

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={d} />
  </svg>
);
const ICONS = {
  lampOn: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3Z",
  lampOff: "M9 18h6M10 21h4M7.2 5.4a6 6 0 0 0 1.2 8.4c.7.6 1.1 1.3 1.1 2.2h5M17.6 11.2A6 6 0 0 0 10 3.3M4 4l16 16",
  soundOn: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4ZM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11",
  soundOff: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4ZM16 9.5l5 5M21 9.5l-5 5",
  look: "M3 12s3.4-6 9-6 9 6 9 6-3.4 6-9 6-9-6-9-6ZM12 9.4a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2Z",
};

export function RoomPage() {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<HTMLDivElement>(null);
  const room = useRef<RoomHandle | null>(null);
  const [stage, setStage] = useState<Stage>("loading");
  const [progress, setProgress] = useState(0);
  const [hover, setHover] = useState<{ name: string; night: DrawerNight | null } | null>(null);
  /** The day of arrival, while the register waits for the day to leave. */
  const [arrival, setArrival] = useState<string | null>(null);
  const [story, setStory] = useState<StoryName | null>(null);
  const [found, setFound] = useState<ReadonlySet<string>>(() => new Set());
  const [lampsOn, setLampsOn] = useState(true);
  const [muted, setMuted] = useState(false);
  const [menu, setMenu] = useState(false);
  const [show, setShow] = useState(false);
  const [moved, setMoved] = useState(false);
  const [register, setRegister] = useState<{ start: { date: string; key: number } | null } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const menuWrap = useRef<HTMLDivElement>(null);
  const bookButton = useRef<HTMLButtonElement>(null);
  const lookButton = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLElement>(null);
  /** Pixels on the right that the open register hides. */
  const covered = useRef(0);

  const goodNews = useCallback((b: Booking) => setToast(`Good news, ${b.guestName}: your nights ${stayText(b.checkIn, b.checkOut)} are free, and the room is booked for you.`), []);
  const desk = useDesk(register !== null, goodNews);

  const isOpen = register !== null;
  const openRegister = useCallback((date: string | null) => {
    setStory(null);
    setMenu(false);
    if (!isOpen || date) setRegister({ start: date ? { date, key: Date.now() } : null });
    if (!isOpen) room.current?.goTo("register");
  }, [isOpen]);
  const closeRegister = useCallback(() => {
    flushSync(() => setRegister(null)); // the button is hidden, and cannot take the focus, until the panel is gone
    bookButton.current?.focus({ preventScroll: true });
  }, []);

  const visit = useCallback((name: StoryName) => {
    setRegister(null);
    setStory(name);
    setFound((old) => (old.has(name) ? old : new Set(old).add(name)));
  }, []);

  // The engine calls these; refs keep them current without starting it again.
  const handlers = useRef({ openRegister, visit });
  useEffect(() => {
    handlers.current = { openRegister, visit };
  });

  useEffect(() => {
    const abort = new AbortController();
    const query = new URLSearchParams(location.search);
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let handle: RoomHandle | null = null;
    void (async () => {
      try {
        const { createRoom } = await import("@/room/engine");
        handle = await createRoom(
          canvas.current!,
          {
            onProgress: setProgress,
            onStage: setStage,
            onHover: (name, x, y, night) => {
              setHover((old) => (old?.name === name && old?.night?.date === night?.date ? old : name ? { name, night } : null));
              const width = (stageRef.current?.clientWidth ?? 0) - covered.current;
              if (pointer.current) pointer.current.style.transform = `translate(${x > width - 260 ? `calc(${x - 14}px - 100%)` : `${x + 18}px`}, ${y + 14}px)`;
            },
            onLeft: () => setStory(null),
            onHit: (name, night) => {
              if (isStory(name)) handlers.current.visit(name);
              else if (name in ACTIONS) handlers.current.openRegister(night?.date ?? null);
            },
            onLamps: setLampsOn,
            onSurprise: (active) => {
              setShow(active);
              if (active) {
                setStory(null);
                setRegister(null);
                setMenu(false);
              }
            },
            onMoved: () => setMoved(true),
          },
          { arrive: !calm && !query.has("inside"), calm, signal: abort.signal },
        );
        if (abort.signal.aborted) return handle.dispose();
        room.current = handle;
      } catch (error) {
        if (abort.signal.aborted) return;
        console.error(error);
        setStage("failed");
      }
    })();
    return () => {
      abort.abort();
      handle?.dispose();
      room.current = null;
    };
  }, []);

  // The matchbox drawers on the desk show the next 28 nights, straight from the booking system.
  const drawers = useMemo(() => {
    const own = new Set(desk.bookings.filter((b) => desk.mine.has(b.id) && (b.status === "held" || b.status === "confirmed")).flatMap((b) => eachNight(b.checkIn, b.checkOut)));
    return desk.nights.slice(0, 28).map((n) => ({ ...n, own: own.has(n.date) }));
  }, [desk.nights, desk.bookings, desk.mine]);
  const ready = stage === "arriving" || stage === "inside";
  useEffect(() => {
    if (ready && drawers.length) room.current?.setNights(drawers);
  }, [ready, drawers]);

  const onNights = useCallback((nights: string[], preview: string | null, open: string | null) => {
    room.current?.setChosen(nights, preview);
    setArrival(open);
  }, []);
  const onSound = useCallback((sound: "stamp" | "page" | "refuse") => room.current?.audio[sound](), []);

  useEffect(() => {
    const update = () => {
      const { clientWidth: width = 0, clientHeight: height = 0 } = stageRef.current ?? {};
      covered.current = isOpen && width > 900 ? 466 : 0;
      room.current?.setCover(covered.current, card.current && !isOpen ? Math.min(height * 0.4, height - card.current.offsetTop) : 0);
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [isOpen, story, show, ready]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 9000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (found.size === STORY_COUNT) setToast("You have found everything we ever found. The mice would like to offer you a job.");
  }, [found]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => !menuWrap.current?.contains(e.target as Node) && setMenu(false);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menu]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setStory(null);
      if (!menu) return;
      setMenu(false);
      lookButton.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);

  /** From the menu to one of the things that do something when touched. With the keyboard, Enter then touches it. */
  const goTouch = (place: "hero" | "switch" | "button", withKeys: boolean) => {
    setMenu(false);
    setStory(null);
    room.current?.goTo(place);
    canvas.current?.focus({ preventScroll: true });
    if (withKeys && place !== "hero") setToast(place === "button" ? "Press Enter to ring for the night porter." : "Press Enter to flick the switch.");
  };

  const night = hover?.night;
  const label = !hover
    ? null
    : night
      ? {
          name: shortDate(night.date),
          verb: arrival && night.date > arrival ? "Leave on this day" : night.own ? "Booked by you" : night.available ? "Arrive on this day" : "Taken. Join the waiting list",
        }
      : isStory(hover.name)
        ? STORIES[hover.name]
        : ACTIONS[hover.name];
  const closed = stage !== "inside" || show;

  return (
    <main className={styles.stage} ref={stageRef}>
      {stage === "failed" ? (
        <div className={styles.fallback}>
          <div>
            <h1>The Lost Property Suite</h1>
            <p>The room needs WebGL 2 to appear, and this browser could not start it. You can still book it: the front desk works without it.</p>
            <button type="button" className={styles.book} onClick={() => setRegister({ start: null })}>Book a stay</button>
          </div>
        </div>
      ) : (
        <canvas ref={canvas} tabIndex={0} aria-label="A mouse-sized hotel room at Christmas. Drag to look around, use W A S D or the arrow keys to walk, and click on things, or press Enter to use what is in front of you. The menu “Look around” lists everything in the room." />
      )}

      {stage !== "failed" && (
        <div className={styles.curtain} data-stage={stage}>
          <div className={styles.title}>
            <h1>The Lost Property Suite</h1>
            <p>Room 51. Behind the skirting board, on Christmas Eve.</p>
            <div className={styles.wick} role="progressbar" aria-label="Getting the room ready" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
              <i style={{ transform: `scaleX(${progress})` }} />
            </div>
          </div>
        </div>
      )}
      {stage === "arriving" && <button type="button" className={styles.skip} onClick={() => room.current?.skip()}>Skip</button>}

      <div className={styles.pointer} ref={pointer} data-show={label !== null && !closed} aria-hidden="true">
        {label && <><b>{label.name}</b><span>{label.verb}</span></>}
      </div>

      {story && !closed && (
        <article className={styles.tag} key={story} ref={card} aria-live="polite">
          <h2>{STORIES[story].name}</h2>
          <em>{STORIES[story].lost}</em>
          <p>{STORIES[story].text}</p>
          <button type="button" onClick={() => setStory(null)} aria-label="Close">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
          </button>
        </article>
      )}

      <p className={styles.hint} data-show={stage === "inside" && !moved && !menu && !story && !register && !show}>
        Drag to look around. Walk with W A S D, or click the floor. Click on anything that catches your eye.
      </p>

      <nav className={styles.bar} data-hidden={closed} aria-label="Room controls">
        <div className={styles.tools}>
          <button type="button" className={styles.tool} aria-pressed={lampsOn} onClick={() => room.current?.toggleLamps()}>
            <Icon d={lampsOn ? ICONS.lampOn : ICONS.lampOff} /><span>{lampsOn ? "Lights on" : "Lights off"}</span>
          </button>
          <button
            type="button"
            className={styles.tool}
            aria-pressed={!muted}
            onClick={() => {
              room.current?.audio.unlock();
              room.current?.audio.setMuted(!muted);
              setMuted(!muted);
            }}
          >
            <Icon d={muted ? ICONS.soundOff : ICONS.soundOn} /><span>{muted ? "Sound off" : "Sound on"}</span>
          </button>
        </div>
        <div className={styles.tools} style={{ visibility: register ? "hidden" : undefined }}>
          <div className={styles.menuWrap} ref={menuWrap}>
            {menu && (
              <div className={styles.menu}>
                <p>{found.size} of {STORY_COUNT} lost things found</p>
                <ul>
                  <li><button type="button" onClick={(e) => goTouch("hero", e.detail === 0)}>The whole room</button></li>
                  <li><button type="button" onClick={(e) => goTouch("switch", e.detail === 0)}>The light switch</button></li>
                  <li><button type="button" onClick={(e) => goTouch("button", e.detail === 0)}>The red button</button></li>
                  {(Object.keys(STORIES) as StoryName[]).map((name) => (
                    <li key={name}>
                      <button type="button" data-found={found.has(name)} onClick={() => { setMenu(false); room.current?.goTo(name); visit(name); }}>
                        {STORIES[name].name}<span>{found.has(name) ? "found" : "not yet"}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button type="button" className={styles.tool} ref={lookButton} aria-expanded={menu} onClick={() => setMenu(!menu)}>
              <Icon d={ICONS.look} /><span>Look around</span>
            </button>
          </div>
          <button type="button" className={styles.book} ref={bookButton} onClick={() => openRegister(null)}>Book a stay</button>
        </div>
      </nav>

      {register && <Register desk={desk} startAt={register.start} onClose={closeRegister} onNights={onNights} onSound={onSound} />}
      {toast && <p className={styles.toast} data-panel={register !== null} role="status">{toast}</p>}
    </main>
  );
}
