import { at, bandNoise, Biquad, normalise, seamless, SweepFilter, type Automation, type Channels, type Mode, type Rng, type Samples } from "./dsp";

const CONTROL_STEP = 32; // samples between two updates of a changing filter or volume
const SILENCE_DB = 90; // a decaying sound is cut when it is this much quieter than its start

interface StrikeOptions {
  gain?: number;
  /** How long hammer and object touch, in seconds. Longer = softer, because fast vibrations are not excited. */
  contact?: number;
  /** Random mistuning of every mode, as a fraction. */
  spread?: number;
}

interface BurstOptions {
  band: readonly [low: number, high: number];
  /** Seconds until 60 dB quieter. */
  decay: number;
  gain?: number;
  attack?: number;
}

interface NoiseOptions {
  center: Automation;
  /** Resonance of the band-pass; below 1 is wide. */
  q?: Automation;
  gain: Automation;
  /** Use the low-pass output instead, for rumble. */
  low?: boolean;
}

interface GrainOptions {
  /** Average number of grains per second. */
  rate: Automation;
  band: readonly [low: number, high: number];
  decay: readonly [shortest: number, longest: number];
  gain?: Automation;
  /** 1 = all grains equally loud; higher = many quiet ones and a few loud ones. */
  contrast?: number;
}

interface CreakOptions {
  /** Slips per second. */
  rate: Automation;
  modes: readonly Mode[];
  gain: Automation;
  /** Irregularity of the slips, 0..1. */
  jitter?: number;
}

/**
 * A mono recording that sounds are painted onto. Every method adds to what is already there,
 * so a sound is written as a list of physical events: a strike here, a scrape there.
 */
export class Tape {
  readonly samples: Samples;

  constructor(
    readonly rate: number,
    readonly seconds: number,
    readonly rng: Rng,
  ) {
    this.samples = new Float32Array(Math.ceil(seconds * rate));
  }

  /** A body is hit and rings in its natural modes. */
  strike(when: number, modes: readonly Mode[], { gain = 1, contact = 0.0004, spread = 0 }: StrikeOptions = {}) {
    const { samples, rate, rng } = this;
    const start = Math.round(when * rate);
    const push = Math.max(1, Math.round(contact * rate));
    // The force during contact is half a sine wave with a total of 1.
    const force = Array.from({ length: push }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / push));
    const total = force.reduce((a, b) => a + b, 0);

    for (const [frequency, amplitude, decay] of modes) {
      const f = frequency * (1 + spread * rng.bipolar());
      if (f >= rate * 0.48) continue;
      const w = (2 * Math.PI * f) / rate;
      const r = 10 ** (-3 / (decay * rate));
      const c1 = 2 * r * Math.cos(w);
      const c2 = r * r;
      const drive = (gain * amplitude * Math.sin(w)) / total;
      const end = Math.min(samples.length, start + push + Math.ceil((decay * rate * SILENCE_DB) / 60));
      let y1 = 0;
      let y2 = 0;
      for (let i = start, k = 0; i < end; i++, k++) {
        const y = (k < push ? force[k] * drive : 0) + c1 * y1 - c2 * y2;
        y2 = y1;
        y1 = y;
        if (i >= 0) samples[i] += y;
      }
    }
    return this;
  }

  /** A short puff of filtered noise: slaps, clicks, air. */
  burst(when: number, { band, decay, gain = 1, attack = 0.0005 }: BurstOptions) {
    const { samples, rate, rng } = this;
    const start = Math.round(when * rate);
    const length = Math.min(samples.length - start, Math.ceil((attack + (decay * SILENCE_DB) / 60) * rate));
    if (length <= 0) return this;
    const puff = bandNoise(rate, length, rng, band);
    const rise = Math.max(1, attack * rate);
    const fall = 10 ** (-3 / (decay * rate));
    let level = gain;
    for (let i = 0; i < length; i++) {
      const soft = i < rise ? 0.5 - 0.5 * Math.cos((Math.PI * i) / rise) : 1;
      samples[start + i] += puff[i] * level * soft;
      level *= fall;
    }
    return this;
  }

  /**
   * The pressure wave of an explosion: air is pushed, then pulled, and it is over ("N-wave").
   * The longer it lasts, the bigger the explosion.
   */
  shock(when: number, duration: number, gain: number) {
    const { samples, rate } = this;
    const start = Math.round(when * rate);
    const length = Math.max(4, Math.round(duration * rate));
    const edge = 0.12;
    for (let i = 0; i < length && start + i < samples.length; i++) {
      const x = i / length;
      const corner = Math.min(1, x / edge, (1 - x) / edge);
      samples[start + i] += gain * (1 - 2 * x) * corner * corner * (3 - 2 * corner);
    }
    return this;
  }

  /** A stretch of noise whose colour and volume may change while it lasts. */
  noise(from: number, to: number, { center, q = 0.7, gain, low = false }: NoiseOptions) {
    const { samples, rate, rng } = this;
    const filter = new SweepFilter(rate);
    const start = Math.round(from * rate);
    const end = Math.min(samples.length, Math.round(to * rate));
    let level = at(gain, 0);
    for (let i = start; i < end; i += CONTROL_STEP) {
      const t = (i - start) / rate;
      filter.tune(at(center, t), at(q, t));
      const step = (at(gain, t + CONTROL_STEP / rate) - level) / CONTROL_STEP;
      for (let j = i; j < Math.min(end, i + CONTROL_STEP); j++) {
        filter.tick(rng.bipolar());
        samples[j] += (low ? filter.low : filter.band) * level;
        level += step;
      }
    }
    return this;
  }

  /** Many tiny random clicks, each with its own pitch: crackle, crunch, fizz, glitter. */
  grains(from: number, to: number, { rate: density, band, decay, gain = 1, contrast = 2 }: GrainOptions) {
    const { rng } = this;
    let t = from + rng.wait(Math.max(0.5, at(density, 0)));
    while (t < to) {
      const mode: Mode = [rng.logRange(...band), 1, rng.logRange(...decay)];
      const loudness = rng.next() ** contrast * at(gain, t - from) * (rng.next() < 0.5 ? -1 : 1);
      if (Math.abs(loudness) > 1e-4) this.strike(t, [mode], { gain: loudness, contact: 0.00008 });
      t += rng.wait(Math.max(0.5, at(density, t - from)));
    }
    return this;
  }

  /** Stick and slip: wood or metal that catches and lets go many times a second. */
  creak(from: number, to: number, { rate: slips, modes, gain, jitter = 0.12 }: CreakOptions) {
    const { rng } = this;
    let t = from;
    while (t < to) {
      const loudness = at(gain, t - from) * rng.range(0.55, 1);
      if (loudness > 1e-4) this.strike(t, modes, { gain: loudness, contact: 0.0004, spread: 0.01 });
      t += (1 + jitter * rng.bipolar()) / at(slips, t - from);
    }
    return this;
  }

  /** A sine whose pitch and volume may glide. `shape` bends it towards a richer wave. */
  tone(from: number, to: number, pitch: Automation, gain: Automation, shape = 0) {
    const { samples, rate } = this;
    const start = Math.round(from * rate);
    const end = Math.min(samples.length, Math.round(to * rate));
    let phase = 0;
    let level = at(gain, 0);
    let step = (2 * Math.PI * at(pitch, 0)) / rate;
    for (let i = start; i < end; i += CONTROL_STEP) {
      const next = (i - start + CONTROL_STEP) / rate;
      const louder = (at(gain, next) - level) / CONTROL_STEP;
      const higher = ((2 * Math.PI * at(pitch, next)) / rate - step) / CONTROL_STEP;
      for (let j = i; j < Math.min(end, i + CONTROL_STEP); j++) {
        phase += step;
        const s = Math.sin(phase);
        samples[j] += level * (s + shape * s * s * s);
        level += louder;
        step += higher;
      }
    }
    return this;
  }

  /** Filters everything recorded so far. */
  lowpass(frequency: number, q?: number) {
    Biquad.lowpass(this.rate, frequency, q).process(this.samples);
    return this;
  }

  highpass(frequency: number, q?: number) {
    Biquad.highpass(this.rate, frequency, q).process(this.samples);
    return this;
  }

  peak(frequency: number, q: number, gainDb: number) {
    Biquad.peak(this.rate, frequency, q, gainDb).process(this.samples);
    return this;
  }

  /** Warm overload: squeezes peaks and adds a few overtones. */
  saturate(drive: number) {
    const { samples } = this;
    for (let i = 0; i < samples.length; i++) samples[i] = Math.tanh(samples[i] * drive) / drive;
    return this;
  }

  /** Copies another recording onto this one. */
  mix(other: Samples, when = 0, gain = 1) {
    const { samples, rate } = this;
    const start = Math.round(when * rate);
    const end = Math.min(samples.length, start + other.length);
    for (let i = Math.max(0, start); i < end; i++) samples[i] += other[i - start] * gain;
    return this;
  }
}

/** Removes DC, fades the very ends so that nothing clicks, and brings the sound to full level. */
export function finish(tapes: Tape | readonly Tape[], fadeOut = 0.03): Channels {
  const list = Array.isArray(tapes) ? (tapes as readonly Tape[]) : [tapes as Tape];
  for (const { samples, rate } of list) {
    Biquad.highpass(rate, 18).process(samples);
    const fadeIn = Math.round(0.0008 * rate);
    for (let i = 0; i < fadeIn; i++) samples[i] *= i / fadeIn;
    const fade = Math.min(samples.length, Math.round(fadeOut * rate));
    for (let i = 0; i < fade; i++) samples[samples.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
  }
  return normalise(list.map((tape) => tape.samples));
}

/** Like `finish`, for sounds that repeat: the last `overlap` seconds are blended into the start. */
export function finishLoop(tapes: Tape | readonly Tape[], overlap: number): Channels {
  const { rate } = Array.isArray(tapes) ? (tapes as readonly Tape[])[0] : (tapes as Tape);
  return finish(tapes, 0).map((samples) => seamless(samples, rate, overlap));
}
