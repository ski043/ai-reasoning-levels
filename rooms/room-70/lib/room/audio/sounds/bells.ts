// Everything that is struck and keeps ringing.
import { curve, type Mode, type Rng } from "../dsp";
import { finish, Tape } from "../tape";

/** Strike note of the midnight bell: C4, the fifth of F major, so that it fits every chord of the finale. */
export const MIDNIGHT_BELL_HZ = 261.626;

/** A real bell is never perfectly round: every mode is a pair of close pitches that beat against each other. */
function pair([frequency, amplitude, decay]: Mode, beatsPerSecond: number): Mode[] {
  return [
    [frequency - beatsPerSecond / 2, amplitude * 0.72, decay],
    [frequency + beatsPerSecond / 2, amplitude * 0.28, decay * 0.93],
  ];
}

/** The small brass bell on a reception desk, rung by a push button on its top. */
export function serviceBell(rate: number, rng: Rng) {
  const tape = new Tape(rate, 3.4, rng);
  const f = 2093 * rng.range(0.998, 1.002);
  const brass: Mode[] = [
    ...pair([f, 1, 3.1], 3.1),
    ...pair([f * 2.47, 0.62, 1.7], 7.5),
    ...pair([f * 4.38, 0.36, 0.8], 11),
    ...pair([f * 6.6, 0.16, 0.35], 17),
    [f * 1.51, 0.05, 0.5],
  ];
  const plunger: Mode[] = [[310, 0.6, 0.03], [890, 0.5, 0.022], [1720, 0.3, 0.015]];
  tape.strike(0.004, plunger, { gain: 0.18, contact: 0.0006 });
  tape.strike(0.026, brass, { gain: 1, contact: 0.00009 });
  tape.burst(0.026, { band: [3000, 14000], decay: 0.008, gain: 0.35 });
  tape.strike(0.17, plunger, { gain: 0.13, contact: 0.0005, spread: 0.05 });
  return finish(tape, 0.5);
}

/** A souvenir snow globe is shaken: glass, a slosh of water, and glitter that sings as it sinks. */
export function miniGlobe(rate: number, rng: Rng) {
  const tape = new Tape(rate, 3, rng);
  const glass: Mode[] = [[2340, 0.8, 0.5], [2352, 0.4, 0.45], [4180, 0.6, 0.32], [6730, 0.35, 0.2], [9900, 0.15, 0.1]];
  tape.strike(0.004, glass, { gain: 0.42, contact: 0.0002 });
  tape.strike(0.12, glass, { gain: 0.18, contact: 0.0003, spread: 0.002 });
  tape.noise(0.02, 0.9, { center: curve([[0, 420], [0.2, 900], [0.5, 520], [0.85, 380]]), q: 2.2, gain: curve([[0, 0], [0.12, 0.16], [0.35, 0.08], [0.55, 0.1], [0.85, 0]]) });
  // Glitter: notes of an F major pentatonic, very high, thick at first and then sparse.
  const scale = [1396.9, 1568, 1760, 2093, 2349.3, 2793.8, 3136, 3520, 4186, 4698.6];
  let t = 0.05;
  while (t < 2.3) {
    const f = scale[Math.floor(rng.next() * scale.length)] * rng.range(0.996, 1.004);
    const level = (0.08 + 0.3 * rng.next() ** 2) * (1 - t / 2.7);
    tape.strike(t, [[f, 1, rng.range(0.35, 0.9)], [f * 2.76, 0.35, 0.16], [f * 5.4, 0.12, 0.05]], { gain: level, contact: 0.00012 });
    t += rng.wait(26 * (1 - t / 2.6) ** 1.5 + 3);
  }
  return finish(tape, 0.5);
}

/**
 * The big bell that strikes twelve. Partials follow a tuned bell (hum an octave below, then prime, third,
 * fifth and octave), but with a major third instead of the usual minor one, so that it sounds
 * festive and agrees with the music.
 */
export function midnightBell(rate: number, rng: Rng) {
  const tape = new Tape(rate, 8.5, rng);
  const f = MIDNIGHT_BELL_HZ;
  const partials: Mode[] = [
    ...pair([f * 0.5, 0.44, 7], 0.35),
    ...pair([f, 0.85, 6.5], 0.62),
    ...pair([f * 1.2599, 0.42, 5], 0.9),
    ...pair([f * 1.4983, 0.26, 3.4], 1.1),
    ...pair([f * 2, 1, 4.6], 0.8),
    ...pair([f * 2.52, 0.3, 2.3], 1.7),
    ...pair([f * 2.997, 0.46, 2.6], 1.4),
    ...pair([f * 4.02, 0.46, 1.9], 2.2),
    ...pair([f * 5.06, 0.32, 1.3], 2.9),
    ...pair([f * 6.12, 0.26, 1], 3.7),
    ...pair([f * 7.25, 0.2, 0.75], 4.5),
    ...pair([f * 8.5, 0.15, 0.55], 6),
    ...pair([f * 9.8, 0.1, 0.4], 7),
  ];
  // The wrought-iron clapper: a soft, heavy blow with a short clank that dies at once.
  tape.strike(0.004, partials, { gain: 1, contact: 0.00042 });
  tape.strike(0.004, [[1184, 0.35, 0.12], [1857, 0.4, 0.1], [2719, 0.3, 0.07], [3921, 0.2, 0.05]], { gain: 0.6, contact: 0.0003, spread: 0.01 });
  tape.burst(0.004, { band: [300, 3600], decay: 0.03, gain: 0.35 });
  tape.burst(0.004, { band: [50, 200], decay: 0.12, gain: 0.4 });
  return finish(tape, 1.6);
}
