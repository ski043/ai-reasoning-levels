// The voice of a very large cat.
import { clamp, curve, SweepFilter, type Mode, type Rng } from "../dsp";
import { finish, Tape } from "../tape";

interface Formant {
  frequency: (t: number) => number;
  bandwidth: number;
  gain: (t: number) => number;
}

interface Voice {
  seconds: number;
  pitch: (t: number) => number;
  loudness: (t: number) => number;
  /** Depth of the rolled "rr", 0..1. */
  trill: (t: number) => number;
  trillRate: number;
  breath: (t: number) => number;
  formants: readonly Formant[];
}

/** Sings one utterance: a pulse from the vocal folds, shaped by the resonances of throat and mouth. */
function sing(tape: Tape, from: number, voice: Voice) {
  const { samples, rate, rng } = tape;
  const filters = voice.formants.map(() => new SweepFilter(rate));
  const start = Math.round(from * rate);
  const length = Math.min(samples.length - start, Math.round(voice.seconds * rate));
  let phase = 0;
  let cycle = 1; // each opening of the vocal folds is slightly different in strength
  let drift = 0;
  let trillPhase = 0;
  let previousFlow = 0;
  let radiated = 0;
  const gains = voice.formants.map(() => 0);

  for (let i = 0; i < length; i++) {
    const t = i / rate;
    const roll = 0.5 - 0.5 * Math.cos(2 * Math.PI * trillPhase);
    const flap = 1 - voice.trill(t) * roll ** 1.5; // the tongue closes the mouth for a moment
    if (i % 16 === 0) {
      drift += (rng.bipolar() * 0.012 - drift) * 0.02;
      for (const [k, formant] of voice.formants.entries()) {
        const f = formant.frequency(t) * (k === 0 ? 0.72 + 0.28 * flap : 1);
        filters[k].tune(f, f / formant.bandwidth);
        gains[k] = formant.gain(t);
      }
    }
    trillPhase += voice.trillRate / rate;
    phase += (voice.pitch(t) * (1 + drift) * (0.965 + 0.035 * flap)) / rate;
    if (phase >= 1) {
      phase -= 1;
      cycle = 1 + 0.07 * rng.bipolar();
    }
    // Rosenberg glottal pulse: opens slowly, closes fast, stays shut for the rest of the cycle.
    const flow = phase < 0.42 ? 0.5 - 0.5 * Math.cos((Math.PI * phase) / 0.42) : phase < 0.6 ? Math.cos((Math.PI * (phase - 0.42)) / 0.36) : 0;
    const edge = (flow * cycle - previousFlow) * (rate / 9000);
    previousFlow = flow * cycle;
    const air = rng.bipolar() * voice.breath(t) * (0.25 + 0.75 * flow);
    const source = edge + air;
    let mouth = 0;
    for (let k = 0; k < filters.length; k++) {
      filters[k].tick(source);
      mouth += filters[k].band * gains[k] * (k % 2 ? -1 : 1);
    }
    radiated += (mouth - radiated) * 0.55;
    samples[start + i] += radiated * voice.loudness(t) * flap;
  }
}

/**
 * "Mrrrp?" The friendly trill a cat makes when it greets somebody, slowed down to the size of a mountain:
 * a closed-mouth hum with a rolled r that opens, slides up into a question and shuts again.
 */
export function meow(rate: number, rng: Rng) {
  const tape = new Tape(rate, 2.5, rng);
  const k = rng.range(0.97, 1.05);
  const open = curve([[0, 0], [0.42, 0.06], [0.72, 0.75], [0.92, 1], [1.08, 0.55], [1.2, 0]]);
  sing(tape, 0.03, {
    seconds: 1.45,
    pitch: curve([[0, 148 * k], [0.12, 172 * k], [0.45, 176 * k], [0.68, 214 * k], [0.92, 318 * k], [1.08, 368 * k], [1.2, 352 * k]]),
    loudness: curve([[0, 0], [0.07, 0.8], [0.4, 0.95], [0.78, 1], [0.96, 0.8], [1.1, 0.45], [1.19, 0.06], [1.3, 0]]),
    trill: curve([[0, 0.25], [0.08, 0.8], [0.48, 0.78], [0.68, 0.25], [0.8, 0]]),
    trillRate: 15.5,
    breath: curve([[0, 0.05], [0.5, 0.035], [0.95, 0.05], [1.12, 0.2], [1.25, 0.12], [1.42, 0]]),
    formants: [
      { frequency: (t) => 270 + 520 * open(t), bandwidth: 95, gain: () => 1 },
      { frequency: (t) => 980 + 980 * open(t), bandwidth: 150, gain: (t) => 0.24 + 0.85 * open(t) },
      { frequency: (t) => 2350 + 650 * open(t), bandwidth: 240, gain: (t) => 0.12 + 0.72 * open(t) },
      { frequency: (t) => 3650 + 500 * open(t), bandwidth: 380, gain: (t) => 0.05 + 0.4 * open(t) },
      { frequency: () => 5200, bandwidth: 600, gain: (t) => 0.16 * open(t) },
    ],
  });
  // The chest of an animal that size hums along an octave below.
  const chest = curve([[0, 0], [0.1, 0.012], [0.5, 0.014], [0.9, 0.007], [1.2, 0]]);
  const pitch = curve([[0, 74 * k], [0.12, 86 * k], [0.45, 88 * k], [0.68, 107 * k], [0.92, 159 * k], [1.2, 176 * k]]);
  tape.tone(0.03, 1.3, pitch, (t) => chest(t) * (1 - 0.7 * (0.5 - 0.5 * Math.cos(2 * Math.PI * 15.5 * t)) * clamp(1.6 - 2.2 * t)), 0.8);
  // The lips meet, and it breathes out through a nose as big as a car.
  tape.burst(1.21, { band: [90, 700], decay: 0.05, gain: 0.05, attack: 0.004 });
  tape.noise(1.28, 2.4, { center: curve([[0, 700], [0.4, 520], [1, 380]]), q: 0.8, gain: curve([[0, 0], [0.18, 0.05], [0.5, 0.028], [1.05, 0]]) });
  return finish(tape, 0.2);
}

const PURR_BODY: readonly Mode[] = [
  [62, 0.42, 0.08],
  [104, 0.75, 0.066],
  [171, 1, 0.052],
  [268, 0.95, 0.04],
  [395, 0.8, 0.03],
  [610, 0.5, 0.02],
  [980, 0.26, 0.012],
  [1540, 0.1, 0.008],
];

/** One breath in and out. The throat muscles open and close the airway some twenty times a second. */
function purrBreath(tape: Tape, from: number, out: number, breathIn: number, level: number) {
  const phases = [
    { start: from, length: out, rate: 20.5, gain: level },
    { start: from + out + 0.09, length: breathIn, rate: 23.5, gain: level * 0.62 },
  ];
  for (const { start, length, rate, gain } of phases) {
    const swell = curve([[0, 0], [0.22, 0.85], [length * 0.55, 1], [length - 0.16, 0.7], [length, 0]]);
    let t = 0;
    while (t < length) {
      const loudness = gain * swell(t) * tape.rng.range(0.78, 1);
      tape.strike(start + t, PURR_BODY, { gain: loudness, contact: 0.0018, spread: 0.035 });
      tape.burst(start + t, { band: [110, 900], decay: 0.034, gain: 0.55 * loudness, attack: 0.003 });
      // The airway snaps open a moment after it closed: this double pulse makes the purr rattle.
      tape.strike(start + t + 0.35 / rate, PURR_BODY, { gain: 0.34 * loudness, contact: 0.0026, spread: 0.05 });
      t += (1 + 0.035 * tape.rng.bipolar()) / rate;
    }
    tape.noise(start, start + length, { center: rate > 22 ? 760 : 540, q: 0.8, gain: (s) => 0.035 * gain * swell(s) });
  }
}

export function purr(rate: number, rng: Rng) {
  const tape = new Tape(rate, 3.9, rng);
  purrBreath(tape, 0.02, 1.95, 1.6, 1);
  return finish(tape, 0.2);
}

/** Three breaths that repeat without a seam (each breath starts and ends in silence). */
export function purrLoop(rate: number, rng: Rng) {
  const tape = new Tape(rate, 11.7, rng);
  purrBreath(tape, 0.05, 2.05, 1.62, 0.95);
  purrBreath(tape, 3.97, 2.18, 1.5, 1);
  purrBreath(tape, 7.86, 1.98, 1.58, 0.9);
  return finish(tape);
}
