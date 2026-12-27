"use client";

import "@fontsource/federo/latin.css";
import "@fontsource/la-belle-aurore/latin.css";
import "@fontsource/sorts-mill-goudy/latin.css";
import "@fontsource/sorts-mill-goudy/latin-italic.css";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Reservations from "@/components/reservations/Reservations";
import type { DeskEvent } from "@/components/reservations/useFrontDesk";
import type { Experience, Memory, Picture, RoomView, SpotName } from "@/lib/room/experience";
import type { Quality } from "@/lib/room/layout";
import Hud from "./Hud";
import Intro from "./Intro";
import { HelpCard, PictureCard, PlanCard } from "./Cards";
import styles from "./Room.module.css";

/**
 * "screen": this browser cannot draw the room at all. "road": something did not arrive, so trying again may help.
 * "rest": the browser keeps the graphics card back for a while after a failure; the room tries again by itself.
 */
export type Failure = "screen" | "road" | "rest";

/** Why is there no picture? */
function askForScreen(): Failure {
  const test = document.createElement("canvas");
  let reason = "";
  test.addEventListener("webglcontextcreationerror", (event) => (reason = (event as WebGLContextEvent).statusMessage));
  const gl = test.getContext("webgl2");
  if (!gl) return /block|loss|lost/i.test(reason) ? "rest" : "screen";
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return "road";
}

type Overlay = { kind: "desk" } | { kind: "plan" } | { kind: "help" } | { kind: "picture"; name: Picture } | null;

const EMPTY: RoomView = { label: null, usable: false, caption: null, scope: false, seated: false, pointerLocked: false, centred: false, lamps: true, doorOpen: false, record: false, midnight: false, muted: false };
const nothing = () => () => {};

export default function Room({ holdSeconds }: { holdSeconds: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<Experience | null>(null);
  const [progress, setProgress] = useState(0);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [entered, setEntered] = useState(false);
  const [introGone, setIntroGone] = useState(false);
  /** Goes up whenever the room has to be built again. */
  const [life, setLife] = useState(0);
  const [dark, setDark] = useState(false);
  const current = useRef<Experience | null>(null);
  const memory = useRef<Memory | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [hint, setHint] = useState(false);
  /** The guest came in with the keyboard, so the first hint speaks of keys. */
  const [keyboard, setKeyboard] = useState(false);
  /** Something has happened to a stay while nobody was at the desk. */
  const [unread, setUnread] = useState(false);
  /** News that came before there was a room to say it in. */
  const earlyNews = useRef<DeskEvent | null>(null);
  const isAtDesk = overlay?.kind === "desk";
  const view = useSyncExternalStore(room?.subscribe ?? nothing, room?.getView ?? (() => EMPTY), () => EMPTY);

  // ---- A graphics card can fail for a moment: a new driver, a long sleep, another program that asks for too much.
  useEffect(() => {
    const element = canvas.current!;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    const lost = (event: Event) => {
      event.preventDefault(); // or it would never come back
      if (current.current) {
        memory.current = current.current.remember();
        // the second time it may have been the room that asked for too much
        if (++failures > 1) memory.current.quality = memory.current.quality === "high" ? "medium" : "low";
      }
      setDark(true);
      clearTimeout(timer);
      timer = setTimeout(() => setFailure("road"), 6000);
    };
    const restored = () => {
      clearTimeout(timer);
      setLife((n) => n + 1);
    };
    element.addEventListener("webglcontextlost", lost);
    element.addEventListener("webglcontextrestored", restored);
    return () => {
      clearTimeout(timer);
      element.removeEventListener("webglcontextlost", lost);
      element.removeEventListener("webglcontextrestored", restored);
    };
  }, []);

  // ---- The room itself. It is loaded behind the title card.
  useEffect(() => {
    let gone = false;
    let made: Experience | null = null;
    setRoom(null);
    setFailure(null);
    const query = new URLSearchParams(location.search);
    const wanted = query.get("quality");
    import("@/lib/room/experience")
      .then(({ Experience }) =>
        Experience.create({
          canvas: canvas.current!,
          quality: wanted === "low" || wanted === "medium" || wanted === "high" ? (wanted satisfies Quality) : undefined,
          calm: matchMedia("(prefers-reduced-motion: reduce)").matches,
          onProgress: (f) => !gone && setProgress(f),
          onReservations: () => setOverlay({ kind: "desk" }),
          onPicture: (name) => setOverlay({ kind: "picture", name }),
          memory: memory.current,
        }),
      )
      .then((experience) => {
        made = experience;
        if (gone) return experience.dispose();
        if (query.has("debug")) Object.assign(window, { room: experience });
        current.current = experience;
        setRoom(experience);
        setProgress(1);
        setDark(false);
      })
      .catch((error: unknown) => {
        if (gone || canvas.current?.getContext("webgl2")?.isContextLost()) return;
        console.error(error);
        setFailure(askForScreen());
      });
    return () => {
      gone = true;
      current.current = null;
      made?.dispose();
    };
  }, [life]);

  useEffect(() => {
    if (failure !== "rest") return;
    const timer = setInterval(() => {
      if (askForScreen() === "road") setLife((n) => n + 1);
    }, 10_000);
    return () => clearInterval(timer);
  }, [failure]);

  function enter(byKeyboard: boolean) {
    if (!room || entered) return;
    setKeyboard(byKeyboard);
    void room.audio.unlock(); // has to happen within the click
    setEntered(true);
    setHint(true);
  }

  useEffect(() => {
    if (!room || !entered) return;
    void room.audio.unlock();
    room.start();
    room.enter();
    if (earlyNews.current) room.bookingEvent(earlyNews.current.type, earlyNews.current.news);
    earlyNews.current = null;
  }, [room, entered]);

  // Browsers allow sound only after a gesture; every later gesture may wake it up again.
  useEffect(() => {
    if (!room || !entered) return;
    const wake = () => void room.audio.unlock();
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    return () => {
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
  }, [room, entered]);

  useEffect(() => {
    if (room && entered) room.setPaused(overlay !== null);
  }, [room, entered, overlay]);

  useEffect(() => {
    if (isAtDesk) setUnread(false);
  }, [isAtDesk]);

  function hearDesk(event: DeskEvent) {
    const news = isAtDesk ? undefined : event.news;
    if (room && entered) room.bookingEvent(event.type, news);
    else if (news) earlyNews.current = event;
    if (news && event.type !== "expiring") setUnread(true);
  }

  // ---- The first hint disappears as soon as the guest has understood.
  useEffect(() => {
    if (!hint || !room) return;
    const start = room.player.position.clone();
    const timer = setInterval(() => {
      if (room.player.position.distanceTo(start) > 0.5) setHint(false);
    }, 500);
    return () => clearInterval(timer);
  }, [hint, room]);

  // ---- Shortcuts
  useEffect(() => {
    if (!entered || overlay) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select")) return;
      if (event.code === "KeyB") setOverlay({ kind: "desk" });
      else if (event.code === "KeyP") setOverlay({ kind: "plan" });
      else if (event.code === "KeyH") setOverlay({ kind: "help" });
      else if (event.code === "KeyM" && room) room.setMuted(!room.view.muted);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [entered, overlay, room]);

  const close = useCallback(() => setOverlay(null), []);
  const goTo = useCallback(
    (name: SpotName) => {
      setOverlay(null);
      // the menu has to be gone before the guest can walk again
      setTimeout(() => room?.goTo(name));
    },
    [room],
  );

  function moveLabel(event: React.PointerEvent) {
    const element = label.current;
    if (!element) return;
    element.style.translate = `${event.clientX}px ${event.clientY}px`;
    // the longest text is about 330 pixels wide; near an edge it goes to the other side of the pointer
    element.toggleAttribute("data-flip-x", event.clientX > innerWidth - 350);
    element.toggleAttribute("data-flip-y", event.clientY > innerHeight - 64);
  }

  // the buttons go away while a guest looks through the telescope, and the focus would go with them
  useEffect(() => {
    if (entered && document.hasFocus() && document.activeElement === document.body) canvas.current?.focus({ preventScroll: true });
  }, [entered, view.scope]);

  const showUi = entered && !view.scope;
  return (
    <main className={styles.room} onPointerMove={moveLabel}>
      <canvas
        ref={canvas}
        className={styles.canvas}
        tabIndex={0}
        // the ring shows where Tab has led, not that somebody is walking about with the keyboard
        onKeyUp={(event) => event.key === "Tab" && event.currentTarget.toggleAttribute("data-ring", true)}
        onKeyDown={(event) => event.currentTarget.toggleAttribute("data-ring", false)}
        onBlur={(event) => event.currentTarget.toggleAttribute("data-ring", false)}
        aria-label="The Mitzihorn Suite in 3D. W A S D or the arrow keys walk, E uses what is in front of you. The room plan and the reservations are also available as buttons."
      />

      {entered && dark && !failure && (
        <p className={styles.dark} role="status">
          A fuse. The caretaker is already on the stairs.
        </p>
      )}

      {entered && room && !dark && (
        <>
          <div ref={label} className={styles.pointer} data-centred={view.pointerLocked || view.centred || undefined}>
            {view.pointerLocked && <i className={styles.dot} data-usable={view.usable || undefined} />}
            {view.label && overlay === null && (
              <span className={styles.label}>
                {view.centred && <kbd>E</kbd>}
                {view.label}
              </span>
            )}
          </div>
          {view.caption && (
            <p className={styles.caption} role="status" key={view.caption}>
              {view.caption}
            </p>
          )}
          {hint && !view.caption && overlay === null && (
            <p className={styles.caption}>
              {keyboard ? "Walk with W A S D or the arrow keys. E uses what is in front of you, P opens the room plan." : "Drag to look around. Click on the floor to walk there."}
            </p>
          )}
          {showUi && (
            <Hud
              view={view}
              unread={unread}
              onDesk={() => setOverlay({ kind: "desk" })}
              onPlan={() => setOverlay({ kind: "plan" })}
              onHelp={() => setOverlay({ kind: "help" })}
              onMute={() => room?.setMuted(!view.muted)}
            />
          )}
          {view.scope && (
            <button
              type="button"
              className={styles.stepBack}
              onClick={() => {
                room?.closeScope();
                canvas.current?.focus({ preventScroll: true });
              }}
            >
              Step back from the telescope
            </button>
          )}
        </>
      )}

      {(!introGone || failure) && (
        <Intro progress={progress} ready={room !== null} failure={failure} leaving={entered && !failure} onEnter={enter} onGone={() => setIntroGone(true)} onDesk={() => setOverlay({ kind: "desk" })} />
      )}

      {overlay?.kind === "plan" && <PlanCard onClose={close} onGo={goTo} />}
      {overlay?.kind === "help" && room && <HelpCard onClose={close} calm={room.player.calm} onCalm={(calm) => (room.player.calm = calm)} />}
      {overlay?.kind === "picture" && room && <PictureCard name={overlay.name} canvas={room.picture(overlay.name)} onClose={close} />}
      <Reservations open={isAtDesk} holdSeconds={holdSeconds} onClose={close} onEvent={hearDesk} />
    </main>
  );
}
