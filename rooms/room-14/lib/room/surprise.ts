/*
 * What happens when you ring. One timeline, in seconds, that drives the lamps,
 * the window light, the ocean, the neighbour, the sound and the captions, and
 * hands everything back exactly as it found it.
 */
import * as THREE from "three";
import type { Ocean, RoomAudio } from "./types";
import type { Leviathan } from "./leviathan";

export const DURATION = 40;

/** What the surprise asks of the room this frame. */
export interface Mood {
  /** Multiplies the lamps: 1 leaves them as the switch says. */
  lamps: number;
  windowLevel: number;
  windowTint: THREE.Color;
  /** Forces the dark-adapted look, 0..1. */
  dark: number;
  shake: number;
  /** How hard loose things rattle and swing. */
  rattle: number;
  /** How much the room is lit by her eye. */
  gaze: number;
}

export interface SurpriseCues {
  audio: RoomAudio;
  ocean: Ocean;
  leviathan: Leviathan;
  caption(text: string, seconds: number): void;
  lookAtWindow(): void;
  gift(): void;
}

const smooth = (from: number, to: number, t: number) => {
  const k = Math.min(Math.max((t - from) / (to - from), 0), 1);
  return k * k * (3 - 2 * k);
};
/**
 * A failing filament: a few distinct dips rather than a strobe, never more
 * than three in any second, for guests who are sensitive to flashing.
 */
const dips = (t: number, at: number[]) => (at.some((start) => t >= start && t < start + 0.16) ? 0.12 : 1);
/** Rises between a and b, holds, falls between c and d. */
const window_ = (a: number, b: number, c: number, d: number, t: number) => smooth(a, b, t) * (1 - smooth(c, d, t));

export function createSurprise(cues: SurpriseCues) {
  const { audio, ocean, leviathan } = cues;
  let t = -1;
  let visits = 0;
  let next = 0;
  const mood: Mood = { lamps: 1, windowLevel: 1, windowTint: new THREE.Color(1, 1, 1), dark: 0, shake: 0, rattle: 0, gaze: 0 };
  const headOffset = new THREE.Vector3();
  const gold = new THREE.Color(4.2, 1.5, 0.32);
  const white = new THREE.Color(1, 1, 1);

  const events: [number, () => void][] = [
    [0.25, () => audio.brassBell(3)],
    [0.4, () => cues.caption("You ring the bell.", 2.6)],
    [2.2, () => { audio.duck(1); audio.powerFailure(); }],
    [3.3, () => ocean.setPresence(1)],
    [3.8, () => cues.caption("The fish are leaving.", 3)],
    [4.6, () => { audio.whaleSong(0); audio.rumble(5, 0.45); }],
    [5.2, () => cues.lookAtWindow()],
    [7.6, () => { audio.hullCreak(); audio.rumble(6, 0.8); cues.caption("Something is going past.", 3.4); }],
    [11.4, () => audio.heartbeat(5)],
    [14.2, () => audio.eyeOpen()],
    [17.2, () => cues.caption("She is looking at you.", 4)],
    [21.4, () => { audio.whaleSong(1); audio.rumble(4.5, 1); }],
    [24.6, () => { cues.gift(); audio.gift(); }],
    [25.6, () => cues.caption("She leaves you something.", 4)],
    [29.8, () => { audio.whaleSong(2); audio.farewell(); }],
    [36.2, () => ocean.setPresence(0)],
    [36.8, () => audio.duck(0)],
    [38.2, () => cues.caption("The bell is quiet again. Ring whenever you like.", 4.5)],
  ];

  function reset() {
    t = -1;
    mood.lamps = 1;
    mood.windowLevel = 1;
    mood.windowTint.copy(white);
    mood.dark = 0;
    mood.shake = 0;
    mood.rattle = 0;
    mood.gaze = 0;
    leviathan.setHead(false, headOffset.set(0, 0, 0));
    leviathan.setBody(false, 0, -10, 1.6);
    leviathan.setOpen(0);
  }

  return {
    mood,
    isRunning: () => t >= 0,
    visits: () => visits,
    start() {
      if (t >= 0) return false;
      t = 0;
      next = 0;
      visits++;
      return true;
    },
    /** How far through, 0..1, for tests and the curious. */
    time: () => t,
    update(dt: number) {
      if (t < 0) return;
      t += dt;
      while (next < events.length && t >= events[next][0]) events[next++][1]();

      // Lamps: a stuttering failure, darkness, then a hesitant return.
      const lamps = 1 - smooth(2.2, 3.8, t) * 0.985;
      const returning = smooth(35.8, 38.4, t);
      mood.lamps = (lamps + (1 - lamps) * returning) * dips(t, [2.3, 2.75, 3.3]) * dips(t, [36.2, 36.85]);
      mood.dark = window_(2.6, 4.4, 35.4, 38, t);

      // The window: dims as she passes, then turns gold with her eye.
      const passing = window_(7.8, 9.4, 11.6, 13.2, t);
      const gazing = window_(14.4, 17.2, 30.6, 33, t);
      mood.windowLevel = 1 - passing * 0.6 + gazing * (0.15 + Math.sin(t * 2.1) * 0.06) - window_(12.6, 13.4, 14.2, 15, t) * 0.7;
      mood.windowTint.copy(white).lerp(gold, gazing);
      mood.gaze = gazing;

      mood.shake =
        window_(4.6, 6, 8, 9.6, t) * 0.006 +
        window_(7.8, 9, 11.4, 13, t) * 0.014 +
        window_(21.4, 22.2, 23.6, 25.6, t) * 0.02 +
        window_(31, 32, 33, 35, t) * 0.006;
      mood.rattle = Math.min(1, window_(4.6, 6, 12, 15, t) + window_(21.4, 22.2, 24, 27, t) + window_(31, 32, 33, 36, t) * 0.5);

      // First pass of the body, close to the glass: slow enough to feel her length.
      if (t > 7.2 && t < 13.5) {
        const k = (t - 7.2) / 6.3;
        leviathan.setBody(true, (7 + 23 * (k * 0.75 + smooth(0, 1, k) * 0.25)) / 60, -9, 1.35);
      } else if (t > 31.2 && t < 38.2) {
        // And her leaving, further off, the whole length of her.
        leviathan.setBody(true, (6 + 44 * ((t - 31.2) / 7)) / 60, -11.5, 1.2);
      } else {
        leviathan.setBody(false, 0, -10, 1.6);
      }

      // The head settles into place in the dark, opens, and later sinks away.
      const arrive = smooth(12.4, 14.2, t);
      const leave = smooth(30.8, 33.8, t);
      headOffset.set(-leave * 3.5, -leave * 4.5, -(1 - arrive) * 3.5 - leave * 5);
      leviathan.setHead(t > 12.4 && t < 33.8, headOffset);

      const blink = (at: number, length: number) => window_(at, at + length * 0.45, at + length * 0.55, at + length, t);
      const open =
        smooth(14.2, 16.6, t) * (1 - smooth(29.4, 30.8, t)) * (1 - blink(19.2, 0.7)) * (1 - blink(26.6, 1.7) * 0.96);
      leviathan.setOpen(open);
      leviathan.setAttention(smooth(16.4, 17.4, t) * (1 - smooth(28.8, 30, t)));
      // Wide in the dark, narrowing as she finds you, then wide again with delight.
      const pupil = 0.36 - smooth(16.8, 17.5, t) * 0.19 + smooth(20.2, 23.4, t) * 0.17 + Math.sin(t * 3.3) * 0.004;
      leviathan.setPupil(pupil);
      leviathan.setGlow(0.25 + window_(12.6, 16, 30, 33, t) * 0.75 + window_(21.4, 22, 23, 25, t) * 0.5 + (t > 31 ? 0.6 : 0));

      if (t >= DURATION) reset();
    },
    reset,
  };
}
