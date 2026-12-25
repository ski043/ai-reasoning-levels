// Sound for Room 53, synthesised with the Web Audio API. No audio files.
//
// Safe to import on the server: nothing touches `window` until unlock().

import { LOOKAHEAD, createSoundEngine, type SoundEngine } from "./engine.ts";

export type RoomAudio = {
  unlock(): void;
  setMuted(muted: boolean): void;
  readonly muted: boolean;
  setProximity(p: { fire: number; window: number }): void;
  switchClick(on: boolean): void;
  buttonPress(): void;
  shake(seconds: number): void;
  whoosh(seconds: number): void;
  arrive(): void;
  musicBox(play: boolean): void;
  readonly musicPlaying: boolean;
  purr(): void;
  fireFlare(): void;
  pageTurn(): void;
  stamp(): void;
  sparkle(): void;
  deny(): void;
  dispose(): void;
};

const TICK_MS = 150;

export function createRoomAudio(): RoomAudio {
  let ctx: AudioContext | null = null;
  let engine: SoundEngine | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let muted = false;
  let disposed = false;
  let resumeAskedAt = -Infinity;
  const proximity = { fire: 0.5, window: 0.3 };

  // A hidden tab may only get one timer a second, so look further ahead there.
  const tick = () => engine?.tick(typeof document !== "undefined" && document.hidden ? LOOKAHEAD * 2 : LOOKAHEAD);

  const onVisibility = () => {
    if (!document.hidden) resume();
    tick();
  };

  const resume = () => {
    if (!ctx || ctx.state === "running" || ctx.state === "closed") return;
    resumeAskedAt = performance.now();
    ctx.resume().catch(() => {});
  };

  /**
   * The engine, if a sound played now would actually be heard. While a context
   * is suspended its clock stands still, so sounds would pile up and all burst
   * out together later; drop them instead (except just after unlock()).
   */
  const live = (): SoundEngine | null => {
    if (!ctx || !engine) return null;
    return ctx.state === "running" || performance.now() - resumeAskedAt < 800 ? engine : null;
  };

  const create = (): void => {
    const Context =
      typeof window === "undefined"
        ? undefined
        : (window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    if (!Context) return;
    try {
      ctx = new Context({ latencyHint: "interactive" });
      engine = createSoundEngine(ctx);
    } catch (error) {
      // A room without sound is better than a room that crashes.
      console.warn("Room audio unavailable", error);
      ctx?.close().catch(() => {});
      ctx = null;
      engine = null;
      return;
    }
    engine.setProximity(proximity);
    if (muted) engine.setMuted(true);
    engine.start();
    timer = setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", onVisibility);
  };

  return {
    unlock() {
      if (disposed) return;
      if (!ctx) create();
      resume();
    },

    setMuted(value) {
      muted = value;
      engine?.setMuted(value);
    },

    get muted() {
      return muted;
    },

    setProximity(p) {
      proximity.fire = p.fire;
      proximity.window = p.window;
      engine?.setProximity(proximity);
    },

    switchClick: (on) => live()?.switchClick(on),
    buttonPress: () => live()?.buttonPress(),
    shake: (seconds) => live()?.shake(seconds),
    whoosh: (seconds) => live()?.whoosh(seconds),
    arrive: () => live()?.arrive(),
    purr: () => live()?.purr(),
    fireFlare: () => live()?.fireFlare(),
    pageTurn: () => live()?.pageTurn(),
    stamp: () => live()?.stamp(),
    sparkle: () => live()?.sparkle(),
    deny: () => live()?.deny(),

    musicBox(play) {
      if (play) live()?.musicBox(true);
      else engine?.musicBox(false);
    },

    get musicPlaying() {
      return engine?.musicPlaying ?? false;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      clearInterval(timer);
      const closing = ctx;
      if (engine) {
        document.removeEventListener("visibilitychange", onVisibility);
        engine.dispose();
        engine = null;
      }
      ctx = null;
      if (closing) setTimeout(() => void closing.close().catch(() => {}), 350);
    },
  };
}
