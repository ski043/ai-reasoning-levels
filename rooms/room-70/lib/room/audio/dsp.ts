// Small signal-processing toolbox. Everything here is plain arithmetic on arrays, so it runs
// the same in a worker, on the main thread and in tests.

export type Samples = Float32Array<ArrayBuffer>;
/** One array for mono, two for stereo. */
export type Channels = Samples[];

/** A value that changes over time: a constant or a function of seconds. */
export type Automation = number | ((seconds: number) => number);

export const db = (decibels: number) => 10 ** (decibels / 20);
export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const at = (value: Automation, seconds: number) => (typeof value === "number" ? value : value(seconds));

/** Repeatable random numbers (mulberry32): the same seed always gives the same sound. */
export class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next() {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(lo: number, hi: number) {
    return lo + (hi - lo) * this.next();
  }

  /** Random on a logarithmic scale, which is how frequencies and durations should be drawn. */
  logRange(lo: number, hi: number) {
    return lo * (hi / lo) ** this.next();
  }

  bipolar() {
    return this.next() * 2 - 1;
  }

  /** Waiting time until the next event of a Poisson process. */
  wait(eventsPerSecond: number) {
    return -Math.log(1 - this.next()) / eventsPerSecond;
  }
}

/** Smooth curve through [seconds, value] points; constant before the first and after the last. */
export function curve(points: readonly (readonly [number, number])[]) {
  let i = 0;
  return (t: number) => {
    if (t <= points[0][0]) return points[0][1];
    const last = points[points.length - 1];
    if (t >= last[0]) return last[1];
    if (t < points[i][0]) i = 0;
    while (t >= points[i + 1][0]) i++;
    const [t0, v0] = points[i];
    const [t1, v1] = points[i + 1];
    const x = (t - t0) / (t1 - t0);
    return lerp(v0, v1, x * x * (3 - 2 * x));
  };
}

/** Second-order filter with fixed settings (the well-known "audio EQ cookbook" formulas). */
export class Biquad {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  private constructor(
    private readonly b0: number,
    private readonly b1: number,
    private readonly b2: number,
    private readonly a1: number,
    private readonly a2: number,
  ) {}

  private static normalised(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number) {
    return new Biquad(b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0);
  }

  private static angle(rate: number, frequency: number) {
    return (2 * Math.PI * Math.min(frequency, rate * 0.49)) / rate;
  }

  static lowpass(rate: number, frequency: number, q = Math.SQRT1_2) {
    const w = Biquad.angle(rate, frequency);
    const c = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    return Biquad.normalised((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + alpha, -2 * c, 1 - alpha);
  }

  static highpass(rate: number, frequency: number, q = Math.SQRT1_2) {
    const w = Biquad.angle(rate, frequency);
    const c = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    return Biquad.normalised((1 + c) / 2, -1 - c, (1 + c) / 2, 1 + alpha, -2 * c, 1 - alpha);
  }

  static peak(rate: number, frequency: number, q: number, gainDb: number) {
    const w = Biquad.angle(rate, frequency);
    const a = 10 ** (gainDb / 40);
    const c = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    return Biquad.normalised(1 + alpha * a, -2 * c, 1 - alpha * a, 1 + alpha / a, -2 * c, 1 - alpha / a);
  }

  tick(x: number) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }

  process(samples: Samples) {
    for (let i = 0; i < samples.length; i++) samples[i] = this.tick(samples[i]);
    return samples;
  }
}

/** State-variable filter that may be retuned while it runs without clicks. */
export class SweepFilter {
  low = 0;
  /** Band-pass output with unity gain at the centre. */
  band = 0;
  private s1 = 0;
  private s2 = 0;
  private k = 1;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;

  constructor(private readonly rate: number) {}

  tune(frequency: number, q: number) {
    const g = Math.tan((Math.PI * clamp(frequency, 10, this.rate * 0.45)) / this.rate);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }

  tick(x: number) {
    const v3 = x - this.s2;
    const v1 = this.a1 * this.s1 + this.a2 * v3;
    const v2 = this.s2 + this.a2 * this.s1 + this.a3 * v3;
    this.s1 = 2 * v1 - this.s1;
    this.s2 = 2 * v2 - this.s2;
    this.low = v2;
    this.band = v1 * this.k;
  }
}

/** One vibration of a struck body: frequency in Hz, relative loudness, seconds until it is 60 dB quieter. */
export type Mode = readonly [frequency: number, amplitude: number, decay: number];

/** Filters noise with a high-pass and a low-pass. */
export function bandNoise(rate: number, length: number, rng: Rng, [low, high]: readonly [number, number]): Samples {
  const out = new Float32Array(length);
  const highpass = Biquad.highpass(rate, low);
  const lowpass = Biquad.lowpass(rate, high);
  for (let i = 0; i < length; i++) out[i] = lowpass.tick(highpass.tick(rng.bipolar()));
  return out;
}

export function peakOf(channels: Channels) {
  let peak = 0;
  for (const samples of channels) for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  return peak;
}

/** Scales all channels together so that the loudest sample reaches `peak`. */
export function normalise(channels: Channels, peak = 0.9): Channels {
  const scale = peak / (peakOf(channels) || 1);
  for (const samples of channels) for (let i = 0; i < samples.length; i++) samples[i] *= scale;
  return channels;
}

/**
 * Makes a sound loop without a seam: the last `overlap` seconds are cross-faded into the start
 * (equal power, because the two ends are unrelated noise) and cut off.
 */
export function seamless(samples: Samples, rate: number, overlap: number): Samples {
  const fade = Math.round(overlap * rate);
  const length = samples.length - fade;
  const out = samples.slice(0, length);
  for (let i = 0; i < fade; i++) {
    const angle = ((i + 0.5) / fade) * (Math.PI / 2);
    out[i] = samples[i] * Math.sin(angle) + samples[length + i] * Math.cos(angle);
  }
  return out;
}
