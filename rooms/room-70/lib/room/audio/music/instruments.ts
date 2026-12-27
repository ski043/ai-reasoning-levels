import { Biquad, clamp, type Mode, type Rng, type Samples } from "../dsp";
import type { Tape } from "../tape";
import { hertz } from "./notation";

/** Every tine of the comb is off by a few cents, and always by the same amount. */
function mistuning(pitch: number) {
  const x = Math.sin(pitch * 127.1) * 43758.5453;
  return (x - Math.floor(x) - 0.5) * 11;
}

/**
 * One steel tine of a music box: a pin lifts it (a tiny scrape), it snaps free and rings.
 * A bar that is clamped at one end has its second tone at 6.27 times the first.
 */
export function tine(tape: Tape, when: number, pitch: number, loudness: number) {
  const { rng } = tape;
  const f = hertz(pitch + mistuning(pitch) / 100);
  const ring = clamp(2 * (880 / f) ** 0.62, 0.5, 4.2);
  const modes: Mode[] = [
    [f, 1, ring],
    [f * 1.0012, 0.22, ring * 1.25],
    [f * 2.003, 0.13, ring * 0.5],
    [f * 3.01, 0.075, ring * 0.36],
    [f * 4.03, 0.03, ring * 0.25],
    [f * 6.267, 0.3, 0.24],
    [f * 6.31, 0.1, 0.3],
    [f * 17.55, 0.12, 0.05],
  ];
  tape.burst(when - rng.range(0.004, 0.009), { band: [2400, 7500], decay: 0.007, gain: 0.11 * loudness });
  tape.strike(when, modes, { gain: loudness, contact: 0.00012 });
  // The wooden box knocks along.
  tape.strike(when, [[345, 0.6, 0.05], [610, 0.5, 0.04], [1080, 0.3, 0.03]], { gain: 0.1 * loudness, contact: 0.0005, spread: 0.02 });
}

/** A small tuned hand bell. */
export function handBell(tape: Tape, when: number, pitch: number, loudness: number) {
  const f = hertz(pitch);
  const ring = clamp(3.4 * (880 / f) ** 0.5, 1, 5);
  const modes: Mode[] = [
    [f * 0.9995, 0.6, ring],
    [f * 1.0007, 0.4, ring * 0.9],
    [f * 2, 0.34, ring * 0.55],
    [f * 3, 0.36, ring * 0.4],
    [f * 4.22, 0.22, ring * 0.26],
    [f * 5.4, 0.16, ring * 0.17],
    [f * 8.9, 0.09, ring * 0.08],
  ];
  tape.strike(when, modes, { gain: loudness, contact: 0.0002 });
}

const WAVE_SIZE = 2048;

/** One period of a bowed string, without any overtone above `limit` Hz (they would only sound harsh). */
function stringWave(f: number, limit: number): Samples {
  const wave = new Float32Array(WAVE_SIZE + 1);
  const overtones = Math.max(1, Math.min(22, Math.floor(limit / f)));
  for (let n = 1; n <= overtones; n++) {
    const level = (1 / n) * Math.exp(-(((n * f) / 3300) ** 2)) * (1 + 0.35 * Math.sin(n * 2.1));
    for (let i = 0; i <= WAVE_SIZE; i++) wave[i] += level * Math.sin((2 * Math.PI * n * i) / WAVE_SIZE);
  }
  return wave;
}

/**
 * A section of muted strings on one note. Five players, each with an own tuning, seat and vibrato.
 * `loudness` gets seconds from the start of the note.
 */
export function strings([left, right]: readonly [Tape, Tape], from: number, to: number, pitch: number, loudness: (t: number) => number) {
  const { rate, rng } = left;
  const f = hertz(pitch);
  const wave = stringWave(f, 6500);
  const players = 5;
  const attack = 0.34;
  const release = 0.5;
  const start = Math.round(from * rate);
  const end = Math.min(left.samples.length, Math.round((to + release) * rate));
  for (let p = 0; p < players; p++) {
    const tuning = 2 ** ((rng.bipolar() * 7) / 1200);
    const seat = (p + 0.5) / players + rng.bipolar() * 0.08;
    const gainLeft = Math.cos((seat * Math.PI) / 2) / players;
    const gainRight = Math.sin((seat * Math.PI) / 2) / players;
    const vibrato = rng.range(4.8, 6.1);
    const swing = rng.range(0, 6.28);
    const late = rng.range(0, 0.05);
    let phase = rng.next() * WAVE_SIZE;
    let step = 0;
    let level = 0;
    let slope = 0;
    for (let i = start; i < end; i++) {
      if ((i - start) % 64 === 0) {
        const t = (i - start) / rate;
        const depth = 0.0052 * clamp((t - 0.25) / 0.6);
        step = ((f * tuning * (1 + depth * Math.sin(2 * Math.PI * vibrato * t + swing))) / rate) * WAVE_SIZE;
        const bow = clamp((t - late) / attack);
        const lift = clamp((to + release - from - t) / release);
        const target = loudness(t) * bow * bow * (3 - 2 * bow) * lift * lift * (3 - 2 * lift);
        slope = (target - level) / 64;
      }
      level += slope;
      phase += step;
      if (phase >= WAVE_SIZE) phase -= WAVE_SIZE;
      const k = phase | 0;
      const s = (wave[k] + (wave[k + 1] - wave[k]) * (phase - k)) * level;
      left.samples[i] += s * gainLeft;
      right.samples[i] += s * gainRight;
    }
  }
}

/** The wooden body of the instruments, and the mute that takes the brilliance away. */
export function stringBody(tape: Tape) {
  const { rate, samples } = tape;
  for (const filter of [
    Biquad.highpass(rate, 95),
    Biquad.peak(rate, 290, 1.1, 2.5),
    Biquad.peak(rate, 520, 1.3, -2.5),
    Biquad.peak(rate, 1150, 1.2, 2.5),
    Biquad.lowpass(rate, 4800, 0.6),
  ]) filter.process(samples);
  return tape;
}

/** Mechanical timing is never quite exact. */
export const jitter = (rng: Rng, seconds: number) => rng.bipolar() * seconds;
