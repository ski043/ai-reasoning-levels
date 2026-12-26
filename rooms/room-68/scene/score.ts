import { bell, pitch, pluck } from "./instruments";
import { random } from "./random";
import { Tape } from "./tape";
import { END, REST, STROKES } from "./time";

/**
 * Midnight, as sound. Rendered once onto a tape while the visitor looks around,
 * so that it can be played forwards when the button is pressed, and backwards
 * when time is taken back.
 */

export interface Cue {
  at: number;
  size: number;
  pan: number;
  crackle: boolean;
}

export const RATE = 32000;
const LENGTH = END - REST + 0.5;
const when = (t: number) => t - REST;

/** Auld Lang Syne as a waltz: bars of three beats, as [note, beats]. */
const TUNE: [number, number][] = [
  [60, 1],
  [65, 2], [65, 1], [65, 2], [69, 1], [67, 2], [65, 1], [67, 2], [69, 1],
  [65, 2], [65, 1], [69, 2], [72, 1], [74, 3], [74, 2], [74, 1],
  [72, 2], [69, 1], [69, 2], [65, 1], [67, 2], [65, 1], [67, 2], [69, 1],
  [65, 2], [62, 1], [62, 2], [60, 1], [65, 3], [65, 3],
];
const CHORDS: [number, number[]][] = [
  [41, [57, 60, 65]], [41, [57, 60, 65]], [36, [58, 60, 64]], [36, [58, 60, 64]], [41, [57, 60, 65]], [39, [57, 60, 63]], [46, [58, 62, 65]], [46, [58, 62, 65]],
  [41, [57, 60, 65]], [41, [57, 60, 65]], [36, [58, 60, 64]], [36, [58, 60, 64]], [38, [57, 62, 65]], [36, [58, 60, 64]], [41, [57, 60, 65]], [41, [57, 60, 65]],
];

function waltz(tape: Tape, begins: number): void {
  const beat = 0.345;
  // The last bars grow slower, like the dancers and like time.
  const at = (b: number) => begins + b * beat + Math.max(0, b - 40) ** 2 * 0.0062;
  let b = -1;
  for (const [note, beats] of TUNE) {
    const t = at(b);
    const length = at(b + beats) - t;
    pluck(tape, t, note + 12, 0.050, 1.5 + length, "celesta", 0.15);
    pluck(tape, t, note + 24, 0.018, 1.0 + length, "celesta", -0.2);
    tape.strings(t, [pitch(note)], length, 0.020, 2100);
    b += beats;
  }
  CHORDS.forEach(([root, chord], bar) => {
    const t = at(bar * 3);
    pluck(tape, t, root, 0.15, 1.1, "bass", -0.1);
    for (const k of [1, 2]) {
      for (const [i, n] of chord.entries()) pluck(tape, at(bar * 3 + k) + i * 0.006, n, 0.026, 0.34, "piano", 0.25);
    }
    tape.strings(t, chord.map(pitch), at(bar * 3 + 3) - t, 0.0085, 1100);
  });
}

export function renderMidnight(cues: Cue[]): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const tape = new Tape(LENGTH, RATE);
  const next = random(12);

  // The glass that has been falling for so long.
  const smash = when(-0.72);
  tape.burst(smash, { level: 0.30, lasts: 0.10, from: 5200, to: 3000, q: 0.6, pan: -0.6, wet: 0.5 });
  for (let i = 0; i < 26; i++) {
    const t = smash + next() ** 2 * 0.7;
    pluck(tape, t, 98 + next() * 26, 0.020 * (1 - (t - smash)), 0.10 + next() * 0.25, "celesta", -0.7 + next() * 0.4);
  }

  // The bell of the house. The room is right behind it.
  STROKES.forEach((t, i) => bell(tape, when(t), 174.6 / 2, i === 0 ? 0.62 : 0.5, 6.5));
  // The works: a tick for every second.
  for (let s = 0; s < END; s++) {
    tape.burst(when(s) + 0.001, { level: 0.16, lasts: 0.022, from: 3400, to: 1700, q: 2.2, wet: 0.3 });
    tape.burst(when(s) + 0.012, { level: 0.10, lasts: 0.05, from: 620, to: 330, q: 3 });
  }

  // The sky. Sound is slower than light.
  for (const cue of cues) {
    if (cue.at < -1.6) continue;
    const t = when(cue.at) + 0.30;
    if (t < 0.02 || t > LENGTH - 0.4) continue;
    const s = Math.min(1.1, cue.size);
    tape.burst(t, { level: 0.50 * s, lasts: 0.55, from: 240, to: 48, q: 0.5, pan: cue.pan * 0.7, kind: "lowpass", wet: 0.7 });
    tape.burst(t, { level: 0.10 * s, lasts: 0.12, from: 1900, to: 500, q: 0.5, pan: cue.pan * 0.8, wet: 0.5 });
    tape.tone(t, { frequency: 84, to: 34, glide: 0.35, level: 0.30 * s, attack: 0.001, lasts: 0.5, wet: 0 });
    if (cue.crackle) {
      for (let i = 0; i < 26; i++) {
        const c = t + 0.35 + next() * 1.5;
        if (c < LENGTH - 0.1) tape.burst(c, { level: 0.03 + next() * 0.045, lasts: 0.018 + next() * 0.02, from: 3500 + next() * 3000, to: 2400, q: 1, pan: cue.pan * 0.8 + (next() - 0.5) * 0.3, wet: 0.2 });
      }
    }
  }

  // The guests, as they come back.
  tape.murmur([[when(0), 0], [when(0.8), 0.055], [when(4), 0.020], [when(20), 0.008], [when(END), 0]]);
  for (let i = 0; i < 26; i++) {
    const woman = next() > 0.45;
    tape.cheer(when(0.12 + next() * 1.7), (woman ? 330 : 185) * (0.85 + next() * 0.45), 0.9 + next() * 1.1, 0.030, next() * 1.6 - 0.8, 1.15 + next() * 0.3);
  }
  for (let i = 0; i < 9; i++) {
    tape.cheer(when(19.6 + next() * 1.8), (next() > 0.45 ? 320 : 180) * (0.9 + next() * 0.4), 0.8 + next() * 0.8, 0.020, next() * 1.6 - 0.8, 1.2);
  }
  // Glasses, here and there.
  for (let i = 0; i < 9; i++) {
    const t = when(1.2 + next() * 20);
    const n = 93 + Math.floor(next() * 9);
    pluck(tape, t, n, 0.022, 0.9, "celesta", next() * 1.6 - 0.8);
    pluck(tape, t + 0.012, n + 4.3, 0.018, 0.8, "celesta", next() * 1.6 - 0.8);
  }

  // Champagne, and the fire.
  for (let i = 0; i < 620; i++) {
    const t = next() * (LENGTH - 0.4);
    if (i % 3) tape.burst(t, { level: 0.005 + next() * 0.007, lasts: 0.010, from: 5000 + next() * 5000, to: 4000, q: 2, pan: -0.45 });
    else tape.burst(t, { level: next() ** 4 * 0.10 + 0.004, lasts: 0.012 + next() * 0.02, from: 1200 + next() * 2200, to: 700, q: 1.4, pan: -0.8, wet: 0.2 });
  }

  waltz(tape, when(2.05));
  return tape.finish(0.42);
}
