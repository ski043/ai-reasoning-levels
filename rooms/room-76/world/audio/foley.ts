// Procedural one-shots. Each renderer computes a sound sample by sample into
// plain arrays; the bank turns them into AudioBuffers. Generators yield now and
// then so long renders can be spread across idle time.

import {
  Biq, TAU, addMode, addNoise, clamp, fadeEdges, makeLoop, noise, normalizePeak, range, rng,
  seconds, type Rand,
} from './dsp';

export interface Rendered {
  ch: Float32Array[];
  sr: number;
}
export type Render = Generator<void, Rendered>;

const done = (ch: Float32Array[], sr: number, peak = 0.9, outFade = 0.02): Rendered => {
  normalizePeak(ch, peak);
  fadeEdges(ch, sr, 0.0005, outFade);
  return { ch, sr };
};

const stereo = (s: number, sr: number): [Float32Array, Float32Array] => [seconds(s, sr), seconds(s, sr)];

/** Adds a mono signal into a stereo pair with a pan position and delay. */
export function mixInto(
  L: Float32Array, R: Float32Array, src: Float32Array, at: number, pan: number, gain = 1,
): void {
  const gl = Math.cos(((pan + 1) * Math.PI) / 4) * gain;
  const gr = Math.sin(((pan + 1) * Math.PI) / 4) * gain;
  const i0 = Math.max(0, Math.round(at));
  const n = Math.min(src.length, L.length - i0);
  for (let i = 0; i < n; i++) {
    L[i0 + i] += src[i] * gl;
    R[i0 + i] += src[i] * gr;
  }
}

// ------------------------------------------------------------------ room

export function* switchClick(sr: number): Render {
  const r = rng(11);
  const d = seconds(0.16, sr);
  const contact = (at: number, a: number, f: number) => {
    addNoise(d, sr, r, { start: at, amp: a * 2.2, tau: 0.0024, attack: 0.0001, filter: new Biq('bandpass', sr, f, 1.0) });
    addMode(d, sr, f * 0.62, 0.45 * a, 0.0045, at);
    addMode(d, sr, 1240, 0.2 * a, 0.012, at);
    addMode(d, sr, 185, 0.26 * a, 0.014, at);
  };
  contact(0, 1, 3500);
  contact(0.047, 0.4, 2700);
  return done([d], sr, 0.9);
}

/** Stick-slip: irregular pulses ringing a few wooden resonances. */
function addCreak(
  d: Float32Array, sr: number, r: Rand,
  o: { start: number; dur: number; rate: [number, number, number]; modes: number[]; q: number; amp: number },
): void {
  const n = Math.ceil(o.dur * sr);
  const raw = new Float32Array(n);
  let next = 0;
  for (let i = 0; i < n; i++) {
    if (i >= next) {
      const x = i / n;
      const rate = x < 0.5
        ? o.rate[0] + (o.rate[1] - o.rate[0]) * x * 2
        : o.rate[1] + (o.rate[2] - o.rate[1]) * (x - 0.5) * 2;
      const env = Math.sin(Math.PI * Math.min(1, x * 1.05)) ** 0.7;
      const grip = 0.55 + 0.45 * Math.sin(x * 23 + Math.sin(x * 7) * 2);
      raw[i] = env * grip * range(r, 0.55, 1);
      next = i + (sr / rate) * range(r, 0.82, 1.2);
    }
  }
  const out = new Float32Array(n);
  o.modes.forEach((f, m) => {
    const bp = new Biq('bandpass', sr, f, o.q);
    const g = 1 / (1 + m * 0.55);
    for (let i = 0; i < n; i++) out[i] += bp.run(raw[i]) * g * 12;
  });
  const i0 = Math.round(o.start * sr);
  for (let i = 0; i < n && i0 + i < d.length; i++) d[i0 + i] += Math.tanh(out[i] * 1.2) * o.amp;
}

function addLatch(d: Float32Array, sr: number, r: Rand, at: number, a: number): void {
  addNoise(d, sr, r, { start: at, amp: a * 0.8, tau: 0.004, filter: new Biq('bandpass', sr, 2600, 1.4) });
  addMode(d, sr, 1870, a * 0.25, 0.03, at);
  addMode(d, sr, 3120, a * 0.13, 0.02, at);
  addMode(d, sr, 210, a * 0.45, 0.035, at);
}

export function* creakOpen(sr: number): Render {
  const r = rng(23);
  const d = seconds(2.1, sr);
  addLatch(d, sr, r, 0, 0.6);
  addLatch(d, sr, r, 0.09, 0.3);
  addCreak(d, sr, r, { start: 0.18, dur: 1.15, rate: [34, 118, 52], modes: [560, 1130, 1790, 2650], q: 22, amp: 0.34 });
  yield;
  addCreak(d, sr, r, { start: 0.95, dur: 0.8, rate: [20, 62, 28], modes: [320, 690, 1240], q: 16, amp: 0.22 });
  return done([d], sr, 0.85);
}

export function* creakClose(sr: number): Render {
  const r = rng(29);
  const d = seconds(1.8, sr);
  addCreak(d, sr, r, { start: 0.02, dur: 0.85, rate: [66, 40, 96], modes: [500, 1050, 1700], q: 20, amp: 0.26 });
  yield;
  const at = 0.93;
  addMode(d, sr, 78, 0.9, 0.11, at);
  addMode(d, sr, 143, 0.5, 0.07, at);
  addMode(d, sr, 392, 0.22, 0.04, at);
  addNoise(d, sr, r, { start: at, amp: 0.7, tau: 0.022, filter: new Biq('lowpass', sr, 900) });
  addLatch(d, sr, r, at + 0.11, 0.55);
  // loose panes answering the thunk
  addMode(d, sr, 2930, 0.05, 0.09, at + 0.012);
  addMode(d, sr, 4410, 0.035, 0.07, at + 0.02);
  return done([d], sr, 0.9);
}

/** Cold night air pushing in when the balcony doors open. */
export function* coldRush(sr: number): Render {
  const [L, R] = stereo(3.2, sr);
  for (const [c, d] of [L, R].entries()) {
    const r = rng(41 + c);
    const bp = new Biq('bandpass', sr, 300, 0.8);
    const low = new Biq('lowpass', sr, 260, 0.7);
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      if (i % 128 === 0) {
        const f = t < 0.55 ? 280 + 2500 * (t / 0.55) ** 2 : 2780 * Math.exp(-(t - 0.55) / 0.9) + 380;
        bp.set(f * (c ? 1.06 : 0.95), 0.9);
      }
      const env = Math.min(1, t / 0.4) ** 2 * Math.exp(-Math.max(0, t - 0.5) / 0.75);
      const flutter = 1 + 0.25 * Math.sin(TAU * (3.1 + c) * t) * Math.sin(TAU * 1.3 * t);
      const w = r() * 2 - 1;
      d[i] = (bp.run(w) * 1.6 + low.run(w) * 0.9) * env * flutter;
    }
    yield;
  }
  return done([L, R], sr, 0.8, 0.3);
}

// ------------------------------------------------------------- footsteps

export function* footWood(sr: number, v: number): Render {
  const r = rng(100 + v);
  const d = seconds(0.26, sr);
  const f = range(r, 82, 104);
  addMode(d, sr, f, 0.75, 0.022);
  addMode(d, sr, range(r, 205, 285), 0.3, 0.026, 0.001);
  addMode(d, sr, range(r, 520, 640), 0.1, 0.012, 0.001);
  addNoise(d, sr, r, { start: 0, amp: 0.55, tau: 0.0065, attack: 0.002, filter: new Biq('lowpass', sr, range(r, 2100, 3200)) });
  const toe = range(r, 0.062, 0.092);
  addNoise(d, sr, r, { start: toe, amp: 0.2, tau: 0.008, attack: 0.004, filter: new Biq('bandpass', sr, range(r, 1100, 1900), 0.8) });
  addMode(d, sr, range(r, 300, 360), 0.1, 0.014, toe);
  if (v % 3 === 2) {
    addCreak(d, sr, r, { start: 0.05, dur: 0.16, rate: [70, 130, 90], modes: [640, 1210], q: 18, amp: 0.05 });
  }
  return done([d], sr, 0.9);
}

export function* footRug(sr: number, v: number): Render {
  const r = rng(200 + v);
  const d = seconds(0.22, sr);
  addNoise(d, sr, r, { start: 0, amp: 0.9, tau: 0.028, attack: 0.009, filter: new Biq('lowpass', sr, range(r, 480, 720), 0.6) });
  addMode(d, sr, range(r, 62, 80), 0.28, 0.025);
  addNoise(d, sr, r, { start: range(r, 0.05, 0.08), amp: 0.14, tau: 0.02, attack: 0.008, filter: new Biq('bandpass', sr, range(r, 1500, 2400), 0.6) });
  return done([d], sr, 0.9);
}

export function* footSnow(sr: number, v: number): Render {
  const r = rng(300 + v);
  const d = seconds(0.4, sr);
  const grains = 150;
  for (let g = 0; g < grains; g++) {
    // two humps: heel, then roll onto the toe
    const heel = r() < 0.55;
    const centre = heel ? 0.045 : 0.15;
    const at = Math.max(0, centre + (r() + r() + r() - 1.5) * (heel ? 0.045 : 0.075));
    addNoise(d, sr, r, {
      start: at,
      amp: range(r, 0.08, 0.5) * (heel ? 1 : 0.75) * (r() < 0.07 ? 1.9 : 1),
      tau: range(r, 0.0005, 0.0028),
      filter: new Biq('bandpass', sr, range(r, 1100, 5600), range(r, 0.7, 2.6)),
    });
  }
  addNoise(d, sr, r, { start: 0.01, amp: 0.3, tau: 0.05, attack: 0.02, filter: new Biq('lowpass', sr, 420) });
  addNoise(d, sr, r, { start: 0.02, amp: 0.1, tau: 0.07, attack: 0.04, filter: new Biq('bandpass', sr, 2300, 0.7) });
  return done([d], sr, 0.9);
}

// ------------------------------------------------------------- champagne

export function* corkPop(sr: number): Render {
  const r = rng(51);
  const d = seconds(0.75, sr);
  addNoise(d, sr, r, { start: 0, amp: 1.1, tau: 0.0016, attack: 0.0001 });
  let ph = 0;
  for (let i = 0; i < 0.22 * sr; i++) {
    const t = i / sr;
    ph += (TAU * (330 + 1150 * Math.exp(-t / 0.012))) / sr;
    d[i] += Math.sin(ph) * Math.exp(-t / 0.036) * 0.95 * Math.min(1, t / 0.0004);
  }
  addMode(d, sr, 428, 0.45, 0.085, 0.004);
  addMode(d, sr, 902, 0.14, 0.05, 0.004);
  addNoise(d, sr, r, { start: 0.008, amp: 0.3, tau: 0.075, attack: 0.012, filter: new Biq('highpass', sr, 2400) });
  // the cork ricocheting off the far wall
  addMode(d, sr, 1310, 0.09, 0.02, 0.43);
  addNoise(d, sr, r, { start: 0.43, amp: 0.1, tau: 0.008, filter: new Biq('bandpass', sr, 1900, 1) });
  return done([d], sr, 0.95);
}

export function* fizz(sr: number): Render {
  const [L, R] = stereo(3.8, sr);
  const r = rng(53);
  let t = 0.02;
  let count = 0;
  while (t < 3.6) {
    const rate = 40 + 850 * Math.exp(-t / 0.75);
    t += -Math.log(1 - r() * 0.999) / rate;
    const f = range(r, 2600, 8500);
    const a = range(r, 0.03, 0.22) * Math.exp(-t / 2.2);
    const d = r() < 0.5 ? L : R;
    addMode(d, sr, f, a, range(r, 0.00035, 0.0017), t);
    if (++count % 200 === 0) yield;
  }
  [L, R].forEach((d, c) => {
    const rn = rng(57 + c);
    const hp = new Biq('highpass', sr, 4200);
    for (let i = 0; i < d.length; i++) {
      const s = i / sr;
      d[i] += hp.run(rn() * 2 - 1) * 0.085 * Math.min(1, s / 0.05) * Math.exp(-s / 0.95);
    }
  });
  return done([L, R], sr, 0.7, 0.4);
}

// ------------------------------------------------------------- fireworks

export function* rocket(sr: number, v: number): Render {
  const r = rng(60 + v);
  const dur = 1.35 + v * 0.12;
  const d = seconds(dur, sr);
  const bp = new Biq('bandpass', sr, 3000, 1.2);
  let ph = 0;
  const f0 = 620 + v * 90;
  const f1 = 1750 + v * 160;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr;
    const x = t / dur;
    if (i % 128 === 0) bp.set(2200 + 2600 * x, 1.4);
    const f = f0 * Math.pow(f1 / f0, x ** 0.8) * (1 + 0.012 * Math.sin(TAU * (17 + v * 4) * t));
    ph += (TAU * f) / sr;
    const env = Math.min(1, t / 0.09) * (1 - x) ** 0.55;
    d[i] = (Math.sin(ph) * 0.5 + Math.sin(ph * 2) * 0.09) * env * (0.75 + 0.25 * Math.sin(TAU * 41 * t))
      + bp.run(r() * 2 - 1) * 0.5 * env;
  }
  return done([d], sr, 0.8, 0.08);
}

export function* boom(sr: number, v: number): Render {
  const r = rng(70 + v * 13);
  const [L, R] = stereo(4.2, sr);
  const core = seconds(1.6, sr);
  const base = [40, 34, 47, 37][v % 4];
  const sweep = [70, 55, 90, 62][v % 4];
  let ph = 0;
  const lp = new Biq('lowpass', sr, 2800, 0.6);
  const lp2 = new Biq('lowpass', sr, 2800, 0.6);
  for (let i = 0; i < core.length; i++) {
    const t = i / sr;
    ph += (TAU * (base + sweep * Math.exp(-t / 0.055))) / sr;
    const sub = Math.sin(ph) * Math.exp(-t / (0.34 + v * 0.05)) * Math.min(1, t / 0.002);
    if (i % 64 === 0) {
      const f = 150 + (2300 + v * 350) * Math.exp(-t / (0.09 + v * 0.02));
      lp.set(f, 0.6);
      lp2.set(f * 1.4, 0.6);
    }
    const body = lp2.run(lp.run(r() * 2 - 1)) * Math.exp(-t / 0.27) * Math.min(1, t / 0.001) * 2.4;
    core[i] = Math.tanh((sub * 0.95 + body) * 1.25);
  }
  addNoise(core, sr, r, { start: 0, amp: 0.55, tau: 0.006, filter: new Biq('highpass', sr, 900) });
  yield;
  mixInto(L, R, core, 0, 0, 1);
  // reflections off the city
  const echoLp = new Biq('lowpass', sr, 750);
  const dull = seconds(1.1, sr);
  for (let i = 0; i < dull.length; i++) dull[i] = echoLp.run(core[i]);
  mixInto(L, R, dull, (0.21 + v * 0.02) * sr, -0.7, 0.38);
  mixInto(L, R, dull, (0.44 - v * 0.015) * sr, 0.8, 0.24);
  mixInto(L, R, dull, (0.79 + v * 0.03) * sr, -0.3, 0.14);
  mixInto(L, R, dull, (1.33 + v * 0.05) * sr, 0.4, 0.08);
  yield;
  [L, R].forEach((d, c) => {
    const rn = rng(80 + v + c * 5);
    const low = new Biq('lowpass', sr, 140, 0.6);
    let brown = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      brown = (brown + 0.02 * (rn() * 2 - 1)) / 1.02;
      d[i] += low.run(brown * 3.5) * 0.65 * Math.min(1, t / 0.06) * Math.exp(-t / 1.15);
    }
  });
  return done([L, R], sr, 0.92, 0.6);
}

export function* crackle(sr: number, v: number): Render {
  const r = rng(90 + v * 7);
  const [L, R] = stereo(2.6, sr);
  const count = 240 + v * 90;
  for (let i = 0; i < count; i++) {
    const at = 0.04 + Math.abs((r() + r() + r()) / 3) * 2.2 * (0.55 + 0.45 * r());
    const d = r() < 0.5 ? L : R;
    addNoise(d, sr, r, {
      start: at,
      amp: range(r, 0.1, 1) ** 2 * (1 - at / 3),
      tau: range(r, 0.0003, 0.0016),
      attack: 0.0001,
      filter: new Biq('bandpass', sr, range(r, 1800, 7000), 0.9),
    });
    if (i % 40 === 0) yield;
  }
  return done([L, R], sr, 0.85, 0.3);
}

export function* sizzle(sr: number): Render {
  const [L, R] = stereo(3.6, sr);
  const r = rng(97);
  [L, R].forEach((d, c) => {
    const rn = rng(98 + c);
    const hp = new Biq('highpass', sr, 3200);
    const lp = new Biq('lowpass', sr, 9000);
    let gate = 0.5;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      if (i % 90 === 0) gate = rn() ** 2;
      const env = Math.min(1, t / 0.45) * Math.exp(-Math.max(0, t - 0.5) / 0.95);
      d[i] = lp.run(hp.run(rn() * 2 - 1)) * env * (0.25 + 0.75 * gate) * 0.34;
    }
  });
  yield;
  for (let i = 0; i < 160; i++) {
    const at = range(r, 0.3, 3.1);
    addNoise(r() < 0.5 ? L : R, sr, r, { start: at, amp: range(r, 0.05, 0.4) * (1 - at / 3.6), tau: 0.0006, filter: new Biq('bandpass', sr, range(r, 3000, 8000), 1) });
    if (i % 40 === 0) yield;
  }
  return done([L, R], sr, 0.7, 0.4);
}

// ------------------------------------------------------- button and wrap

export function* buttonClunk(sr: number): Render {
  const r = rng(111);
  const d = seconds(1.5, sr);
  // the glass cloche giving a little ring as it lifts
  addMode(d, sr, 2350, 0.11, 0.32);
  addMode(d, sr, 2357, 0.08, 0.3);
  addMode(d, sr, 3760, 0.06, 0.22);
  addMode(d, sr, 5590, 0.03, 0.12);
  const at = 0.05;
  addNoise(d, sr, r, { start: at, amp: 0.85, tau: 0.008, filter: new Biq('lowpass', sr, 3400) });
  addMode(d, sr, 61, 1.0, 0.2, at);
  addMode(d, sr, 112, 0.65, 0.12, at);
  addMode(d, sr, 181, 0.32, 0.08, at);
  addMode(d, sr, 437, 0.16, 0.22, at);
  addMode(d, sr, 1109, 0.1, 0.13, at);
  addMode(d, sr, 1793, 0.055, 0.09, at);
  // heavy latch seating
  addNoise(d, sr, r, { start: at + 0.12, amp: 0.45, tau: 0.01, filter: new Biq('bandpass', sr, 1400, 1.2) });
  addMode(d, sr, 92, 0.55, 0.09, at + 0.12);
  addMode(d, sr, 663, 0.13, 0.11, at + 0.12);
  // spring
  let ph = 0;
  for (let i = Math.round((at + 0.14) * sr); i < d.length; i++) {
    const t = i / sr - at - 0.14;
    ph += (TAU * (248 + 26 * Math.sin(TAU * 19 * t) * Math.exp(-t / 0.3))) / sr;
    d[i] += Math.sin(ph) * 0.085 * Math.exp(-t / 0.26) * Math.min(1, t / 0.01);
  }
  return done([d], sr, 0.95);
}

/** Soft bell-like twinkles in a D major pentatonic cloud. */
function* addTwinkles(
  L: Float32Array, R: Float32Array, sr: number, r: Rand,
  o: { count: number; from: number; to: number; amp: number; rise: number },
): Generator<void, void> {
  const scale = [1174.66, 1318.51, 1479.98, 1760, 1975.53, 2349.32, 2637.02, 2959.96, 3520, 3951.07, 4698.64];
  for (let i = 0; i < o.count; i++) {
    const x = Math.sqrt(r());
    const at = o.from + (o.to - o.from) * x;
    const centre = 1.5 + x * o.rise * 6 + (r() - 0.5) * 5;
    const f = scale[Math.round(clamp(centre, 0, scale.length - 1))] * (1 + (r() - 0.5) * 0.004);
    const pan = r() * 2 - 1;
    const a = o.amp * range(r, 0.35, 1);
    const tau = range(r, 0.12, 0.42);
    addMode(L, sr, f, a * (1 - pan) * 0.5, tau, at);
    addMode(R, sr, f, a * (1 + pan) * 0.5, tau, at);
    addMode(L, sr, f * 2.76, a * (1 - pan) * 0.07, tau * 0.4, at);
    addMode(R, sr, f * 2.76, a * (1 + pan) * 0.07, tau * 0.4, at);
    if (i % 8 === 7) yield;
  }
}

/** Swept, breathy noise in stereo. */
function addWhoosh(
  L: Float32Array, R: Float32Array, sr: number, seed: number,
  o: { from: number; to: number; freq: (x: number) => number; env: (x: number) => number; q: number; amp: number },
): void {
  [L, R].forEach((d, c) => {
    const rn = rng(seed + c);
    const bp = new Biq('bandpass', sr, 500, o.q);
    const i0 = Math.round(o.from * sr);
    const n = Math.round((o.to - o.from) * sr);
    for (let i = 0; i < n && i0 + i < d.length; i++) {
      const x = i / n;
      if (i % 128 === 0) bp.set(o.freq(x) * (c ? 1.09 : 0.92), o.q);
      d[i0 + i] += bp.run(rn() * 2 - 1) * o.env(x) * o.amp;
    }
  });
}

export function* unwrapSound(sr: number): Render {
  const [L, R] = stereo(7, sr);
  const r = rng(131);
  // a deep whoomp as the seams give way
  const low = seconds(6.6, sr);
  let ph = 0;
  let ph2 = 0;
  for (let i = 0; i < low.length; i++) {
    const t = i / sr;
    ph += (TAU * (30 + 62 * Math.exp(-t / 0.18))) / sr;
    ph2 += (TAU * (33 + 24 * Math.min(1, t / 4.2) ** 1.5)) / sr;
    const whoomp = Math.sin(ph) * Math.exp(-t / 0.55) * Math.min(1, t / 0.006) * 0.85;
    const swellEnv = t < 3.6 ? (t / 3.6) ** 1.7 : Math.exp(-(t - 3.6) / 0.6);
    const swell = (Math.sin(ph2) + 0.36 * Math.sin(ph2 * 2) + 0.18 * Math.sin(ph2 * 3)) * swellEnv * 0.4;
    low[i] = whoomp + swell;
  }
  fadeEdges([low], sr, 0.002, 0.7);
  mixInto(L, R, low, 0, 0, 1);
  yield;
  // timber groaning
  const g = seconds(2.2, sr);
  const creaks: [number, number, [number, number, number], number[], number, number][] = [
    [0.05, 1.7, [16, 44, 20], [176, 402, 735, 1210], -0.55, 0.3],
    [1.15, 1.9, [22, 58, 31], [236, 520, 910, 1490], 0.6, 0.27],
    [2.6, 2.1, [13, 34, 17], [138, 318, 610, 980], -0.15, 0.28],
  ];
  for (const [at, dur, rate, modes, pan, amp] of creaks) {
    g.fill(0);
    addCreak(g, sr, r, { start: 0, dur, rate, modes, q: 17, amp });
    mixInto(L, R, g, at * sr, pan, 1);
    yield;
  }
  // wrapping paper coming apart
  [L, R].forEach((d, c) => {
    const rn = rng(137 + c);
    const bp = new Biq('bandpass', sr, 1200, 0.9);
    let crinkle = 0;
    let hold = 0;
    for (let i = 0; i < 3.4 * sr; i++) {
      const t = i / sr;
      if (--hold <= 0) {
        hold = Math.round(range(rn, 0.002, 0.018) * sr);
        crinkle = rn() ** 3;
      }
      if (i % 128 === 0) bp.set(900 + 3600 * (t / 3.4), 0.9);
      const env = Math.min(1, t / 0.05) * (t < 2 ? 1 : Math.exp(-(t - 2) / 0.4));
      d[i] += bp.run(rn() * 2 - 1) * crinkle * env * 0.55;
    }
  });
  yield;
  addWhoosh(L, R, sr, 141, { from: 0.4, to: 6.2, q: 1.6, amp: 0.3, freq: (x) => 260 + 3400 * x * x, env: (x) => Math.sin(Math.PI * x) ** 2 });
  yield;
  yield* addTwinkles(L, R, sr, r, { count: 120, from: 0.7, to: 5.6, amp: 0.16, rise: 1 });
  return done([L, R], sr, 0.92, 0.8);
}

export function* rewrapSound(sr: number): Render {
  // the walls take four seconds to come home; the lid lands just as they meet
  const close = 3.7;
  const [L, R] = stereo(close + 1.3, sr);
  const r = rng(151);
  // twinkles played backwards: they swell, then vanish into the lid
  const [a, b] = stereo(close, sr);
  yield* addTwinkles(a, b, sr, r, { count: 80, from: 0, to: close - 0.6, amp: 0.13, rise: 1 });
  a.reverse();
  b.reverse();
  for (let i = 0; i < a.length && i < L.length; i++) {
    L[i] += a[i];
    R[i] += b[i];
  }
  yield;
  addWhoosh(L, R, sr, 153, { from: 0, to: close + 0.04, q: 1.5, amp: 0.42, freq: (x) => 3400 * (1 - x) ** 1.6 + 220, env: (x) => x ** 1.7 * Math.min(1, (1 - x) * 20) });
  yield;
  let ph = 0;
  for (let i = 0; i < (close - 0.01) * sr; i++) {
    const t = i / sr;
    ph += (TAU * (70 - 34 * (t / close))) / sr;
    const env = (t / close) ** 1.5 * Math.min(1, (close - 0.01 - t) / 0.08);
    const s = Math.sin(ph) * env * 0.35;
    L[i] += s;
    R[i] += s;
  }
  // the lid settling
  const at = close;
  const thump = seconds(1, sr);
  addMode(thump, sr, 66, 0.85, 0.17);
  addMode(thump, sr, 118, 0.4, 0.09);
  addMode(thump, sr, 232, 0.2, 0.05);
  addNoise(thump, sr, r, { start: 0, amp: 0.4, tau: 0.028, filter: new Biq('lowpass', sr, 700) });
  addMode(thump, sr, 1760, 0.07, 0.35, 0.09);
  addMode(thump, sr, 2637, 0.045, 0.28, 0.17);
  mixInto(L, R, thump, at * sr, 0, 1.3);
  return done([L, R], sr, 0.9, 0.2);
}

// ------------------------------------------------------------------ whale

export function* spoutSound(sr: number): Render {
  const [L, R] = stereo(3.4, sr);
  addWhoosh(L, R, sr, 161, {
    from: 0, to: 2.3, q: 0.9, amp: 1.0,
    freq: (x) => 380 + 2700 * Math.min(1, x * 3.2) - 1500 * x,
    env: (x) => Math.min(1, x / 0.05) * (1 - x) ** 1.6,
  });
  addWhoosh(L, R, sr, 165, { from: 0.02, to: 1.6, q: 0.6, amp: 0.55, freq: () => 6200, env: (x) => Math.min(1, x / 0.08) * (1 - x) ** 2 });
  yield;
  const r = rng(167);
  const thump = seconds(1, sr);
  let ph = 0;
  for (let i = 0; i < thump.length; i++) {
    const t = i / sr;
    ph += (TAU * (38 + 40 * Math.exp(-t / 0.1))) / sr;
    thump[i] = Math.sin(ph) * Math.exp(-t / 0.3) * Math.min(1, t / 0.012);
  }
  mixInto(L, R, thump, 0, 0, 0.75);
  for (let i = 0; i < 240; i++) {
    const at = 0.6 + r() ** 1.4 * 2.4;
    addMode(r() < 0.5 ? L : R, sr, range(r, 1900, 6400), range(r, 0.015, 0.09) * (1 - at / 3.4), range(r, 0.002, 0.012), at);
  }
  return done([L, R], sr, 0.9, 0.4);
}

// ------------------------------------------------------- midnight things

/**
 * The great tower bell: a minor-third church bell, prime on F3, with every
 * partial split into a slowly beating pair.
 */
export function* towerBell(sr: number): Render {
  const [L, R] = stereo(9.5, sr);
  const f = 174.61;
  // ratio, level, decay, beat in Hz
  const partials: [number, number, number, number][] = [
    [0.5, 0.55, 4.2, 0.35], [1.0, 0.8, 2.7, 0.55], [1.189, 0.62, 2.2, 0.7], [1.498, 0.36, 1.6, 0.9],
    [2.0, 0.9, 1.8, 0.8], [2.52, 0.34, 1.1, 1.3], [2.662, 0.27, 0.95, 1.7], [3.0, 0.42, 0.85, 1.2],
    [4.16, 0.3, 0.55, 2.1], [5.43, 0.2, 0.36, 2.6], [6.8, 0.13, 0.24, 3], [8.21, 0.08, 0.17, 3.4],
  ];
  for (let p = 0; p < partials.length; p++) {
    const [ratio, a, tau, beat] = partials[p];
    const hz = f * ratio;
    // a shared partial plus a weaker neighbour on each side: it warbles
    // without ever cancelling, even summed to mono
    addMode(L, sr, hz, a * 0.72, tau, 0, 0.3 * p);
    addMode(R, sr, hz, a * 0.72, tau, 0, 0.3 * p);
    addMode(L, sr, hz + beat, a * 0.27, tau * 0.9, 0, 1.1 * p);
    addMode(R, sr, hz - beat, a * 0.27, tau * 0.9, 0, 2.3 * p);
    yield;
  }
  [L, R].forEach((d, c) => {
    const r = rng(171 + c);
    addNoise(d, sr, r, { start: 0, amp: 0.85, tau: 0.011, filter: new Biq('bandpass', sr, 1500, 0.7) });
    addNoise(d, sr, r, { start: 0, amp: 0.4, tau: 0.03, filter: new Biq('lowpass', sr, 500) });
  });
  return done([L, R], sr, 0.95, 1.5);
}

/** Countdown: a woodblock tick and a rising bell tone, n = seconds left. */
export function* countdownTick(sr: number, n: number): Render {
  const r = rng(180 + n);
  const d = seconds(1.3, sr);
  const step = 10 - n;
  // F major, climbing from F4 to A5
  const notes = [349.23, 392, 440, 466.16, 523.25, 587.33, 659.26, 698.46, 783.99, 880];
  const f = notes[step];
  const heat = step / 9;
  addNoise(d, sr, r, { start: 0, amp: 0.4 + heat * 0.25, tau: 0.004, filter: new Biq('bandpass', sr, 2300, 1.3) });
  addMode(d, sr, 1150 + step * 25, 0.55, 0.018);
  addMode(d, sr, 1730 + step * 35, 0.3, 0.013);
  addMode(d, sr, f, 0.5, 0.22 + heat * 0.16);
  addMode(d, sr, f * 1.003, 0.28, 0.2 + heat * 0.16);
  addMode(d, sr, f * 2, 0.14 + heat * 0.2, 0.14 + heat * 0.08);
  addMode(d, sr, f * 3.01, 0.04 + heat * 0.16, 0.09);
  addMode(d, sr, f * 4.2, heat * 0.11, 0.06);
  addMode(d, sr, 87.3, 0.25 + heat * 0.6, 0.07 + heat * 0.06);
  if (n <= 3) {
    addMode(d, sr, f / 2, 0.34, 0.34);
    addMode(d, sr, f * 1.498, 0.18, 0.3, 0.004);
    addMode(d, sr, 43.65, 0.45, 0.2);
  }
  return done([d], sr, 0.5 + 0.45 * heat);
}

export function* partyHorn(sr: number, v: number): Render {
  const d = seconds(1.05, sr);
  const base = [392, 466, 330][v % 3];
  const bend = curve3(v);
  let ph = 0;
  const r = rng(190 + v);
  for (let i = 0; i < d.length; i++) {
    const t = i / sr;
    const f = base * bend(t) * (1 + 0.008 * Math.sin(TAU * 29 * t));
    ph += (TAU * f) / sr;
    let s = 0;
    for (let k = 1; k <= 14; k++) {
      const hz = k * f;
      if (hz > sr * 0.45) break;
      const g = 1 / (1 + ((hz - 1350) / 700) ** 2) + 0.18;
      s += (Math.sin(ph * k) * g) / k ** 0.4;
    }
    const env = Math.min(1, t / 0.035) * Math.min(1, Math.max(0, (0.95 - t) / 0.12));
    const buzz = 0.72 + 0.28 * Math.sin(TAU * (68 + v * 9) * t);
    d[i] = (s * buzz + (r() * 2 - 1) * 0.12) * env;
  }
  return done([d], sr, 0.8);
}

function curve3(v: number): (t: number) => number {
  return (t) => (v === 0 ? 0.9 + 0.1 * Math.min(1, t / 0.15) - 0.08 * Math.max(0, t - 0.7)
    : v === 1 ? 1 + 0.06 * Math.sin(Math.PI * Math.min(1, t / 0.9))
      : 0.94 + 0.2 * Math.min(1, t / 0.6) ** 2);
}

export function* confettiSound(sr: number): Render {
  const [L, R] = stereo(2.9, sr);
  const r = rng(201);
  const pop = seconds(0.6, sr);
  addMode(pop, sr, 88, 0.8, 0.07);
  addMode(pop, sr, 196, 0.32, 0.035);
  addNoise(pop, sr, r, { start: 0, amp: 1.1, tau: 0.014, attack: 0.0002, filter: new Biq('highpass', sr, 380) });
  addNoise(pop, sr, r, { start: 0.006, amp: 0.5, tau: 0.09, attack: 0.01, filter: new Biq('bandpass', sr, 2100, 0.6) });
  mixInto(L, R, pop, 0, 0, 1.3);
  yield;
  // paper flutter: little slaps, thinning out as the pieces settle
  for (let i = 0; i < 520; i++) {
    const at = 0.08 + r() ** 1.7 * 2.6;
    addNoise(r() < 0.5 ? L : R, sr, r, {
      start: at,
      amp: range(r, 0.04, 0.34) * Math.exp(-at / 1.5),
      tau: range(r, 0.0012, 0.006),
      attack: range(r, 0.0008, 0.003),
      filter: new Biq('bandpass', sr, range(r, 2500, 8500), range(r, 0.8, 2.2)),
    });
    if (i % 80 === 0) yield;
  }
  return done([L, R], sr, 0.9, 0.4);
}

export function* stampSound(sr: number): Render {
  const r = rng(211);
  const [L, R] = stereo(2.6, sr);
  const thud = seconds(0.7, sr);
  addMode(thud, sr, 83, 0.9, 0.065);
  addMode(thud, sr, 157, 0.4, 0.045);
  addMode(thud, sr, 390, 0.14, 0.03);
  addNoise(thud, sr, r, { start: 0, amp: 0.85, tau: 0.02, filter: new Biq('lowpass', sr, 1300) });
  addNoise(thud, sr, r, { start: 0.004, amp: 0.25, tau: 0.008, filter: new Biq('bandpass', sr, 3100, 0.9) });
  // lifting the stamp off the page
  addNoise(thud, sr, r, { start: 0.19, amp: 0.1, tau: 0.02, attack: 0.012, filter: new Biq('bandpass', sr, 2400, 0.8) });
  mixInto(L, R, thud, 0, 0, 1.2);
  // small brass desk bell
  const f = 2093;
  const at = 0.3;
  for (const [d, det] of [[L, 0.9990], [R, 1.0012]] as [Float32Array, number][]) {
    addMode(d, sr, f * det, 0.32, 0.62, at);
    addMode(d, sr, f * det * 1.004, 0.14, 0.5, at);
    addMode(d, sr, f * det * 2.76, 0.15, 0.27, at);
    addMode(d, sr, f * det * 5.4, 0.06, 0.11, at);
    addNoise(d, sr, r, { start: at, amp: 0.14, tau: 0.002, filter: new Biq('highpass', sr, 5000) });
  }
  return done([L, R], sr, 0.85, 0.3);
}

export function* sparkleSound(sr: number, v: number): Render {
  const [L, R] = stereo(2, sr);
  const sets = [
    [1174.66, 1479.98, 1760, 1975.53, 2349.32, 2959.96],
    [1396.91, 1760, 2093, 2349.32, 2793.83, 3520],
    [1318.51, 1567.98, 1975.53, 2349.32, 2637.02, 3135.96],
  ];
  const notes = sets[v % 3];
  notes.forEach((f, i) => {
    const at = i * 0.052;
    const pan = -0.6 + (1.2 * i) / (notes.length - 1);
    for (const [d, g] of [[L, 1 - pan], [R, 1 + pan]] as [Float32Array, number][]) {
      addMode(d, sr, f, 0.22 * g, 0.34, at);
      addMode(d, sr, f * 1.0035, 0.09 * g, 0.3, at);
      addMode(d, sr, f * 2.76, 0.045 * g, 0.12, at);
    }
  });
  return done([L, R], sr, 0.8, 0.3);
}

// -------------------------------------------------------------- fireplace

export function* pokeSound(sr: number): Render {
  const r = rng(221);
  const [L, R] = stereo(2.6, sr);
  const clink = seconds(1, sr);
  const hit = (at: number, a: number) => {
    addNoise(clink, sr, r, { start: at, amp: a * 0.6, tau: 0.003, filter: new Biq('highpass', sr, 1800) });
    addMode(clink, sr, 832, a * 0.28, 0.14, at);
    addMode(clink, sr, 2168, a * 0.2, 0.11, at);
    addMode(clink, sr, 3565, a * 0.12, 0.08, at);
    addMode(clink, sr, 4970, a * 0.07, 0.05, at);
  };
  hit(0, 1);
  hit(0.14, 0.45);
  mixInto(L, R, clink, 0, 0, 1);
  // a log settling
  const log = seconds(0.6, sr);
  addMode(log, sr, 118, 0.6, 0.06);
  addNoise(log, sr, r, { start: 0, amp: 0.5, tau: 0.05, filter: new Biq('lowpass', sr, 800) });
  mixInto(L, R, log, 0.19 * sr, -0.2, 1.1);
  yield;
  for (let i = 0; i < 130; i++) {
    const at = 0.2 + r() ** 1.8 * 1.9;
    addNoise(r() < 0.5 ? L : R, sr, r, { start: at, amp: range(r, 0.06, 0.75) ** 1.6, tau: range(r, 0.0004, 0.003), filter: new Biq('bandpass', sr, range(r, 900, 5200), 1.1) });
    if (i % 50 === 0) yield;
  }
  addWhoosh(L, R, sr, 223, { from: 0.18, to: 2.2, q: 0.5, amp: 0.3, freq: (x) => 340 + 500 * Math.sin(Math.PI * Math.min(1, x * 2)), env: (x) => Math.min(1, x / 0.12) * (1 - x) ** 2 });
  return done([L, R], sr, 0.9, 0.3);
}

/** Seamless bed of flame roar with a whisper of hiss. */
export function* fireRoar(sr: number): Render {
  const len = Math.round(9 * sr);
  const extra = Math.round(0.8 * sr);
  const r = rng(231);
  const brown = noise('brown', len + extra, r);
  const white = noise('white', len + extra, r);
  yield;
  const lp = new Biq('lowpass', sr, 330, 0.7);
  const hp = new Biq('highpass', sr, 55, 0.7);
  const hiss = new Biq('bandpass', sr, 4300, 0.7);
  const flick: number[] = [];
  for (let i = 0; i < 130; i++) flick.push(r());
  const out = new Float32Array(len + extra);
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const p = (t * 11) % flick.length;
    const k = Math.floor(p);
    const m = flick[k] + (flick[(k + 1) % flick.length] - flick[k]) * (p - k);
    out[i] = hp.run(lp.run(brown[i])) * (0.55 + 0.75 * m) + hiss.run(white[i]) * 0.028 * (0.4 + m);
  }
  const loop = makeLoop(out, len);
  normalizePeak([loop], 0.8);
  return { ch: [loop], sr };
}

export function* fireCrackle(sr: number): Render {
  const len = Math.round(17 * sr);
  const tail = Math.round(0.5 * sr);
  const r = rng(233);
  const d = new Float32Array(len + tail);
  let t = 0;
  let count = 0;
  while (t < 17) {
    t += -Math.log(1 - r() * 0.999) / 7.5;
    const big = r() < 0.09;
    const cluster = r() < 0.07 ? Math.round(range(r, 3, 9)) : 1;
    for (let c = 0; c < cluster; c++) {
      const at = t + c * range(r, 0.008, 0.04);
      if (at >= 17) break;
      const f = big ? range(r, 700, 2600) : range(r, 1600, 6500);
      addNoise(d, sr, r, {
        start: at,
        amp: big ? range(r, 0.55, 1) : range(r, 0.05, 0.42) ** 1.3,
        tau: big ? range(r, 0.0016, 0.0045) : range(r, 0.0003, 0.0014),
        attack: 0.0002,
        filter: new Biq('bandpass', sr, f, 1.3),
      });
      if (big) addMode(d, sr, f * 0.55, 0.14, 0.006, at);
    }
    if (++count % 25 === 0) yield;
  }
  // fold the tail back onto the start so the loop is seamless
  for (let i = 0; i < tail; i++) d[i] += d[len + i];
  const loop = d.slice(0, len);
  normalizePeak([loop], 0.9);
  return { ch: [loop], sr };
}

// ------------------------------------------------------------------ clock

export function* clockTick(sr: number, tock: number): Render {
  const r = rng(241 + tock);
  const d = seconds(0.2, sr);
  const k = tock ? 0.76 : 1;
  addNoise(d, sr, r, { start: 0, amp: 0.55, tau: 0.0016, filter: new Biq('bandpass', sr, 3200 * k, 1.4) });
  addMode(d, sr, 2260 * k, 0.34, 0.0045);
  addMode(d, sr, 3790 * k, 0.17, 0.0032);
  addMode(d, sr, 424 * k, 0.36, 0.017, 0.0006);
  addMode(d, sr, 191 * k, 0.2, 0.026, 0.0006);
  // escapement catching
  addNoise(d, sr, r, { start: 0.022, amp: 0.13, tau: 0.001, filter: new Biq('bandpass', sr, 4400 * k, 2) });
  return done([d], sr, 0.9);
}

// ------------------------------------------------------------- gramophone

/** 78 rpm surface noise: hiss, dust, pops and a scratch once a revolution. */
export function* vinyl(sr: number): Render {
  const rev = 60 / 78;
  const len = Math.round(rev * 12 * sr);
  const r = rng(251);
  const extra = Math.round(0.3 * sr);
  const hissHp = new Biq('highpass', sr, 1400);
  const hissLp = new Biq('lowpass', sr, 5200);
  const rumble = new Biq('lowpass', sr, 90);
  const raw = new Float32Array(len + extra);
  for (let i = 0; i < raw.length; i++) {
    const w = r() * 2 - 1;
    const am = 1 + 0.35 * Math.sin((TAU * i) / (rev * sr));
    raw[i] = hissLp.run(hissHp.run(w)) * 0.03 * am + rumble.run(w) * 0.09;
  }
  yield;
  const d = makeLoop(raw, len);
  for (let i = 0; i < 90; i++) {
    const at = r() * (rev * 12 - 0.05);
    const big = r() < 0.08;
    addNoise(d, sr, r, {
      start: at,
      amp: big ? range(r, 0.3, 0.55) : range(r, 0.03, 0.2),
      tau: range(r, 0.0002, big ? 0.0025 : 0.0009),
      attack: 0.0001,
      filter: new Biq('bandpass', sr, range(r, 1200, 4800), 0.8),
    });
    if (i % 30 === 0) yield;
  }
  for (let k = 0; k < 12; k++) {
    addNoise(d, sr, r, { start: k * rev + 0.21, amp: 0.085, tau: 0.004, attack: 0.001, filter: new Biq('bandpass', sr, 1900, 1) });
  }
  return { ch: [d], sr };
}

export function* needleDrop(sr: number): Render {
  const r = rng(261);
  const d = seconds(1.1, sr);
  addMode(d, sr, 68, 0.7, 0.07);
  addMode(d, sr, 140, 0.3, 0.04);
  addNoise(d, sr, r, { start: 0, amp: 0.6, tau: 0.01, filter: new Biq('lowpass', sr, 2600) });
  for (let i = 0; i < 70; i++) {
    const at = 0.02 + r() ** 1.6 * 0.95;
    addNoise(d, sr, r, { start: at, amp: range(r, 0.05, 0.45) * (1 - at), tau: 0.0007, filter: new Biq('bandpass', sr, range(r, 1400, 4200), 1) });
  }
  return done([d], sr, 0.8, 0.1);
}

export function* needleLift(sr: number): Render {
  const r = rng(263);
  const d = seconds(0.45, sr);
  const bp = new Biq('bandpass', sr, 1800, 2);
  for (let i = 0; i < 0.14 * sr; i++) {
    const x = i / (0.14 * sr);
    if (i % 64 === 0) bp.set(1400 + 2200 * x, 2.2);
    d[i] = bp.run(r() * 2 - 1) * Math.sin(Math.PI * x) * 0.6;
  }
  addMode(d, sr, 96, 0.4, 0.05, 0.14);
  addNoise(d, sr, r, { start: 0.14, amp: 0.3, tau: 0.006, filter: new Biq('lowpass', sr, 1800) });
  return done([d], sr, 0.7);
}

// --------------------------------------------------------------- the band

export function* brushSweep(sr: number, v: number): Render {
  const r = rng(271 + v);
  const d = seconds(0.62, sr);
  const bp = new Biq('bandpass', sr, 3200, 0.7);
  const hp = new Biq('highpass', sr, 1300);
  for (let i = 0; i < d.length; i++) {
    const x = i / d.length;
    if (i % 96 === 0) bp.set(2300 + 1900 * Math.sin(Math.PI * x) + v * 250, 0.75);
    const env = Math.sin(Math.PI * Math.min(1, x ** 0.8)) ** 1.4;
    const grain = 0.75 + 0.25 * r();
    d[i] = hp.run(bp.run(r() * 2 - 1)) * env * grain;
  }
  return done([d], sr, 0.8);
}

export function* brushTap(sr: number, v: number): Render {
  const r = rng(281 + v);
  const d = seconds(0.3, sr);
  for (let i = 0; i < 9; i++) {
    addNoise(d, sr, r, { start: r() * 0.012, amp: range(r, 0.25, 0.6), tau: range(r, 0.012, 0.045), attack: 0.002, filter: new Biq('bandpass', sr, range(r, 1700, 5200), 0.8) });
  }
  addMode(d, sr, 188 + v * 6, 0.24, 0.035);
  addMode(d, sr, 332 + v * 9, 0.12, 0.025);
  return done([d], sr, 0.85);
}

export function* rideTick(sr: number): Render {
  const r = rng(291);
  const d = seconds(0.4, sr);
  // pitched low enough to survive the gramophone's horn
  addNoise(d, sr, r, { start: 0, amp: 0.4, tau: 0.016, filter: new Biq('highpass', sr, 3200) });
  for (const [f, a] of [[2350, 0.08], [3140, 0.09], [3920, 0.08], [4510, 0.06], [6200, 0.04]]) addMode(d, sr, f, a, 0.085);
  return done([d], sr, 0.8, 0.05);
}

export function* softKick(sr: number): Render {
  const d = seconds(0.4, sr);
  let ph = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr;
    ph += (TAU * (55 + 45 * Math.exp(-t / 0.02))) / sr;
    d[i] = Math.sin(ph) * Math.exp(-t / 0.085) * Math.min(1, t / 0.004);
  }
  const r = rng(293);
  addNoise(d, sr, r, { start: 0, amp: 0.18, tau: 0.008, filter: new Biq('lowpass', sr, 1100) });
  return done([d], sr, 0.9);
}

export function* cymbal(sr: number, swell: number): Render {
  const [L, R] = stereo(swell ? 2.6 : 3.6, sr);
  for (const [c, d] of [L, R].entries()) {
    const r = rng(301 + c + swell * 3);
    const hp = new Biq('highpass', sr, 4300);
    const bp = new Biq('bandpass', sr, 7600, 0.6);
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      const env = swell ? Math.min(1, (t / 2.3) ** 2.6) * Math.min(1, Math.max(0, (2.55 - t) / 0.2)) : Math.min(1, t / 0.004) * Math.exp(-t / 0.85);
      const w = r() * 2 - 1;
      d[i] = (hp.run(w) * 0.5 + bp.run(w) * 0.7) * env;
    }
    yield;
    for (let k = 0; k < 14; k++) {
      const f = range(r, 2400, 8800);
      if (!swell) addMode(d, sr, f, 0.035, range(r, 0.4, 1.1));
      if (k % 5 === 4) yield;
    }
  }
  return done([L, R], sr, 0.8, 0.2);
}
