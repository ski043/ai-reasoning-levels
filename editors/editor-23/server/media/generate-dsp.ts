// Small synthesis toolkit for the built-in sound effects and music beds: stereo
// buffers, oscillators, filters, envelopes, a reverb, a limiter and WAV output.
// Everything is deterministic, so a sound is the same every time it is made.

export const SR = 48000;
export const TAU = Math.PI * 2;

export const dbToGain = (db: number) => 10 ** (db / 20);
export const midi = (note: number) => 440 * 2 ** ((note - 69) / 12);
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
/** exponential glide between two frequencies, x 0..1 */
export const glide = (from: number, to: number, x: number) => from * (to / from) ** clamp(x, 0, 1);

/** seeded random numbers in -1..1 */
export function noise(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/** 0 -> 1 with a soft start and end */
export const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** attack then exponential decay; t and the constants in seconds */
export const hit = (t: number, attack: number, decay: number) => (t < 0 ? 0 : t < attack ? smooth(t / attack) : Math.exp(-(t - attack) / decay));

export interface Stereo {
  l: Float32Array;
  r: Float32Array;
  length: number;
  /** writes past the end come back at the start (for seamless loops) */
  loop: boolean;
}

export function stereo(seconds: number, loop = false): Stereo {
  const length = Math.round(seconds * SR);
  return { l: new Float32Array(length), r: new Float32Array(length), length, loop };
}

/** left and right gain for a position -1..1 at constant power */
export function panGains(pan: number): [number, number] {
  const a = ((clamp(pan, -1, 1) + 1) * Math.PI) / 4;
  return [Math.cos(a) * Math.SQRT2, Math.sin(a) * Math.SQRT2];
}

/**
 * Add a voice: `sample(t, i)` is asked for every sample of `seconds`, starting at
 * `at`. The last 3 ms are faded so that no voice ever ends with a click.
 */
export function voice(out: Stereo, at: number, seconds: number, pan: number, gain: number, sample: (t: number, i: number) => number): void {
  const start = Math.round(at * SR);
  const n = Math.round(seconds * SR);
  const [gl, gr] = panGains(pan);
  const tail = Math.min(n >> 1, 144);
  for (let i = 0; i < n; i++) {
    let j = start + i;
    if (j >= out.length) {
      if (!out.loop) break;
      j %= out.length;
    }
    if (j < 0) continue;
    let v = sample(i / SR, i) * gain;
    if (i >= n - tail) v *= (n - i) / tail;
    out.l[j] += v * gl;
    out.r[j] += v * gr;
  }
}

export function mixInto(out: Stereo, src: Stereo, gain = 1): void {
  const n = Math.min(out.length, src.length);
  for (let i = 0; i < n; i++) {
    out.l[i] += src.l[i] * gain;
    out.r[i] += src.r[i] * gain;
  }
}

// ---------------------------------------------------------------- oscillators

function polyBlep(phase: number, step: number): number {
  if (phase < step) {
    const t = phase / step;
    return t + t - t * t - 1;
  }
  if (phase > 1 - step) {
    const t = (phase - 1) / step;
    return t * t + t + t + 1;
  }
  return 0;
}

export interface Osc {
  sine(freq: number): number;
  saw(freq: number): number;
  square(freq: number, width?: number): number;
  triangle(freq: number): number;
}

/** an oscillator whose pitch may change on every sample (band-limited) */
export function osc(phase0 = 0): Osc {
  let phase = phase0 % 1;
  const advance = (freq: number) => {
    const p = phase;
    phase += freq / SR;
    phase -= Math.floor(phase);
    return p;
  };
  return {
    sine: (f) => Math.sin(TAU * advance(f)),
    saw: (f) => {
      const p = advance(f);
      return 2 * p - 1 - polyBlep(p, f / SR);
    },
    square: (f, width = 0.5) => {
      const p = advance(f);
      const step = f / SR;
      return (p < width ? 1 : -1) + polyBlep(p, step) - polyBlep((p + 1 - width) % 1, step);
    },
    triangle: (f) => {
      const p = advance(f);
      return 1 - 4 * Math.abs(p - 0.5);
    },
  };
}

// ---------------------------------------------------------------- filters

export interface Filter {
  lp(x: number, cutoff: number, q?: number): number;
  bp(x: number, cutoff: number, q?: number): number;
  hp(x: number, cutoff: number, q?: number): number;
}

/** state variable filter (trapezoidal), safe to sweep quickly */
export function svf(): Filter {
  let s1 = 0, s2 = 0;
  let lastCut = -1, lastQ = -1, g = 0, k = 0, a1 = 0, a2 = 0, a3 = 0;
  let low = 0, band = 0;
  const run = (x: number, cutoff: number, q: number) => {
    if (cutoff !== lastCut || q !== lastQ) {
      lastCut = cutoff;
      lastQ = q;
      g = Math.tan((Math.PI * clamp(cutoff, 10, SR * 0.45)) / SR);
      k = 1 / q;
      a1 = 1 / (1 + g * (g + k));
      a2 = g * a1;
      a3 = g * a2;
    }
    const v3 = x - s2;
    band = a1 * s1 + a2 * v3;
    low = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * band - s1;
    s2 = 2 * low - s2;
  };
  return {
    lp: (x, c, q = 0.707) => (run(x, c, q), low),
    bp: (x, c, q = 1) => (run(x, c, q), band * k),
    hp: (x, c, q = 0.707) => (run(x, c, q), x - k * band - low),
  };
}

/** run a function over both channels; for loops a warm-up pass keeps the seam smooth */
export function process(buf: Stereo, make: (channel: 0 | 1) => (x: number, i: number) => number): void {
  for (const [c, data] of [buf.l, buf.r].entries()) {
    const fn = make(c as 0 | 1);
    if (buf.loop) for (let i = Math.max(0, data.length - SR * 2); i < data.length; i++) fn(data[i], i);
    for (let i = 0; i < data.length; i++) data[i] = fn(data[i], i);
  }
}

export interface ReverbOptions {
  /** decay time in seconds */
  decay: number;
  /** 0..1, how much high end the tail loses */
  damping?: number;
  /** level of the reverberated sound added to the dry one */
  wet: number;
  preDelay?: number;
  /** bass below this stays dry, so that it does not pile up into mud */
  lowCut?: number;
}

/** Schroeder reverb with damped combs, different delays per channel for width */
export function reverb(buf: Stereo, { decay, damping = 0.35, wet, preDelay = 0.012, lowCut = 220 }: ReverbOptions): void {
  const combs = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116];
  const passes = [556, 441, 341, 225];
  const input = new Float32Array(buf.length);
  const high = svf();
  if (buf.loop) for (let i = Math.max(0, buf.length - SR); i < buf.length; i++) high.hp((buf.l[i] + buf.r[i]) * 0.5, lowCut);
  for (let i = 0; i < buf.length; i++) input[i] = high.hp((buf.l[i] + buf.r[i]) * 0.5, lowCut);
  const pre = Math.round(preDelay * SR);
  const scale = SR / 44100;
  const outputs = [0, 1].map((channel) => {
    const lines = combs.map((c) => {
      const length = Math.round((c + channel * 23) * scale);
      return { data: new Float32Array(length), pos: 0, store: 0, feedback: 10 ** ((-3 * length) / (decay * SR)) };
    });
    const diffusers = passes.map((c) => ({ data: new Float32Array(Math.round((c + channel * 23) * scale)), pos: 0 }));
    const out = new Float32Array(buf.length);
    const step = (i: number): number => {
      let j = i - pre;
      if (j < 0) j = buf.loop ? j + buf.length : -1;
      const x = j < 0 ? 0 : input[j];
      let sum = 0;
      for (const line of lines) {
        const y = line.data[line.pos];
        line.store = y * (1 - damping) + line.store * damping;
        line.data[line.pos] = x + line.store * line.feedback;
        line.pos = (line.pos + 1) % line.data.length;
        sum += y;
      }
      for (const d of diffusers) {
        const y = d.data[d.pos];
        d.data[d.pos] = sum + y * 0.5;
        d.pos = (d.pos + 1) % d.data.length;
        sum = y - sum;
      }
      return sum * 0.12;
    };
    // loops: let the tail of the end ring into the start
    if (buf.loop) for (let i = Math.max(0, buf.length - Math.round((decay + 0.5) * SR)); i < buf.length; i++) step(i);
    for (let i = 0; i < buf.length; i++) out[i] = step(i);
    return out;
  });
  for (let i = 0; i < buf.length; i++) {
    buf.l[i] += outputs[0][i] * wet;
    buf.r[i] += outputs[1][i] * wet;
  }
}

// ---------------------------------------------------------------- finishing

export function peakOf(buf: Stereo): number {
  let p = 0;
  for (let i = 0; i < buf.length; i++) p = Math.max(p, Math.abs(buf.l[i]), Math.abs(buf.r[i]));
  return p;
}

export function rmsOf(buf: Stereo): number {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf.l[i] * buf.l[i] + buf.r[i] * buf.r[i];
  return Math.sqrt(sum / (2 * buf.length));
}

export function scale(buf: Stereo, gain: number): void {
  for (let i = 0; i < buf.length; i++) {
    buf.l[i] *= gain;
    buf.r[i] *= gain;
  }
}

/** remove offset and sub-sonic rumble */
export function blockDc(buf: Stereo, cutoff = 22): void {
  process(buf, () => {
    const f = svf();
    return (x) => f.hp(x, cutoff);
  });
}

/** look-ahead peak limiter, linked between the channels */
export function limit(buf: Stereo, ceiling: number): void {
  const look = Math.round(0.004 * SR);
  const n = buf.length;
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = Math.max(Math.abs(buf.l[i]), Math.abs(buf.r[i]));
    need[i] = p > ceiling ? ceiling / p : 1;
  }
  // each peak pulls the gain down ahead of itself, then lets go slowly
  const gain = new Float32Array(n);
  let g = 1;
  const release = Math.exp(-1 / (0.08 * SR));
  for (let k = 0; k < (buf.loop ? 2 : 1); k++) {
    for (let i = 0; i < n; i++) {
      let target = 1;
      if (need[i] < 1) target = need[i];
      g = target < g ? target : 1 - (1 - g) * release;
      gain[i] = g;
    }
  }
  const attack = Math.exp(-1 / (look / 4));
  g = gain[0];
  for (let i = n - 1; i >= 0; i--) {
    g = gain[i] < g ? gain[i] : gain[i] - (gain[i] - g) * attack;
    gain[i] = g;
  }
  for (let i = 0; i < n; i++) {
    buf.l[i] = clamp(buf.l[i] * gain[i], -ceiling, ceiling);
    buf.r[i] = clamp(buf.r[i] * gain[i], -ceiling, ceiling);
  }
}

export function fades(buf: Stereo, fadeIn: number, fadeOut: number): void {
  const a = Math.min(buf.length, Math.round(fadeIn * SR));
  const b = Math.min(buf.length, Math.round(fadeOut * SR));
  for (let i = 0; i < a; i++) {
    const g = smooth(i / a);
    buf.l[i] *= g;
    buf.r[i] *= g;
  }
  for (let i = 0; i < b; i++) {
    const g = smooth(i / b);
    buf.l[buf.length - 1 - i] *= g;
    buf.r[buf.length - 1 - i] *= g;
  }
}

/** cut silence off the end, keeping a short fade */
export function trimTail(buf: Stereo, floorDb = -62): Stereo {
  const floor = dbToGain(floorDb) * peakOf(buf);
  let end = buf.length;
  while (end > SR * 0.02 && Math.abs(buf.l[end - 1]) < floor && Math.abs(buf.r[end - 1]) < floor) end--;
  end = Math.min(buf.length, end + Math.round(0.02 * SR));
  return { l: buf.l.slice(0, end), r: buf.r.slice(0, end), length: end, loop: buf.loop };
}

/** 16-bit stereo WAV with triangular dither */
export function wav(buf: Stereo): Buffer {
  const bytes = buf.length * 4;
  const out = Buffer.alloc(44 + bytes);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + bytes, 4);
  out.write('WAVE', 8);
  out.write('fmt ', 12);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(2, 22);
  out.writeUInt32LE(SR, 24);
  out.writeUInt32LE(SR * 4, 28);
  out.writeUInt16LE(4, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(bytes, 40);
  const dither = noise(9001);
  const last = buf.length - 1;
  const quantise = (v: number, i: number) => {
    // the very first and last samples are exact silence
    if (!buf.loop && (i === 0 || i === last)) return 0;
    return clamp(Math.round(v * 32767 + (dither() + dither()) * 0.5), -32768, 32767);
  };
  for (let i = 0; i < buf.length; i++) {
    out.writeInt16LE(quantise(buf.l[i], i), 44 + i * 4);
    out.writeInt16LE(quantise(buf.r[i], i), 46 + i * 4);
  }
  return out;
}
