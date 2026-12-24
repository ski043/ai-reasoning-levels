/*
 * Everything that is computed sample by sample: noise beds, reverb impulse
 * responses, and the short tactile sounds (modal synthesis). These are rendered
 * once into AudioBuffers, so playing them later costs almost nothing.
 */
import { midiHz, seeded, type Samples } from "./util";

export type Builder = (sampleRate: number) => Samples[];

export function toBuffer(ctx: BaseAudioContext, channels: Samples[]): AudioBuffer {
  const buffer = ctx.createBuffer(channels.length, channels[0].length, ctx.sampleRate);
  channels.forEach((data, i) => buffer.copyToChannel(data, i));
  return buffer;
}

const make = (sr: number, seconds: number): Samples => new Float32Array(Math.ceil(sr * seconds));

/** Scales all channels together so that the loudest sample equals `peak`. */
function normalize(channels: Samples[], peak = 1): Samples[] {
  let max = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) max = Math.max(max, Math.abs(c[i]));
  if (max > 0) for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= peak / max;
  return channels;
}

/** Fades the last few milliseconds so a one-shot buffer never ends on a step. */
function fadeTail(channels: Samples[], sr: number, seconds = 0.02): Samples[] {
  const n = Math.min(channels[0].length, Math.floor(sr * seconds));
  for (const c of channels) for (let i = 0; i < n; i++) c[c.length - 1 - i] *= i / n;
  return channels;
}

type FilterType = "lowpass" | "highpass" | "bandpass";

/** RBJ biquad, the same shapes as BiquadFilterNode. */
class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(type: FilterType, frequency: number, q: number, sr: number) {
    this.set(type, frequency, q, sr);
  }

  set(type: FilterType, frequency: number, q: number, sr: number): void {
    const w = (2 * Math.PI * Math.min(frequency, sr * 0.45)) / sr;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    if (type === "lowpass") {
      this.b0 = (1 - cos) / 2 / a0;
      this.b1 = (1 - cos) / a0;
      this.b2 = this.b0;
    } else if (type === "highpass") {
      this.b0 = (1 + cos) / 2 / a0;
      this.b1 = -(1 + cos) / a0;
      this.b2 = this.b0;
    } else {
      this.b0 = alpha / a0;
      this.b1 = 0;
      this.b2 = -alpha / a0;
    }
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** Adds an exponentially decaying sine (one vibration mode of a struck object). */
function mode(
  out: Samples,
  sr: number,
  at: number,
  frequency: number,
  amp: number,
  tau: number,
  attack = 0.0008,
): void {
  const start = Math.floor(at * sr);
  const w = (2 * Math.PI * frequency) / sr;
  const r = Math.exp(-1 / (tau * sr));
  const cos = Math.cos(w) * r;
  const sin = Math.sin(w) * r;
  const rise = Math.max(1, attack * sr);
  const end = Math.min(out.length, start + Math.ceil(tau * 9 * sr));
  let re = 1;
  let im = 0;
  for (let i = start, n = 0; i < end; i++, n++) {
    out[i] += im * amp * (n < rise ? n / rise : 1);
    const next = re * cos - im * sin;
    im = re * sin + im * cos;
    re = next;
  }
}

/** Adds a filtered noise burst (the impact part of a knock or click). */
function burst(
  out: Samples,
  sr: number,
  at: number,
  random: () => number,
  type: FilterType,
  frequency: number,
  q: number,
  amp: number,
  tau: number,
  attack = 0.0004,
): void {
  const filter = new Biquad(type, frequency, q, sr);
  const start = Math.floor(at * sr);
  const end = Math.min(out.length, start + Math.ceil(tau * 8 * sr));
  const rise = Math.max(1, attack * sr);
  for (let i = start, n = 0; i < end; i++, n++) {
    const env = (n < rise ? n / rise : 1) * Math.exp(-n / (tau * sr));
    out[i] += filter.run(random() * 2 - 1) * env * amp;
  }
}

/* ---------------------------------------------------------------- noise, IR */

export function noiseBuffer(
  ctx: BaseAudioContext,
  seconds: number,
  color: "white" | "pink" | "brown",
): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.ceil(seconds * sr);
  const fade = Math.floor(sr * 0.25);
  const channels = [0, 1].map((channel) => {
    const random = seeded(color.length * 977 + channel * 31 + 7);
    const raw = new Float32Array(length + fade);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let brown = 0;
    for (let i = 0; i < raw.length; i++) {
      const white = random() * 2 - 1;
      if (color === "white") {
        raw[i] = white;
      } else if (color === "pink") {
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        raw[i] = b0 + b1 + b2 + white * 0.1848;
      } else {
        brown = (brown + white * 0.02) * 0.998;
        raw[i] = brown;
      }
    }
    // Cross-fade the overhang into the start so the loop has no seam.
    const data = raw.slice(0, length);
    for (let i = 0; i < fade; i++) {
      const x = (i / fade) * (Math.PI / 2);
      data[i] = raw[i] * Math.sin(x) + raw[length + i] * Math.cos(x);
    }
    let power = 0;
    for (let i = 0; i < length; i++) power += data[i] * data[i];
    const scale = 0.25 / Math.sqrt(power / length);
    for (let i = 0; i < length; i++) data[i] *= scale;
    return data;
  });
  return toBuffer(ctx, channels);
}

export interface ImpulseOptions {
  seconds: number;
  rt60: number;
  preDelay: number;
  /** Low-pass cutoff of the first and of the last part of the tail. */
  bright: number;
  dark: number;
  /** Time the tail takes to build up. */
  attack: number;
  seed: number;
}

/** A generated stereo impulse response: early reflections plus a darkening tail. */
export function impulseResponse(ctx: BaseAudioContext, o: ImpulseOptions): AudioBuffer {
  const sr = ctx.sampleRate;
  const channels = [0, 1].map((channel) => {
    const random = seeded(o.seed + channel * 101);
    const data = make(sr, o.seconds);
    const start = Math.floor(o.preDelay * sr);
    let lp = 0;
    let lp2 = 0;
    let rumble = 0;
    let a = 0;
    for (let i = start; i < data.length; i++) {
      const t = (i - start) / sr;
      if ((i - start) % 256 === 0) {
        const cutoff = o.dark + (o.bright - o.dark) * Math.exp((-3 * t) / o.rt60);
        a = 1 - Math.exp((-2 * Math.PI * cutoff) / sr);
      }
      lp += a * (random() * 2 - 1 - lp);
      lp2 += a * (lp - lp2);
      rumble += 0.012 * (lp2 - rumble); // gentle high-pass: no sub build-up
      data[i] = (lp2 - rumble) * Math.exp((-6.91 * t) / o.rt60) * Math.min(1, t / o.attack);
    }
    for (let k = 0; k < 9; k++) {
      const i = start + Math.floor((0.003 + random() * 0.055) * sr);
      if (i < data.length) data[i] += (random() > 0.5 ? 1 : -1) * 0.35 * (1 - k / 12);
    }
    return fadeTail([data], sr, 0.2)[0];
  });
  return toBuffer(ctx, channels);
}

/* ------------------------------------------------------------ tactile sounds */

function toggle(sr: number, pitch: number, gap: number, thock: number, seed: number): Samples[] {
  const random = seeded(seed);
  const d = make(sr, 0.28);
  // The lever leaves its stop.
  burst(d, sr, 0, random, "bandpass", 3600 * pitch, 1.4, 1.3, 0.0025);
  mode(d, sr, 0, 2350 * pitch, 0.2, 0.014);
  mode(d, sr, 0, 3790 * pitch, 0.13, 0.009);
  mode(d, sr, 0, 6100 * pitch, 0.06, 0.006);
  mode(d, sr, 0, thock, 0.5, 0.013);
  // ...and snaps home.
  burst(d, sr, gap, random, "bandpass", 5200 * pitch, 1.6, 0.85, 0.0018);
  mode(d, sr, gap, 1420 * pitch, 0.22, 0.026);
  mode(d, sr, gap, 2890 * pitch, 0.1, 0.02);
  mode(d, sr, gap, thock * 1.45, 0.28, 0.01);
  return fadeTail(normalize([d]), sr);
}

export const switchOn: Builder = (sr) => toggle(sr, 1, 0.03, 215, 11);
export const switchOff: Builder = (sr) => toggle(sr, 0.73, 0.046, 150, 12);

export const button: Builder = (sr) => {
  const random = seeded(21);
  const d = make(sr, 0.75);
  mode(d, sr, 0, 84, 1, 0.065, 0.003);
  mode(d, sr, 0, 171, 0.45, 0.04, 0.002);
  burst(d, sr, 0, random, "lowpass", 750, 0.8, 1.5, 0.016);
  burst(d, sr, 0, random, "bandpass", 2100, 1.2, 0.9, 0.004);
  mode(d, sr, 0.004, 642, 0.2, 0.055);
  mode(d, sr, 0.004, 1183, 0.11, 0.045);
  mode(d, sr, 0.004, 1907, 0.07, 0.035);
  // Spring-loaded release.
  burst(d, sr, 0.175, random, "bandpass", 1600, 1.4, 0.75, 0.006);
  mode(d, sr, 0.175, 128, 0.28, 0.028, 0.002);
  mode(d, sr, 0.178, 887, 0.07, 0.09);
  mode(d, sr, 0.178, 913, 0.05, 0.09);
  return fadeTail(normalize([d]), sr);
};

/** A small brass ship's bell. Inharmonic partials, each a slightly split pair that warbles. */
export const bell: Builder = (sr) => {
  const strike = 698;
  // [ratio, amplitude, decay, beat in Hz]
  const partials: [number, number, number, number][] = [
    [0.501, 0.22, 1.5, 0.6],
    [1, 0.75, 1.15, 0.9],
    [1.183, 0.42, 0.95, 1.4],
    [1.506, 0.22, 0.7, 1.1],
    [2.0, 1, 0.8, 1.9],
    [2.514, 0.36, 0.5, 2.4],
    [2.662, 0.26, 0.44, 1.7],
    [3.011, 0.42, 0.38, 2.8],
    [4.166, 0.3, 0.24, 3.2],
    [5.433, 0.2, 0.16, 4],
    [6.796, 0.13, 0.1, 5],
    [8.215, 0.08, 0.07, 6],
  ];
  return fadeTail(
    normalize(
      [0, 1].map((channel) => {
        const random = seeded(31 + channel);
        const d = make(sr, 5.2);
        for (const [ratio, amp, tau, beat] of partials) {
          const f = strike * ratio + channel * 0.35;
          mode(d, sr, 0, f, amp * 0.72, tau);
          mode(d, sr, 0, f + beat, amp * 0.28, tau * 0.92);
        }
        burst(d, sr, 0, random, "bandpass", 4300, 1.2, 2.2, 0.004);
        burst(d, sr, 0, random, "bandpass", 1900, 1.5, 1.1, 0.007);
        return d;
      }),
    ),
    sr,
    0.4,
  );
};

/** A knuckle on 30 cm of pressure glass: short, dense, with a body thump. */
export const glass: Builder = (sr) =>
  fadeTail(
    normalize(
      [0, 1].map((channel) => {
        const random = seeded(41 + channel);
        const d = make(sr, 0.9);
        const skew = 1 + channel * 0.004;
        mode(d, sr, 0, 92, 1, 0.055, 0.002);
        mode(d, sr, 0, 176, 0.5, 0.05, 0.001);
        mode(d, sr, 0, 313 * skew, 0.55, 0.11);
        mode(d, sr, 0, 551 * skew, 0.32, 0.085);
        mode(d, sr, 0, 1087 * skew, 0.27, 0.07);
        mode(d, sr, 0, 1893 * skew, 0.17, 0.05);
        mode(d, sr, 0, 2761 * skew, 0.1, 0.032);
        mode(d, sr, 0, 4103 * skew, 0.05, 0.02);
        burst(d, sr, 0, random, "lowpass", 950, 0.8, 1.6, 0.01);
        return d;
      }),
    ),
    sr,
  );

/** Three knocks on a riveted steel door. */
export const door: Builder = (sr) =>
  fadeTail(
    normalize(
      [0, 1].map((channel) => {
        const random = seeded(51 + channel);
        const tune = seeded(57);
        const d = make(sr, 2.3);
        const knocks: [number, number][] = [
          [0, 0.82],
          [0.29, 0.72],
          [0.57, 1],
        ];
        const modes: [number, number, number][] = [
          [187, 0.5, 0.2],
          [263, 0.34, 0.17],
          [421, 0.48, 0.22],
          [689, 0.3, 0.16],
          [1043, 0.2, 0.12],
          [1579, 0.12, 0.08],
          [2393, 0.06, 0.05],
        ];
        for (const [at, level] of knocks) {
          const detune = 1 + (tune() - 0.5) * 0.02;
          mode(d, sr, at, 80, 0.9 * level, 0.07, 0.002);
          for (const [f, amp, tau] of modes) {
            mode(d, sr, at, f * detune * (1 + channel * 0.003), amp * level * (0.8 + tune() * 0.4), tau);
          }
          burst(d, sr, at, random, "bandpass", 720, 0.7, 2.4 * level, 0.009);
          burst(d, sr, at, random, "bandpass", 2800, 1.2, 0.7 * level, 0.003);
        }
        return d;
      }),
    ),
    sr,
    0.2,
  );

/** A heavy, dull thump (breaker dropping out). */
export const thunk: Builder = (sr) => {
  const random = seeded(61);
  const d = make(sr, 0.8);
  mode(d, sr, 0, 48, 1, 0.12, 0.004);
  mode(d, sr, 0, 97, 0.6, 0.07, 0.002);
  mode(d, sr, 0, 233, 0.16, 0.09);
  mode(d, sr, 0, 517, 0.08, 0.06);
  burst(d, sr, 0, random, "lowpass", 420, 0.8, 2, 0.022);
  burst(d, sr, 0, random, "bandpass", 1500, 1, 0.5, 0.005);
  return fadeTail(normalize([d]), sr);
};

export const tick: Builder = (sr) => {
  const random = seeded(71);
  const d = make(sr, 0.07);
  mode(d, sr, 0, 3150, 0.8, 0.0045);
  mode(d, sr, 0, 1570, 0.35, 0.004);
  burst(d, sr, 0, random, "highpass", 5000, 0.8, 0.3, 0.0012);
  return fadeTail(normalize([d]), sr, 0.005);
};

/** A thick paper page: a rustle that sweeps upward, then the soft flap of it landing. */
export function page(variant: number): Builder {
  return (sr) => {
    const channels = [0, 1].map((channel) => {
      const random = seeded(81 + variant * 17);
      const fine = seeded(83 + variant * 17 + channel);
      const d = make(sr, 0.8);
      const filter = new Biquad("bandpass", 1500, 0.8, sr);
      let grain = 0;
      let target = 0.4;
      const turn = 0.46 + variant * 0.03;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        if (i % 128 === 0) {
          const x = Math.min(1, t / turn);
          filter.set("bandpass", 1300 + 3600 * Math.sin(x * Math.PI * 0.8) + variant * 150, 0.8, sr);
        }
        // Irregular fibre crackle.
        if (random() < 90 / sr) target = 0.15 + random() * random() * 1.6;
        grain += (target - grain) * 0.01;
        const env = t < turn ? Math.pow(Math.sin((Math.PI * t) / turn), 1.4) : 0;
        d[i] = filter.run(fine() * 2 - 1) * env * grain;
      }
      burst(d, sr, turn - 0.035, fine, "lowpass", 1100, 0.7, 0.55, 0.028, 0.006);
      burst(d, sr, turn - 0.03, fine, "bandpass", 3200, 0.9, 0.3, 0.012, 0.002);
      return d;
    });
    return fadeTail(normalize(channels), sr);
  };
}

/** A string of bubbles. Each one is a short sine whose pitch rises (Minnaert resonance). */
export function bubbleCluster(variant: number): Builder {
  return (sr) => {
    const random = seeded(91 + variant * 13);
    const left = make(sr, 1.7);
    const right = make(sr, 1.7);
    const count = 13 + Math.floor(random() * 9);
    for (let k = 0; k < count; k++) {
      const start = Math.floor(Math.pow(random(), 1.3) * 1.3 * sr);
      const f0 = 230 * Math.pow(5, random());
      const tau = 0.012 + (random() * 9) / f0;
      const amp = 0.25 + random() * random();
      const pan = 0.15 + random() * 0.7;
      const rise = 2.5 + random() * 4;
      let phase = 0;
      const end = Math.min(left.length, start + Math.floor(tau * 6 * sr));
      for (let i = start, n = 0; i < end; i++, n++) {
        const t = n / sr;
        phase += (2 * Math.PI * f0 * (1 + rise * t)) / sr;
        const env = Math.min(1, t / 0.003) * Math.exp(-t / tau);
        const s = Math.sin(phase) * env * amp;
        left[i] += s * (1 - pan);
        right[i] += s * pan;
      }
    }
    return fadeTail(normalize([left, right]), sr);
  };
}

/** Steel under 380 bar: stick-slip pulses ringing through plate resonances. */
export function creak(variant: number): Builder {
  return (sr) => {
    const random = seeded(101 + variant * 29);
    const seconds = 1.3 + random() * 1.3;
    const scale = 0.8 + random() * 0.5;
    const modes = [142, 263, 431, 704, 1130].map((f) => f * scale * (0.93 + random() * 0.14));
    const gains = [1, 0.85, 0.65, 0.38, 0.2];
    const filters = modes.map((f) => new Biquad("bandpass", f, 34, sr));
    const d = make(sr, seconds + 0.5);
    const slow = 9 + random() * 10;
    const fast = 45 + random() * 60;
    const peakAt = 0.3 + random() * 0.4;
    const bend = (random() - 0.3) * 0.22;
    let phase = 1;
    let jitter = 1;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      const x = t / seconds;
      let drive = 0;
      if (x < 1) {
        const hump = Math.exp(-Math.pow((x - peakAt) / 0.28, 2));
        phase += ((slow + (fast - slow) * hump) * jitter) / sr;
        if (phase >= 1) {
          phase -= 1;
          jitter = 0.75 + random() * 0.5;
          drive = (0.4 + random() * 0.6) * Math.pow(Math.sin(Math.PI * x), 0.7);
        }
      }
      if (i % 96 === 0) {
        const glide = 1 + bend * Math.min(1, x);
        filters.forEach((f, k) => f.set("bandpass", modes[k] * glide, 34, sr));
      }
      let s = 0;
      for (let k = 0; k < filters.length; k++) s += filters[k].run(drive * 40) * gains[k];
      d[i] = Math.tanh(s * 0.8);
    }
    return fadeTail(normalize([d]), sr, 0.2);
  };
}

/** One slow, enormous "lub-dub". Saturated so that small speakers still carry it. */
export const heart: Builder = (sr) => {
  const d = make(sr, 1.35);
  const random = seeded(111);
  const thump = (at: number, from: number, to: number, tau: number, amp: number) => {
    const start = Math.floor(at * sr);
    let phase = 0;
    for (let i = start, n = 0; i < d.length && n < tau * 7 * sr; i++, n++) {
      const t = n / sr;
      phase += (2 * Math.PI * (to + (from - to) * Math.exp(-t / 0.05))) / sr;
      const env = Math.min(1, t / 0.012) * Math.exp(-t / tau);
      const s = Math.sin(phase) + 0.45 * Math.sin(2 * phase) + 0.22 * Math.sin(3 * phase);
      d[i] += Math.tanh(s * env * 3.6) * amp;
    }
    burst(d, sr, at, random, "lowpass", 190, 0.9, amp * 1.5, 0.05, 0.01);
    // The ring of the chest wall: what a laptop speaker actually plays.
    mode(d, sr, at, from * 2.35, amp * 1.1, 0.09, 0.01);
    mode(d, sr, at, from * 3.6, amp * 0.6, 0.065, 0.008);
    mode(d, sr, at, from * 5.3, amp * 0.25, 0.045, 0.006);
  };
  thump(0, 82, 41, 0.16, 1);
  thump(0.37, 98, 52, 0.11, 0.68);
  return fadeTail(normalize([d]), sr, 0.1);
};

/** Music box / celesta note. */
export function celesta(note: number): Builder {
  return (sr) => {
    const f = midiHz(note);
    const tau = 0.95 * Math.pow(440 / f, 0.4);
    const random = seeded(note * 7);
    const d = make(sr, Math.min(4.5, tau * 5.5));
    mode(d, sr, 0, f, 1, tau, 0.004);
    mode(d, sr, 0, f * 1.0028, 0.32, tau * 0.85, 0.006);
    mode(d, sr, 0, f * 2.001, 0.2, tau * 0.42, 0.003);
    mode(d, sr, 0, f * 3.004, 0.075, tau * 0.22, 0.002);
    if (f * 4.18 < sr * 0.42) mode(d, sr, 0, f * 4.18, 0.11, 0.07, 0.001);
    if (f * 6.79 < sr * 0.42) mode(d, sr, 0, f * 6.79, 0.035, 0.03, 0.001);
    burst(d, sr, 0, random, "bandpass", Math.min(7500, f * 5), 1.5, 0.25, 0.0022);
    return fadeTail(normalize([d]), sr, 0.15);
  };
}

/** A tiny glassy glint, transposed at playback for sparkles. */
export const glint: Builder = (sr) => {
  const d = make(sr, 0.9);
  mode(d, sr, 0, 3520, 1, 0.13, 0.002);
  mode(d, sr, 0, 3534, 0.5, 0.12, 0.002);
  mode(d, sr, 0, 7110, 0.2, 0.05, 0.001);
  return fadeTail(normalize([d]), sr, 0.05);
};

/** A far-off sonar-like ping. */
export const ping: Builder = (sr) => {
  const d = make(sr, 2.2);
  mode(d, sr, 0, 1174, 1, 0.3, 0.012);
  mode(d, sr, 0, 1179, 0.4, 0.26, 0.012);
  mode(d, sr, 0, 2349, 0.08, 0.12, 0.01);
  return fadeTail(normalize([d]), sr, 0.1);
};

/** Surface noise of an old record: hiss, dust clicks and a thump once per turn. */
export const crackle: Builder = (sr) => {
  const turn = 1.8; // 33 rpm
  return normalize(
    [0, 1].map((channel) => {
      const shared = seeded(121);
      const random = seeded(123 + channel);
      const d = make(sr, turn * 4);
      const hp = new Biquad("highpass", 2200, 0.7, sr);
      const lp = new Biquad("lowpass", 6500, 0.7, sr);
      for (let i = 0; i < d.length; i++) {
        const swell = 0.8 + 0.2 * Math.sin((2 * Math.PI * i) / sr / turn);
        d[i] = lp.run(hp.run(random() * 2 - 1)) * 0.05 * swell;
      }
      const seconds = d.length / sr;
      for (let k = 0; k < seconds * 13; k++) {
        const at = shared() * (seconds - 0.05);
        const amp = 0.08 + Math.pow(shared(), 4) * 0.9;
        burst(d, sr, at, shared, "bandpass", 900 + shared() * 3800, 0.9, amp, 0.0006 + shared() * 0.0012, 0.0001);
      }
      for (let k = 0; k < 4; k++) {
        burst(d, sr, k * turn + 0.4, random, "lowpass", 380, 0.8, 0.7, 0.012, 0.002);
        burst(d, sr, k * turn + 0.412, random, "bandpass", 2500, 1.2, 0.45, 0.002);
      }
      return d;
    }),
    0.9,
  );
};

/** The needle touching down: a thump and a short scrape. */
export const needle: Builder = (sr) => {
  const random = seeded(131);
  const d = make(sr, 0.7);
  mode(d, sr, 0.02, 66, 0.8, 0.05, 0.004);
  burst(d, sr, 0.02, random, "lowpass", 600, 0.8, 1.6, 0.02);
  burst(d, sr, 0.045, random, "bandpass", 2600, 1.1, 0.7, 0.06, 0.03);
  burst(d, sr, 0.11, random, "bandpass", 1500, 2, 0.35, 0.09, 0.05);
  return fadeTail(normalize([d]), sr);
};
