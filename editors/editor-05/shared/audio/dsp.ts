/** Small building blocks for sound. All state lives in the objects, blocks may have any size. */

export const RATE = 48000;

export interface Stereo {
  l: Float32Array;
  r: Float32Array;
}

export const stereo = (frames: number): Stereo => ({ l: new Float32Array(frames), r: new Float32Array(frames) });

export const dbToGain = (db: number): number => 10 ** (db / 20);
export const gainToDb = (gain: number): number => (gain > 1e-6 ? 20 * Math.log10(gain) : -120);

/** Second-order filter after the well-known cookbook formulas. */
export class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private z = new Float64Array(4);

  constructor(kind: 'lowpass' | 'highpass' | 'bandpass' | 'lowshelf' | 'highshelf' | 'peak', freq: number, q = 0.7071, gainDb = 0) {
    const w = (2 * Math.PI * Math.min(freq, RATE * 0.49)) / RATE;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const A = 10 ** (gainDb / 40);
    let b0: number; let b1: number; let b2: number; let a0: number; let a1: number; let a2: number;
    if (kind === 'lowpass') [b0, b1, b2, a0, a1, a2] = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, -2 * cos, 1 - alpha];
    else if (kind === 'highpass') [b0, b1, b2, a0, a1, a2] = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha];
    else if (kind === 'bandpass') [b0, b1, b2, a0, a1, a2] = [alpha, 0, -alpha, 1 + alpha, -2 * cos, 1 - alpha];
    else if (kind === 'peak') [b0, b1, b2, a0, a1, a2] = [1 + alpha * A, -2 * cos, 1 - alpha * A, 1 + alpha / A, -2 * cos, 1 - alpha / A];
    else {
      const s = 2 * Math.sqrt(A) * alpha;
      const up = kind === 'lowshelf' ? 1 : -1;
      b0 = A * (A + 1 - up * (A - 1) * cos + s);
      b1 = up * 2 * A * (A - 1 - up * (A + 1) * cos);
      b2 = A * (A + 1 - up * (A - 1) * cos - s);
      a0 = A + 1 + up * (A - 1) * cos + s;
      a1 = -up * 2 * (A - 1 + up * (A + 1) * cos);
      a2 = A + 1 + up * (A - 1) * cos - s;
    }
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
  }

  process(buffer: Stereo, n: number): void {
    const { b0, b1, b2, a1, a2, z } = this;
    for (let c = 0; c < 2; c++) {
      const x = c ? buffer.r : buffer.l;
      let z1 = z[c * 2];
      let z2 = z[c * 2 + 1];
      for (let i = 0; i < n; i++) {
        const s = x[i];
        const y = b0 * s + z1;
        z1 = b1 * s - a1 * y + z2;
        z2 = b2 * s - a2 * y;
        x[i] = y;
      }
      z[c * 2] = Math.abs(z1) < 1e-20 ? 0 : z1;
      z[c * 2 + 1] = Math.abs(z2) < 1e-20 ? 0 : z2;
    }
  }
}

/** Evens out speech: quiet parts come up, peaks are held back. */
export class Leveler {
  private env = 0;
  private gain = 1;
  private high = new Biquad('highpass', 75, 0.7);
  private presence = new Biquad('peak', 3200, 0.8, 2.5);
  private attack = 1 - Math.exp(-1 / (RATE * 0.004));
  private release = 1 - Math.exp(-1 / (RATE * 0.16));
  private smooth = 1 - Math.exp(-1 / (RATE * 0.012));

  process(b: Stereo, n: number): void {
    this.high.process(b, n);
    this.presence.process(b, n);
    let { env, gain } = this;
    for (let i = 0; i < n; i++) {
      const peak = Math.max(Math.abs(b.l[i]), Math.abs(b.r[i]));
      env += (peak - env) * (peak > env ? this.attack : this.release);
      const db = gainToDb(env);
      // Gate below -52 dB, 3.2 : 1 above -26 dB, steady make-up in between.
      let change = 7;
      if (db > -26) change -= (db + 26) * 0.69;
      else if (db < -52) change -= Math.min(16, (-52 - db) * 1.4);
      gain += (dbToGain(change) - gain) * this.smooth;
      b.l[i] *= gain;
      b.r[i] *= gain;
    }
    this.env = env;
    this.gain = gain;
  }
}

class DelayLine {
  readonly data: Float32Array;
  at = 0;
  constructor(length: number) {
    this.data = new Float32Array(Math.max(1, Math.round(length)));
  }
}

/** Compact reverb: eight damped combs and four all-passes per side. */
class Reverb {
  private combs: DelayLine[][] = [];
  private filters: Float64Array[] = [];
  private passes: DelayLine[][] = [];
  private feedback: number;
  private damp: number;

  constructor(size: number, damp: number) {
    this.feedback = 0.7 + size * 0.27;
    this.damp = damp;
    const k = RATE / 44100;
    for (const spread of [0, 23]) {
      this.combs.push([1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map((d) => new DelayLine((d + spread) * k)));
      this.filters.push(new Float64Array(8));
      this.passes.push([556, 441, 341, 225].map((d) => new DelayLine((d + spread) * k)));
    }
  }

  process(b: Stereo, n: number, wet: number, dry: number): void {
    for (let i = 0; i < n; i++) {
      const input = (b.l[i] + b.r[i]) * 0.015;
      for (let c = 0; c < 2; c++) {
        let sum = 0;
        const filter = this.filters[c];
        const combs = this.combs[c];
        for (let j = 0; j < 8; j++) {
          const line = combs[j];
          const y = line.data[line.at];
          filter[j] = y * (1 - this.damp) + filter[j] * this.damp;
          line.data[line.at] = input + filter[j] * this.feedback + 1e-18;
          if (++line.at >= line.data.length) line.at = 0;
          sum += y;
        }
        for (const line of this.passes[c]) {
          const y = line.data[line.at];
          line.data[line.at] = sum + y * 0.5;
          if (++line.at >= line.data.length) line.at = 0;
          sum = y - sum;
        }
        const out = c ? b.r : b.l;
        out[i] = out[i] * dry + sum * wet * 3;
      }
    }
  }
}

class Echo {
  private l: DelayLine;
  private r: DelayLine;
  private low = new Biquad('lowpass', 3800);
  private one = stereo(1);
  constructor(seconds: number) {
    this.l = new DelayLine(RATE * seconds);
    this.r = new DelayLine(RATE * seconds);
  }
  process(b: Stereo, n: number, amount: number): void {
    const { l, r, one } = this;
    for (let i = 0; i < n; i++) {
      one.l[0] = l.data[l.at];
      one.r[0] = r.data[r.at];
      this.low.process(one, 1);
      // The repeats move from side to side.
      l.data[l.at] = b.l[i] * 0.8 + one.r[0] * 0.48;
      r.data[r.at] = b.r[i] * 0.8 + one.l[0] * 0.48;
      if (++l.at >= l.data.length) l.at = 0;
      if (++r.at >= r.data.length) r.at = 0;
      b.l[i] += one.l[0] * amount;
      b.r[i] += one.r[0] * amount;
    }
  }
}

export interface SoundEffect {
  process(b: Stereo, n: number): void;
}

class Chain implements SoundEffect {
  private filters: Biquad[];
  private drive: number;
  private level: number;
  private mono: boolean;
  private mix: number;
  private dry = stereo(0);
  constructor(filters: Biquad[], mix: number, drive = 0, level = 1, mono = false) {
    this.filters = filters;
    this.mix = mix;
    this.drive = drive;
    this.level = level;
    this.mono = mono;
  }
  process(b: Stereo, n: number): void {
    if (this.dry.l.length < n) this.dry = stereo(n);
    this.dry.l.set(b.l.subarray(0, n));
    this.dry.r.set(b.r.subarray(0, n));
    if (this.mono) for (let i = 0; i < n; i++) b.l[i] = b.r[i] = (b.l[i] + b.r[i]) * 0.5;
    for (const f of this.filters) f.process(b, n);
    const { drive, level, mix } = this;
    for (let i = 0; i < n; i++) {
      const l = drive ? Math.tanh(b.l[i] * (1 + drive * 9)) / (1 + drive * 1.6) : b.l[i];
      const r = drive ? Math.tanh(b.r[i] * (1 + drive * 9)) / (1 + drive * 1.6) : b.r[i];
      b.l[i] = this.dry.l[i] * (1 - mix) + l * level * mix;
      b.r[i] = this.dry.r[i] * (1 - mix) + r * level * mix;
    }
  }
}

class Robot implements SoundEffect {
  private phase = 0;
  private mix: number;
  constructor(mix: number) { this.mix = mix; }
  process(b: Stereo, n: number): void {
    const step = (2 * Math.PI * 58) / RATE;
    for (let i = 0; i < n; i++) {
      const m = Math.sin(this.phase);
      this.phase += step;
      if (this.phase > 2 * Math.PI) this.phase -= 2 * Math.PI;
      const k = 1 - this.mix + this.mix * m * 1.5;
      b.l[i] *= k;
      b.r[i] *= k;
    }
  }
}

class Tremolo implements SoundEffect {
  private phase = 0;
  private mix: number;
  constructor(mix: number) { this.mix = mix; }
  process(b: Stereo, n: number): void {
    for (let i = 0; i < n; i++) {
      const k = 1 - this.mix * (0.5 + 0.5 * Math.sin(this.phase));
      this.phase += (2 * Math.PI * 5.2) / RATE;
      if (this.phase > 2 * Math.PI) this.phase -= 2 * Math.PI;
      b.l[i] *= k;
      b.r[i] *= k;
    }
  }
}

class Autopan implements SoundEffect {
  private phase = 0;
  private mix: number;
  constructor(mix: number) { this.mix = mix; }
  process(b: Stereo, n: number): void {
    for (let i = 0; i < n; i++) {
      const p = Math.sin(this.phase) * this.mix;
      this.phase += (2 * Math.PI * 0.16) / RATE;
      if (this.phase > 2 * Math.PI) this.phase -= 2 * Math.PI;
      const m = (b.l[i] + b.r[i]) * 0.5 * Math.abs(p);
      b.l[i] = (b.l[i] * (1 - Math.abs(p)) + m) * (1 - p * 0.75);
      b.r[i] = (b.r[i] * (1 - Math.abs(p)) + m) * (1 + p * 0.75);
    }
  }
}

export interface SoundEffectInfo {
  id: string;
  label: string;
  make: (amount: number) => SoundEffect;
  /** Seconds the effect rings on after the sound has ended. */
  tail?: number;
}

const wrapReverb = (size: number, damp: number, wet: number) => (amount: number): SoundEffect => {
  const reverb = new Reverb(size, damp);
  return { process: (b, n) => reverb.process(b, n, wet * amount, 1 - 0.3 * amount) };
};
const wrapEcho = (seconds: number) => (amount: number): SoundEffect => {
  const echo = new Echo(seconds);
  return { process: (b, n) => echo.process(b, n, amount * 0.9) };
};

export const SOUND_EFFECTS: readonly SoundEffectInfo[] = [
  { id: 'room', label: 'Room', make: wrapReverb(0.25, 0.45, 0.5), tail: 0.6 },
  { id: 'hall', label: 'Concert hall', make: wrapReverb(0.72, 0.25, 0.75), tail: 2.2 },
  { id: 'cathedral', label: 'Cathedral', make: wrapReverb(0.96, 0.15, 0.95), tail: 4 },
  { id: 'echo', label: 'Echo', make: wrapEcho(0.32), tail: 2 },
  { id: 'canyon', label: 'Canyon', make: wrapEcho(0.62), tail: 3.5 },
  { id: 'phone', label: 'Telephone', make: (a) => new Chain([new Biquad('highpass', 420, 0.9), new Biquad('lowpass', 2900, 0.9), new Biquad('peak', 1500, 1, 5)], a, 0.25, 1.25, true) },
  { id: 'radio', label: 'Old radio', make: (a) => new Chain([new Biquad('highpass', 260, 0.8), new Biquad('lowpass', 4200, 1.1), new Biquad('peak', 1100, 0.9, 4)], a, 0.7, 1.1, true) },
  { id: 'megaphone', label: 'Megaphone', make: (a) => new Chain([new Biquad('highpass', 600, 1.2), new Biquad('lowpass', 3600, 1.2), new Biquad('peak', 1900, 1.4, 8)], a, 1, 1.15, true) },
  { id: 'nextdoor', label: 'Next room', make: (a) => new Chain([new Biquad('lowpass', 480, 0.7), new Biquad('lowpass', 900, 0.7)], a, 0, 1.15) },
  { id: 'underwater', label: 'Under water', make: (a) => new Chain([new Biquad('lowpass', 360, 2.4), new Biquad('peak', 190, 1.5, 6)], a, 0.1, 1.1) },
  { id: 'robot', label: 'Robot', make: (a) => new Robot(a) },
  { id: 'tremolo', label: 'Tremolo', make: (a) => new Tremolo(a) },
  { id: 'around', label: 'Around the head', make: (a) => new Autopan(a) },
];

const effectById = new Map(SOUND_EFFECTS.map((e) => [e.id, e]));
export const soundEffect = (id: string | undefined): SoundEffectInfo | undefined => (id ? effectById.get(id) : undefined);

/** Keeps the mix below full scale without audible distortion. Looks 4 ms ahead. */
export class Limiter {
  static readonly LATENCY = 192;
  private ceiling = 0.966;
  private delay = stereo(Limiter.LATENCY);
  private peaks = new Float32Array(Limiter.LATENCY);
  private at = 0;
  private gain = 1;
  private hold = 0;
  private release = 1 - Math.exp(-1 / (RATE * 0.09));

  /** Input goes in, the same sound comes out LATENCY samples later. */
  process(b: Stereo, n: number): void {
    const { delay, peaks, ceiling } = this;
    const size = Limiter.LATENCY;
    for (let i = 0; i < n; i++) {
      const l = b.l[i];
      const r = b.r[i];
      const peak = Math.max(Math.abs(l), Math.abs(r));
      const at = this.at;
      const outL = delay.l[at];
      const outR = delay.r[at];
      delay.l[at] = l;
      delay.r[at] = r;
      peaks[at] = peak;
      this.at = at + 1 === size ? 0 : at + 1;
      if (peak > ceiling) this.hold = Math.max(this.hold, size);
      let wanted = 1;
      if (this.hold > 0) {
        this.hold--;
        let top = 0;
        for (let k = 0; k < size; k++) if (peaks[k] > top) top = peaks[k];
        if (top > ceiling) {
          wanted = ceiling / top;
          this.hold = Math.max(this.hold, 1);
        }
      }
      if (wanted < this.gain) this.gain = Math.max(wanted, this.gain - (this.gain - wanted) * 0.035 - 0.00002);
      else this.gain += (wanted - this.gain) * this.release;
      b.l[i] = Math.max(-ceiling, Math.min(ceiling, outL * this.gain));
      b.r[i] = Math.max(-ceiling, Math.min(ceiling, outR * this.gain));
    }
  }
}
