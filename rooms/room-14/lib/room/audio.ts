/*
 * All sound of Room 14, synthesised with the Web Audio API. No samples.
 *
 * Nothing exists until unlock() is called from a user gesture; before that (and
 * where Web Audio is missing) every method does nothing. The parts live in
 * ./audio: graph (buses, reverb, limiter), ambience, cues, whale and music.
 */
import { Ambience } from "./audio/ambience";
import { celesta } from "./audio/buffers";
import * as cues from "./audio/cues";
import { Graph } from "./audio/graph";
import { Gramophone, recordNotes } from "./audio/music";
import { clamp } from "./audio/util";
import { whaleSong } from "./audio/whale";
import type { RoomAudio } from "./types";

export function createAudio(context?: BaseAudioContext): RoomAudio {
  let ctx: BaseAudioContext | null = context ?? null;
  let graph: Graph | null = null;
  let ambience: Ambience | null = null;
  let gramophone: Gramophone | null = null;
  let warmTimer: ReturnType<typeof setTimeout> | null = null;
  let ownsContext = false;
  let offline = false;
  let muted = false;
  let darkness = 0;
  let ducked = 0;
  let unlockedAt = 0;
  let disposed = false;

  const warn = (error: unknown) => console.warn("[room audio]", error);

  /** When each cue last started, on the audio clock. */
  const started = new Map<string, number>();

  /** Desktop browsers can suspend a context later on; any sound may revive it. */
  const wake = () => {
    if (disposed || offline || !graph || !ctx) return;
    if (ctx.state === "running" || ctx.state === "closed") return;
    void (ctx as AudioContext).resume().catch(warn);
  };

  /** The graph, if it can make sound right now. */
  const live = (): Graph | null => {
    if (!graph || disposed) return null;
    // A context that never started would later replay everything at once.
    if (!offline && graph.ctx.state !== "running" && Date.now() - unlockedAt > 1500) return null;
    return graph;
  };

  /**
   * Plays a one-shot. Calls closer together than `gap` seconds are ignored and
   * at most `max` of one kind sound at once, however often it is asked for.
   */
  const cue = (name: string, gap: number, max: number, play: (g: Graph) => void) => {
    wake();
    const g = live();
    if (!g) return;
    const now = g.ctx.currentTime;
    if (now - (started.get(name) ?? -Infinity) < gap) return;
    started.set(name, now);
    try {
      g.capped(name, max, () => play(g));
    } catch (error) {
      warn(error); // a sound must never take the room down with it
    }
  };

  /** Renders the sound buffers one per tick, so no single frame pays for all. */
  const warmUp = () => {
    const notes = new Set([...cues.chimeNotes, ...recordNotes()]);
    const queue = [...cues.warmUp, ...[...notes].map((n) => [`celesta${n}`, celesta(n)] as const)];
    const next = () => {
      const item = queue.shift();
      if (!item || !graph) return;
      try {
        graph.sample(item[0], item[1]);
      } catch (error) {
        warn(error);
        return;
      }
      warmTimer = setTimeout(next, 40);
    };
    warmTimer = setTimeout(next, 120);
  };

  return {
    unlock() {
      if (disposed) return;
      unlockedAt = Date.now();
      try {
        if (!ctx) {
          if (typeof window === "undefined") return;
          const Context =
            window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!Context) return;
          ctx = new Context({ latencyHint: "interactive" });
          ownsContext = true;
        }
        offline = typeof OfflineAudioContext !== "undefined" && ctx instanceof OfflineAudioContext;
        if (!graph) {
          graph = new Graph(ctx, muted);
          if (ducked) graph.duck(ducked);
          ambience = new Ambience(graph, darkness);
          gramophone = new Gramophone(graph);
          if (!offline) warmUp();
        }
        if (!offline && ctx.state !== "running") void (ctx as AudioContext).resume().catch(warn);
      } catch (error) {
        warn(error);
      }
    },

    setMuted(value) {
      muted = value;
      graph?.setMuted(value);
    },
    isMuted: () => muted,

    setDarkness(value) {
      darkness = clamp(value || 0, 0, 1);
      ambience?.setDarkness(darkness);
    },

    update(dt) {
      const g = live();
      if (!g || (!offline && g.ctx.state !== "running")) return;
      try {
        gramophone?.pump();
        if (!muted && ducked < 0.3) ambience?.update(dt);
      } catch (error) {
        warn(error);
      }
    },

    switchClick: (on) => cue("switch", 0.03, 6, (g) => cues.switchClick(g, on)),
    buttonPress: () => cue("button", 0.05, 4, cues.buttonPress),
    brassBell: (strokes) => cue("bell", 0.15, 3, (g) => cues.brassBell(g, strokes)),
    glassTap: () => cue("glass", 0.04, 6, cues.glassTap),
    doorKnock: () => cue("door", 0.2, 3, cues.doorKnock),
    uiTick: () => cue("tick", 0.03, 6, cues.uiTick),
    pageTurn: () => cue("page", 0.08, 4, cues.pageTurn),
    confirmChime: () => cue("chime", 0.12, 3, cues.confirmChime),
    errorTone: () => cue("error", 0.12, 2, cues.errorTone),
    bubbles: () => cue("bubbles", 0.1, 4, cues.bubbles),

    toggleMusic() {
      wake();
      if (live()) {
        try {
          if (gramophone?.playing) gramophone.stop();
          else gramophone?.start();
        } catch (error) {
          warn(error);
        }
      }
      return gramophone?.playing ?? false;
    },

    duck(amount) {
      const value = clamp(amount || 0, 0, 1);
      if (value === ducked || (Math.abs(value - ducked) < 0.01 && value > 0 && value < 1)) return;
      ducked = value;
      graph?.duck(value);
    },
    powerFailure: () => cue("power", 1, 1, cues.powerFailure),
    whaleSong: (variant) => cue(`whale${variant}`, 1, 1, (g) => whaleSong(g, variant)),
    rumble: (seconds, intensity) => cue("rumble", 0.5, 3, (g) => cues.rumble(g, seconds, intensity)),
    hullCreak: () => cue("creak", 0.25, 3, (g) => cues.hullCreak(g)),
    heartbeat: (beats) => cue("heart", 1, 1, (g) => cues.heartbeat(g, beats)),
    eyeOpen: () => cue("eye", 1, 1, cues.eyeOpen),
    gift: () => cue("gift", 1, 1, cues.gift),
    farewell: () => cue("farewell", 1, 1, cues.farewell),

    dispose() {
      if (disposed) return;
      disposed = true;
      if (warmTimer !== null) clearTimeout(warmTimer);
      gramophone?.dispose();
      ambience?.dispose();
      graph?.dispose();
      graph = null;
      ambience = null;
      gramophone = null;
      if (ownsContext) void (ctx as AudioContext).close().catch(warn);
    },
  };
}
