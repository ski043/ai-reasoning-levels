/**
 * The one thing the red button does. Everything here is a function of the time
 * since it was pressed, so it can be run as often as anyone dares.
 */
import * as THREE from "three";
import type { Audio } from "./audio";
import { clamp01, lerp, smooth } from "./shared";

export const WAKE_LENGTH = 42;

/** Rises from 0 to 1 between a and b, holds, and falls to 0 between c and d. */
const pulse = (t: number, a: number, b: number, c: number, d: number) => smooth(a, b, t) * (1 - smooth(c, d, t));

/** A slow closing and opening of the eye centred on `at`. */
const blink = (t: number, at: number) => 1 - pulse(t, at - 0.75, at - 0.1, at + 0.15, at + 1.0);

// A stutter, not a strobe: fewer than three flashes a second, for guests who are sensitive to them.
const flickerOut = [1, 0.3, 0.7, 0.7, 0.18, 0.12, 0.05, 0];
const flickerIn = [0, 0.55, 0.18, 0.18, 0.7, 0.85, 1, 1];
export const flicker = (table: number[], progress: number) =>
  table[Math.min(table.length - 1, Math.floor(clamp01(progress) * table.length))];

export const lampsOff = (seconds: number) => flicker(flickerOut, seconds / 0.55);
export const lampsOn = (seconds: number) => flicker(flickerIn, seconds / 0.6);

export type WakeFrame = {
  active: boolean;
  /** Overrides the lamps while the neighbour is up; null leaves them to the switch. */
  lamps: number | null;
  rise: number;
  openness: number;
  pupil: number;
  shine: number;
  eyeLight: number;
  eyeMix: number;
  seaGain: number;
  flood: number | null;
  wave: number;
  bio: number;
  stir: number;
  flee: number;
  rumble: number;
  domeOpen: boolean;
  capDown: boolean;
  /** null: it is looking at the guest. */
  lookAt: THREE.Vector3 | null;
  /** Turn the guest toward the window, unless they are steering. */
  watch: boolean;
};

const asleep = (): WakeFrame => ({
  active: false,
  lamps: null,
  rise: 0,
  openness: 0,
  pupil: 0.2,
  shine: 0,
  eyeLight: 0,
  eyeMix: 0,
  seaGain: 1,
  flood: null,
  wave: 0,
  bio: 0,
  stir: 0,
  flee: 0,
  rumble: 0,
  domeOpen: false,
  capDown: false,
  lookAt: null,
  watch: false,
});

export function createWake(audio: Audio, say: (line: string | null) => void, finished: () => void) {
  let t = -1;
  const frame = asleep();
  const glance = new THREE.Vector3();
  let cues: [number, () => void][] = [];

  const script = (): [number, () => void][] => [
    [0.0, () => audio.dome(true)],
    [0.5, () => audio.button()],
    [0.9, () => audio.hush(0.04, 0.6)],
    [0.95, () => audio.lampSwitch(false)],
    [1.8, () => audio.sonar()],
    [3.0, () => audio.rumble(10)],
    [3.6, () => audio.groan()],
    [5.4, () => say("The hill is moving.")],
    [7.2, () => audio.groan()],
    [9.6, () => say(null)],
    [11.7, () => audio.reveal()],
    [13.4, () => audio.bubbles(22)],
    [17.3, () => say("She sees you.")],
    [20.0, () => audio.blink()],
    [21.3, () => say(null)],
    [21.5, () => audio.hum(10.2)],
    [22.4, () => say("She is humming the gramophone’s waltz.")],
    [23.5, () => audio.bubbles(9)],
    [27.0, () => say(null)],
    [28.5, () => audio.bubbles(9)],
    [32.0, () => audio.blink()],
    [32.6, () => say("Good night.")],
    [34.6, () => audio.dome(false)],
    [36.2, () => say(null)],
    [36.4, () => audio.lampSwitch(true)],
    [36.6, () => audio.rumble(4.5)],
    [37.0, () => audio.hush(1, 4)],
  ];

  return {
    get active() {
      return t >= 0;
    },
    start() {
      if (t >= 0) return false;
      t = 0;
      cues = script();
      return true;
    },
    update(dt: number, time: number): WakeFrame {
      if (t < 0) return frame;
      t += dt;
      while (cues.length && cues[0][0] <= t) cues.shift()![1]();
      if (t >= WAKE_LENGTH) {
        t = -1;
        Object.assign(frame, asleep());
        say(null);
        finished();
        return frame;
      }
      frame.active = true;
      frame.domeOpen = t < 34.6;
      frame.capDown = t > 0.45 && t < 1.0;
      const dark = t >= 0.95 && t < 36.4;
      const relighting = t >= 36.4 && t < 37.2;
      frame.lamps = dark ? lampsOff(t - 0.95) : relighting ? lampsOn(t - 36.4) : null;
      frame.flood = dark ? lerp(lampsOff(t - 0.95), 0.34, smooth(1.6, 4, t)) : null;
      frame.rumble = pulse(t, 2.9, 6, 10.5, 13.5) + pulse(t, 35.5, 37, 39, 41.5) * 0.3;
      frame.bio = pulse(t, 2.6, 5, 35, 40);
      frame.wave = lerp(0, 1.4, clamp01((t - 3.4) / 4.6)) * (1 - smooth(35.5, 40.5, t));
      frame.flee = pulse(t, 3.4, 7, 35, 41.5);
      frame.stir = pulse(t, 3.6, 8, 11, 16) + pulse(t, 35, 37, 39, 41.9) * 0.6;
      frame.rise = smooth(4.2, 12.2, t) * (1 - smooth(35.2, 41.8, t));

      // the lid: first a sliver, then all the way
      const opening = 0.11 * smooth(11.6, 12.4, t) + 0.89 * smooth(13.1, 14.9, t);
      frame.openness = opening * blink(t, 20.2) * blink(t, 32.2) * (1 - smooth(33.9, 35.1, t));

      const shining = smooth(11.6, 14.6, t) * (1 - smooth(34.0, 36.2, t));
      const lidded = 0.3 + 0.7 * frame.openness;
      frame.shine = shining;
      frame.eyeLight = shining * lidded;
      frame.eyeMix = shining;
      frame.seaGain = 1 + shining * lidded * (2.3 + 0.18 * Math.sin(time * 2.1));

      // it looks over the room before it finds you
      if (t < 15.0) frame.lookAt = glance.set(0.3, 1.6, 2);
      else if (t < 15.8) frame.lookAt = glance.set(-9, 1.0, 2);
      else if (t < 16.6) frame.lookAt = glance.set(7, 4.5, 0);
      else if (t < 17.3) frame.lookAt = glance.set(3, -1.5, -2.5);
      else frame.lookAt = null;
      const seen = smooth(17.3, 18.1, t);
      frame.pupil = lerp(0.17, 0.34, seen) + Math.sin(time * 1.7) * 0.008 - 0.05 * pulse(t, 14, 15, 16, 17);
      frame.watch = t > 3.0 && t < 35;
      return frame;
    },
    stop() {
      t = -1;
      cues = [];
      Object.assign(frame, asleep());
    },
  };
}
