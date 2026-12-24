import { RATE, type Stereo } from '../../shared/audio/dsp.ts';

/** Instruments made of nothing but arithmetic. Every voice adds one note to a buffer. */

export const TAU = Math.PI * 2;
export const hz = (note: number): number => 440 * 2 ** ((note - 69) / 12);
export const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));

/** Random numbers that are the same on every computer. */
export class Dice {
  private s: number;
  constructor(seed: number) { this.s = (seed * 2654435761) >>> 0 || 1; }
  /** 0 to 1. */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** -1 to 1. */
  both(): number { return this.next() * 2 - 1; }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
}

/** Adds one note: where it begins (samples), its pitch, how long it is held (seconds) and how hard it is played (0 to 1). */
export type Voice = (out: Stereo, at: number, freq: number, seconds: number, vel: number, dice: Dice) => void;

/** State-variable filter with two poles, stable at every setting. */
export class Svf {
  private s1 = 0;
  private s2 = 0;
  private k = 1;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  band = 0;
  high = 0;

  constructor(freq = 1000, q = 0.7) { this.set(freq, q); }

  set(freq: number, q: number): this {
    const g = Math.tan(Math.PI * clamp(freq, 10, RATE * 0.45) / RATE);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
    return this;
  }

  /** Returns the low part. The parts around and above the frequency are in `band` and `high`. */
  low(x: number): number {
    const v3 = x - this.s2;
    const v1 = this.a1 * this.s1 + this.a2 * v3;
    const v2 = this.s2 + this.a2 * this.s1 + this.a3 * v3;
    this.s1 = 2 * v1 - this.s1;
    this.s2 = 2 * v2 - this.s2;
    this.band = v1;
    this.high = x - this.k * v1 - v2;
    return v2;
  }
}

/** Rounds the corner of a jump, so bright waves do not alias. */
const corner = (t: number, dt: number): number => {
  if (t < dt) { const x = t / dt; return x + x - x * x - 1; }
  if (t > 1 - dt) { const x = (t - 1) / dt; return x * x + x + x + 1; }
  return 0;
};

export type Wave = 'saw' | 'square' | 'triangle' | 'sine';

export function wave(kind: Wave, t: number, dt: number, width = 0.5): number {
  if (kind === 'saw') return 2 * t - 1 - corner(t, dt);
  if (kind === 'square') {
    const u = t + 1 - width;
    return (t < width ? 1 : -1) + corner(t, dt) - corner(u >= 1 ? u - 1 : u, dt);
  }
  if (kind === 'triangle') return 4 * Math.abs(t - 0.5) - 1;
  return Math.sin(TAU * t);
}

/** Attack, decay, sustain and release. The release starts when the note is let go. */
class Envelope {
  private level = 0;
  private rise: number;
  private fall: number;
  private end: number;
  private rising = true;
  private sustain: number;

  constructor(a: number, d: number, s: number, r: number, rate = RATE) {
    this.sustain = s;
    this.rise = 1 / Math.max(1, a * rate);
    this.fall = 1 - Math.exp(-1 / (Math.max(0.001, d / 3) * rate));
    this.end = 1 - Math.exp(-1 / (Math.max(0.001, r / 4) * rate));
  }

  next(held: boolean): number {
    if (!held) this.level -= this.level * this.end;
    else if (this.rising) {
      this.level += this.rise;
      if (this.level >= 1) { this.level = 1; this.rising = false; }
    } else this.level += (this.sustain - this.level) * this.fall;
    return this.level;
  }
}

export interface Patch {
  wave: Wave;
  /** Several oscillators, a little out of tune (cents), spread over the room. */
  voices?: number;
  detune?: number;
  spread?: number;
  width?: number;
  sub?: number;
  noise?: number;
  a: number;
  d: number;
  s: number;
  r: number;
  /** Filter: its frequency, resonance and how far (octaves) its own envelope opens it. */
  cut: number;
  res?: number;
  sweep?: number;
  fa?: number;
  fd?: number;
  fs?: number;
  /** How much higher notes are brighter, 0 to 1. */
  track?: number;
  steep?: boolean;
  /** Slow movement of the filter in octaves. */
  drift?: number;
  vibrato?: number;
  rate?: number;
  /** Starts this many semitones away and glides to the note. */
  from?: number;
  glide?: number;
  drive?: number;
}

/** Working memory for one note. Notes are drawn one after the other, so all can share it. */
let scratch = [new Float64Array(0), new Float64Array(0)];
function blank(n: number): Float64Array[] {
  if (scratch[0].length < n) scratch = [new Float64Array(n * 2), new Float64Array(n * 2)];
  scratch[0].fill(0, 0, n);
  scratch[1].fill(0, 0, n);
  return scratch;
}

/** Adds one oscillator to both sides. Its pitch may change every 16 samples. */
function oscillate(kind: Wave, width: number, l: Float64Array, r: Float64Array, n: number, step: number, pitch: Float64Array, start: number, gl: number, gr: number): void {
  let t = start;
  for (let from = 0; from < n; from += 16) {
    const dt = step * pitch[from >> 4];
    const to = Math.min(n, from + 16);
    if (kind === 'saw') {
      const high = 1 - dt;
      for (let i = from; i < to; i++) {
        let s = 2 * t - 1;
        if (t < dt) { const x = t / dt; s -= x + x - x * x - 1; } else if (t > high) { const x = (t - 1) / dt; s -= x * x + x + x + 1; }
        l[i] += s * gl;
        r[i] += s * gr;
        t += dt;
        if (t >= 1) t -= 1;
      }
    } else {
      for (let i = from; i < to; i++) {
        const s = wave(kind, t, dt, width);
        l[i] += s * gl;
        r[i] += s * gr;
        t += dt;
        if (t >= 1) t -= 1;
      }
    }
  }
}

/** The same filter as above for a whole note, with a new frequency every 16 samples. */
function lowpass(x: Float64Array, n: number, freqs: Float64Array, q: number): void {
  const k = 1 / q;
  let s1 = 0;
  let s2 = 0;
  for (let from = 0; from < n; from += 16) {
    const g = Math.tan((Math.PI * clamp(freqs[from >> 4], 10, RATE * 0.45)) / RATE);
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;
    const to = Math.min(n, from + 16);
    for (let i = from; i < to; i++) {
      const v3 = x[i] - s2;
      const v1 = a1 * s1 + a2 * v3;
      const v2 = s2 + a2 * s1 + a3 * v3;
      s1 = 2 * v1 - s1;
      s2 = 2 * v2 - s2;
      x[i] = v2;
    }
  }
}

/** The classic synthesiser: oscillators, a filter, two envelopes. */
export const synth = (p: Patch): Voice => (out, at, freq, seconds, vel, dice) => {
  const count = p.voices ?? 1;
  const detune = p.detune ?? 0;
  const spread = p.spread ?? 0;
  const mono = spread === 0;
  const held = Math.round(seconds * RATE);
  const n = Math.min(out.l.length - at, held + Math.round(p.r * 1.6 * RATE) + 64);
  if (n <= 0) return;
  const [l, r] = blank(n);
  const wobble = dice.next() * TAU;
  const pitch = new Float64Array((n >> 4) + 1);
  for (let k = 0; k < pitch.length; k++) {
    const t = (k * 16) / RATE;
    let cents = p.vibrato ? p.vibrato * Math.min(1, t / 0.5) * Math.sin(wobble + TAU * (p.rate ?? 5.2) * t) : 0;
    if (p.from) cents += p.from * 100 * Math.exp(-t / (p.glide ?? 0.03));
    pitch[k] = 2 ** (cents / 1200);
  }
  for (let v = 0; v < count; v++) {
    const place = count > 1 ? (v / (count - 1)) * 2 - 1 : 0;
    const start = count > 1 ? dice.next() : 0;
    const ratio = 2 ** ((place * detune * 0.5 + (count > 1 ? dice.both() * detune * 0.08 : 0)) / 1200);
    const pan = (v % 2 ? 1 : -1) * Math.abs(place) * spread;
    const gain = Math.SQRT2 / Math.sqrt(count);
    oscillate(p.wave, p.width ?? 0.5, l, r, n, (freq * ratio) / RATE, pitch, start, Math.cos(((pan + 1) * Math.PI) / 4) * gain, Math.sin(((pan + 1) * Math.PI) / 4) * gain);
  }
  if (p.sub) oscillate('sine', 0, l, r, n, (freq * 0.5) / RATE, pitch, 0, p.sub, p.sub);
  if (p.noise) for (let i = 0; i < n; i++) { l[i] += dice.both() * p.noise; if (!mono) r[i] += dice.both() * p.noise; }
  const filter = new Envelope(p.fa ?? 0.001, p.fd ?? 0.3, p.fs ?? 0, p.fd ?? 0.3, RATE / 16);
  const base = p.cut * 2 ** (Math.log2(freq / 261.6) * (p.track ?? 0.5)) * (0.7 + 0.5 * vel);
  const drift = dice.next() * TAU;
  const open = pitch.map((_, k) => base * 2 ** ((p.sweep ?? 0) * filter.next(k * 16 < held) + (p.drift ? p.drift * Math.sin(drift + (TAU * 0.17 * 16 * k) / RATE) : 0)));
  for (const x of mono ? [l] : [l, r]) {
    lowpass(x, n, open, p.res ?? 0.7);
    if (p.steep) lowpass(x, n, open, 0.6);
  }
  const amp = new Envelope(p.a, p.d, p.s, p.r);
  const full = p.drive ? 1 / Math.tanh(p.drive) : 1;
  for (let i = 0; i < n; i++) {
    const g = amp.next(i < held) * vel;
    const x = p.drive ? Math.tanh(l[i] * p.drive) * full : l[i];
    out.l[at + i] += x * g;
    out.r[at + i] += (mono ? x : p.drive ? Math.tanh(r[i] * p.drive) * full : r[i]) * g;
  }
};

/** One mode of something that is struck: its pitch as a multiple of the note, its strength, and the seconds it rings. */
export type Mode = readonly [ratio: number, level: number, ring: number];

/** Adds modes that ring out on their own, like bells, bars and strings do. */
function ring(out: Stereo, at: number, freq: number, seconds: number, modes: readonly Mode[], gain: number, pan: number, release: number, bend = 0): void {
  const held = Math.round(seconds * RATE);
  const most = Math.min(out.l.length - at, held + Math.ceil(release * 1.6 * RATE));
  if (most <= 0) return;
  // Each mode is drawn until nobody can hear it any more.
  const lengths = modes.map(([, level, time]) => (level > 0.0006 ? Math.min(most, Math.ceil((time * RATE * Math.log(level / 0.0006)) / 6.9)) : 0));
  const n = Math.max(0, ...lengths);
  const [sum] = blank(n);
  modes.forEach(([ratio, level, time], m) => {
    const f = freq * ratio * 2 ** (bend / 1200);
    if (f > RATE * 0.42) return;
    const decay = Math.exp(-6.9 / (time * RATE));
    const w = (TAU * f) / RATE;
    const c = 2 * decay * Math.cos(w);
    const d = decay * decay;
    let y1 = (-Math.sin(w) / decay) * level;
    let y2 = (-Math.sin(2 * w) / d) * level;
    const length = lengths[m];
    for (let i = 0; i < length; i++) {
      const y = c * y1 - d * y2;
      y2 = y1;
      y1 = y;
      sum[i] += y;
    }
  });
  const gl = gain * Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
  const gr = gain * Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
  const letGo = Math.exp(-1 / (Math.max(0.002, release / 4) * RATE));
  let g = 1;
  for (let i = 0; i < n; i++) {
    if (i > held) g *= letGo;
    out.l[at + i] += sum[i] * g * gl;
    out.r[at + i] += sum[i] * g * gr;
  }
}

/** A short burst of filtered noise, as from a hammer or a finger. */
function knock(out: Stereo, at: number, freq: number, q: number, time: number, gain: number, dice: Dice): void {
  const f = new Svf(freq, q);
  const n = Math.min(out.l.length - at, Math.round(time * 5 * RATE));
  for (let i = 0; i < n; i++) {
    f.low(dice.both());
    const s = f.band * gain * Math.exp(-i / (time * RATE)) * Math.min(1, i / 24);
    out.l[at + i] += s;
    out.r[at + i] += s;
  }
}

/** A piano. `felt` puts cloth between hammer and string, which makes it soft and close. */
export const piano = (o: { felt?: number; release?: number } = {}): Voice => (out, at, freq, seconds, vel, dice) => {
  const felt = o.felt ?? 0;
  const height = Math.log2(freq / 261.6);
  const stiff = 0.00035 * 2 ** (height * 1.4);
  const bright = 1.05 + felt * 1.1 + (1 - vel) * 0.9 + Math.max(0, height) * 0.25;
  const length = clamp(9 / 2 ** (height * 0.75), 0.8, 16);
  const strings = [-0.55, 0.5];
  const pan = clamp(height * 0.16, -0.4, 0.4);
  strings.forEach((bend, s) => {
    const modes: Mode[] = [];
    for (let k = 1; k <= 22; k++) {
      const strike = Math.abs(Math.sin(Math.PI * k * 0.121));
      const level = (strike * 1.6) / k ** bright;
      if (level < 0.0008) continue;
      const time = length / (1 + 0.32 * (k - 1) + 0.012 * k * k);
      // The first sound dies quickly, a quieter one goes on for long.
      const ratio = k * Math.sqrt(1 + stiff * k * k);
      modes.push([ratio, level * 0.72, time * 0.32]);
      if (k <= 12) modes.push([ratio * 1.0004, level * 0.28, time]);
    }
    ring(out, at, freq, seconds, modes, vel * 0.5, pan + (s ? 0.14 : -0.14), o.release ?? 0.3, bend + dice.both() * 0.15);
  });
  knock(out, at, 190 + 60 * height, 1.1, 0.012 + felt * 0.012, vel * (0.12 + felt * 0.16), dice);
  if (felt < 0.5) knock(out, at, 2600, 0.8, 0.004, vel * vel * 0.12, dice);
};

const struck = (modes: readonly Mode[], o: { click?: number; clickFreq?: number; release?: number; wide?: number } = {}): Voice => (out, at, freq, seconds, vel, dice) => {
  // Short things ring shorter.
  const scale = clamp(2 ** (-Math.log2(freq / 523) * 0.45), 0.35, 2.2);
  const harder = modes.map(([ratio, level, time], i): Mode => [ratio, i === 0 ? level : level * (0.45 + 0.75 * vel), time * scale]);
  ring(out, at, freq, seconds, harder, vel * 0.6, (o.wide ?? 0.25) * clamp(Math.log2(freq / 523), -1, 1) + dice.both() * 0.06, o.release ?? 2.5);
  if (o.click) knock(out, at, o.clickFreq ?? 1800, 0.9, 0.004, vel * o.click, dice);
};

export const glockenspiel = struck([[1, 1, 2.6], [2.756, 0.34, 1.1], [5.404, 0.16, 0.5], [8.933, 0.06, 0.22]], { click: 0.12, clickFreq: 5200 });
export const musicBox = struck([[1, 1, 1.9], [2.01, 0.1, 0.9], [6.27, 0.24, 0.35], [9.4, 0.07, 0.15]], { click: 0.16, clickFreq: 3800 });
export const kalimba = struck([[1, 1, 1.15], [2.0, 0.07, 0.5], [5.42, 0.2, 0.14], [9.1, 0.06, 0.06]], { click: 0.35, clickFreq: 900, release: 1.2 });
export const marimba = struck([[1, 1, 0.75], [3.93, 0.2, 0.16], [9.24, 0.06, 0.06]], { click: 0.3, clickFreq: 700, release: 1.2 });
export const xylophone = struck([[1, 0.9, 0.34], [3, 0.42, 0.16], [6.1, 0.2, 0.07], [10.2, 0.08, 0.04]], { click: 0.3, clickFreq: 2600, release: 0.8 });
export const vibraphone = struck([[1, 1, 3.4], [3.98, 0.16, 0.9], [10.1, 0.05, 0.25]], { click: 0.08, clickFreq: 1500, release: 0.6 });
export const tubularBell = struck([[0.5, 0.35, 5], [1, 0.9, 4.5], [1.19, 0.32, 3.2], [1.5, 0.3, 3], [2, 0.55, 2.6], [2.52, 0.2, 1.8], [2.66, 0.18, 1.6], [3.01, 0.22, 1.4], [4.17, 0.12, 0.8]], { click: 0.1, clickFreq: 3000, release: 4 });
/** Deep and short, with the finger on the string. */
export const uprightBass: Voice = (out, at, freq, seconds, vel, dice) => {
  const time = clamp(2.1 * (55 / freq) ** 0.4, 0.8, 3);
  ring(out, at, freq, Math.max(0.12, seconds), [[1, 1, time], [2, 0.62, time * 0.62], [3, 0.3, time * 0.42], [4, 0.16, time * 0.3], [5, 0.08, time * 0.2], [6.02, 0.04, time * 0.12]], vel * 0.7, 0, 0.12);
  knock(out, at, 420, 0.8, 0.009, vel * 0.3, dice);
  knock(out, at, 1500, 0.7, 0.004, vel * 0.08, dice);
};
export const electricBass: Voice = (out, at, freq, seconds, vel, dice) => {
  const time = clamp(4 * (55 / freq) ** 0.35, 1.2, 5);
  const modes = Array.from({ length: 12 }, (_, i): Mode => {
    const k = i + 1;
    return [k * Math.sqrt(1 + 0.0002 * k * k), (Math.abs(Math.sin(Math.PI * k * 0.21)) * 1.5) / k ** (1.55 - 0.4 * vel), time / (1 + 0.55 * i)];
  });
  ring(out, at, freq, seconds, modes, vel * 0.62, 0, 0.09);
  knock(out, at, 900, 0.7, 0.005, vel * 0.16, dice);
};

export interface StringPatch {
  /** Seconds until an open string in the middle has faded. */
  ring: number;
  /** 0 is dull, 1 is bright. */
  bright: number;
  release?: number;
  /** Where it is plucked, as a part of its length. */
  pick?: number;
  pan?: number;
}

/** A plucked string: noise runs around in a loop and loses its high notes. */
export const string = (p: StringPatch): Voice => (out, at, freq, seconds, vel, dice) => {
  const damp = clamp(0.62 - 0.55 * p.bright - 0.1 * vel, 0.02, 0.7);
  const w = (TAU * freq) / RATE;
  // The filter in the loop delays the sound a little, which would make the note too low.
  const late = Math.atan2(damp * Math.sin(w), 1 - damp * Math.cos(w)) / w;
  const length = RATE / freq - late;
  const size = Math.ceil(length) + 2;
  const loop = new Float32Array(size);
  const time = p.ring * clamp((196 / freq) ** 0.45, 0.35, 2);
  const keep = 10 ** (-3 / (freq * time)) / Math.sqrt(1);
  const soft = new Svf(clamp(700 + 6500 * p.bright * (0.35 + 0.65 * vel) + freq, 500, 15000), 0.6);
  const burst = Array.from({ length: Math.ceil(length) }, () => soft.low(dice.both()));
  const pick = Math.max(1, Math.round(length * (p.pick ?? 0.14)));
  const mean = burst.reduce((a, b) => a + b, 0) / burst.length;
  let write = 0;
  let last = 0;
  const held = Math.round(seconds * RATE);
  const n = Math.min(out.l.length - at, Math.ceil(time * RATE * 1.1), held + Math.round((p.release ?? 0.12) * 1.6 * RATE));
  const letGo = Math.exp(-1 / (((p.release ?? 0.12) / 4) * RATE));
  const pan = p.pan ?? 0;
  const gl = vel * 0.9 * Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
  const gr = vel * 0.9 * Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
  let g = 1;
  for (let i = 0; i < n; i++) {
    let x = i < burst.length ? burst[i] - mean : 0;
    if (i >= pick && i - pick < burst.length) x -= (burst[i - pick] - mean) * 0.85;
    let read = write - length;
    if (read < 0) read += size;
    const a = Math.floor(read);
    const part = read - a;
    const delayed = loop[a] * (1 - part) + loop[a + 1 >= size ? 0 : a + 1] * part;
    last = delayed * (1 - damp) + last * damp;
    const y = x + last * keep;
    loop[write] = y;
    if (++write === size) write = 0;
    if (i > held) g *= letGo;
    out.l[at + i] += y * g * gl;
    out.r[at + i] += y * g * gr;
  }
};

/** An electric piano with little metal bars. */
export const electricPiano = (o: { bark?: number; release?: number } = {}): Voice => (out, at, freq, seconds, vel, dice) => {
  const height = Math.log2(freq / 261.6);
  const time = clamp(3.6 / 2 ** (height * 0.55), 0.9, 7);
  const release = o.release ?? 0.22;
  const held = Math.round(seconds * RATE);
  const n = Math.min(out.l.length - at, held + Math.round(release * 1.6 * RATE), Math.round(time * 1.5 * RATE));
  const letGo = Math.exp(-1 / ((release / 4) * RATE));
  const bark = (o.bark ?? 1) * (0.25 + 1.5 * vel * vel) * clamp(1 - height * 0.18, 0.4, 1.4);
  const bell = 0.16 * (0.3 + vel) * clamp(1 - height * 0.25, 0.1, 1.2);
  const w = (TAU * freq) / RATE;
  const off = dice.both() * 0.0006;
  const bar = Math.min(14, Math.floor((RATE * 0.35) / freq));
  const pan = clamp(height * 0.14, -0.35, 0.35);
  const gl = 0.5 * vel * Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
  const gr = 0.5 * vel * Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
  let g = 1;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const p = w * i;
    const body = Math.exp(-t * (3 / time));
    const m = Math.sin(p * (1 + off)) * bark * (0.35 + 0.65 * Math.exp(-t / 0.35)) * body;
    const y = Math.sin(p + m) * body + Math.sin(p * bar) * bell * Math.exp(-t / 0.09) + Math.sin(p * 2 + m * 0.5) * 0.12 * body;
    if (i > held) g *= letGo;
    const s = y * g * Math.min(1, i / 40);
    out.l[at + i] += s * gl;
    out.r[at + i] += s * gr;
  }
};

/** Two sine waves, one bending the other: glassy bells, soft basses and more. */
export const fm = (o: { ratio: number; index: number; fall: number; ring: number; a?: number; s?: number; r?: number; wide?: number }): Voice => (out, at, freq, seconds, vel, dice) => {
  const env = new Envelope(o.a ?? 0.002, o.ring, o.s ?? 0, o.r ?? 0.3);
  const held = Math.round(seconds * RATE);
  const n = Math.min(out.l.length - at, held + Math.round((o.r ?? 0.3) * 1.6 * RATE));
  const w = (TAU * freq) / RATE;
  const off = 1 + (o.wide ?? 0.002);
  const start = dice.next() * TAU;
  for (let i = 0; i < n; i++) {
    const index = o.index * (0.4 + 0.8 * vel) * Math.exp(-i / (o.fall * RATE));
    const e = env.next(i < held) * vel * 0.6;
    out.l[at + i] += Math.sin(w * i + index * Math.sin(w * o.ratio * i)) * e;
    out.r[at + i] += Math.sin(w * off * i + index * Math.sin(w * o.ratio * i + start)) * e;
  }
};

/** Somebody blows: a flute, or a whistle when there is hardly any air. */
export const flute = (o: { air?: number; vibrato?: number; overtone?: number; a?: number } = {}): Voice => (out, at, freq, seconds, vel, dice) => {
  const env = new Envelope(o.a ?? 0.06, 0.3, 0.85, 0.18);
  const held = Math.round(seconds * RATE);
  const n = Math.min(out.l.length - at, held + Math.round(0.3 * RATE));
  const breath = new Svf(freq * 1.01, 6);
  const hiss = new Svf(freq * 2.6, 1);
  let phase = 0;
  const wobble = dice.next() * TAU;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const e = env.next(i < held);
    const swing = Math.sin(wobble + TAU * 5.1 * t) * clamp((t - 0.18) / 0.4, 0, 1);
    phase += (freq * 2 ** (((o.vibrato ?? 18) * swing - 45 * Math.exp(-t / 0.03)) / 1200)) / RATE;
    if (phase >= 1) phase -= 1;
    const noise = dice.both();
    breath.low(noise);
    hiss.low(noise);
    const tone = Math.sin(TAU * phase) + (o.overtone ?? 0.22) * vel * Math.sin(2 * TAU * phase) + (o.overtone ?? 0.22) * 0.35 * vel * Math.sin(3 * TAU * phase);
    const s = (tone * (1 + 0.1 * swing) + (breath.band * 0.5 + hiss.band * 0.25) * (o.air ?? 0.5) * (0.6 + Math.exp(-t / 0.05))) * e * vel * 0.55;
    out.l[at + i] += s;
    out.r[at + i] += s;
  }
};

/** A deep tone that drops from above, the bass of trap. */
export const bass808 = (o: { ring?: number; drive?: number } = {}): Voice => (out, at, freq, seconds, vel) => {
  const time = o.ring ?? 1.3;
  const drive = o.drive ?? 2.2;
  const held = Math.round(seconds * RATE);
  const n = Math.min(out.l.length - at, held + Math.round(0.08 * RATE));
  let phase = 0;
  let g = 1;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    phase += (freq * (1 + 3.2 * Math.exp(-t / 0.014) + 0.5 * Math.exp(-t / 0.05))) / RATE;
    if (i > held) g *= 0.9988;
    const s = Math.tanh(Math.sin(TAU * phase) * drive * Math.exp(-t / time)) * g * vel * 0.8 * Math.min(1, i / 30);
    out.l[at + i] += s;
    out.r[at + i] += s;
  }
};
