// The big voices: the Year Whale and the crowd in the streets below.

import { Biq, TAU, addMode, addNoise, clamp, makeLoop, normalizePeak, range, rng, seconds } from './dsp';
import { VOWELS, addVocal, curve, type Formants } from './vocal';
import type { Render } from './foley';

const blend = (a: Formants, b: Formants, x: number): Formants => [
  a[0] + (b[0] - a[0]) * x,
  a[1] + (b[1] - a[1]) * x,
  a[2] + (b[2] - a[2]) * x,
];

const env = (dur: number, attack: number, release: number) => (t: number) => {
  const a = clamp(t / attack, 0, 1);
  const r = clamp((dur - t) / release, 0, 1);
  return Math.sin((a * Math.PI) / 2) ** 2 * Math.sin((r * Math.PI) / 2) ** 2;
};

/**
 * Three long calls in D: a deep rising question, a high plaintive cry and a
 * slow descending answer. Meant to be drenched in the long reverb.
 */
export function* whaleSong(sr: number): Render {
  const L = seconds(11.4, sr);
  const R = seconds(11.4, sr);

  interface Call {
    start: number;
    dur: number;
    pitch: [number, number][];
    vowels: [number, Formants][];
    attack: number;
    release: number;
    vib: [number, number];
    level: number;
    tilt: number;
  }
  const calls: Call[] = [
    {
      start: 0, dur: 4.1,
      pitch: [[0, 73.4], [0.8, 74.5], [2.3, 110], [3.1, 111.5], [4.1, 98]],
      vowels: [[0, VOWELS.oo], [1.6, VOWELS.oh], [2.6, [640, 1020, 2500]], [4.1, VOWELS.oo]],
      attack: 1.1, release: 1.2, vib: [3.6, 0.006], level: 1.0, tilt: 0.95,
    },
    {
      start: 3.05, dur: 3.9,
      pitch: [[0, 370], [0.35, 369], [1.15, 493.9], [1.75, 500], [2.45, 440], [3.05, 442], [3.9, 369]],
      vowels: [[0, VOWELS.oh], [1.2, VOWELS.ah], [2.3, [520, 1500, 2600]], [3.9, VOWELS.oo]],
      attack: 0.55, release: 1.3, vib: [4.7, 0.015], level: 0.78, tilt: 1.6,
    },
    {
      start: 6.35, dur: 4.9,
      pitch: [[0, 164.8], [0.6, 165], [1.3, 146.8], [2.3, 147], [3.4, 110], [4.1, 74], [4.9, 71]],
      vowels: [[0, VOWELS.ah], [1.8, VOWELS.oh], [4.9, VOWELS.oo]],
      attack: 0.8, release: 1.8, vib: [3.2, 0.009], level: 0.92, tilt: 1.02,
    },
  ];

  for (const c of calls) {
    const pitch = curve(c.pitch);
    const formants = (t: number): Formants => {
      let i = 1;
      while (i < c.vowels.length - 1 && t > c.vowels[i][0]) i++;
      const [t0, a] = c.vowels[i - 1];
      const [t1, b] = c.vowels[i];
      return blend(a, b, clamp((t - t0) / (t1 - t0), 0, 1));
    };
    const e = env(c.dur, c.attack, c.release);
    // two slightly detuned throats, one in each ear
    for (const side of [-1, 1]) {
      addVocal(L, R, sr, {
        start: c.start + (side > 0 ? 0.035 : 0),
        dur: c.dur - 0.04,
        f0: (t) => pitch(t) * (1 + side * 0.0016) *
          (1 + c.vib[1] * clamp(t / 1.6, 0, 1) * Math.sin(TAU * (c.vib[0] + side * 0.17) * t)),
        formants,
        amp: (t) => e(t) * c.level * 0.5 * (1 + 0.12 * Math.sin(TAU * 0.9 * t + side)),
        pan: side * 0.45,
        tilt: c.tilt,
        ceiling: 3200,
        maxHarmonics: 30,
        sharp: 0.8,
      });
      yield;
    }
    // the chest: an octave of pure weight under each call
    let ph = 0;
    const i0 = Math.round(c.start * sr);
    const n = Math.round(c.dur * sr);
    const sub = c.pitch[0][1] > 300 ? 0.25 : 0.5;
    for (let i = 0; i < n && i0 + i < L.length; i++) {
      const t = i / sr;
      ph += (TAU * pitch(t) * sub) / sr;
      const s = Math.sin(ph) * e(t) * c.level * (c.pitch[0][1] > 300 ? 0.06 : 0.13);
      L[i0 + i] += s;
      R[i0 + i] += s;
    }
    yield;
  }
  // breath moving through something enormous
  [L, R].forEach((d, ch) => {
    const r = rng(611 + ch);
    const bp = new Biq('bandpass', sr, 500, 1.2);
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      if (i % 256 === 0) bp.set(420 + 260 * Math.sin(t * 0.8 + ch), 1.3);
      d[i] += bp.run(r() * 2 - 1) * 0.035 * Math.sin((Math.PI * i) / d.length);
    }
  });
  normalizePeak([L, R], 0.9);
  return { ch: [L, R], sr };
}

export function* cheer(sr: number, v: number): Render {
  const L = seconds(4.2, sr);
  const R = seconds(4.2, sr);
  const r = rng(700 + v * 31);
  const vowels = [VOWELS.ah, VOWELS.eh, VOWELS.oh, VOWELS.oo, VOWELS.ah];
  for (let i = 0; i < 46; i++) {
    const female = r() < 0.5;
    const f = female ? range(r, 260, 470) : range(r, 135, 250);
    const start = r() ** 1.6 * 0.75 + (i > 36 ? range(r, 0.6, 1.4) : 0);
    const dur = range(r, 0.8, 2.5);
    const peakAt = range(r, 0.15, 0.5);
    const lift = range(r, 1.08, 1.32);
    const pitch = curve([[0, f * 0.86], [peakAt, f * lift], [dur * 0.65, f * lift * 0.96], [dur, f * 0.88]]);
    const from = vowels[Math.floor(r() * vowels.length)];
    const to = r() < 0.6 ? VOWELS.ah : from;
    const e = env(dur, range(r, 0.05, 0.22), Math.min(dur * 0.55, range(r, 0.3, 0.8)));
    const level = range(r, 0.35, 1) * 0.1;
    const rate = range(r, 4.5, 7);
    addVocal(L, R, sr, {
      start,
      dur,
      f0: (t) => pitch(t) * (1 + 0.018 * Math.sin(TAU * rate * t)),
      formants: (t) => blend(from, to, t / dur),
      amp: (t) => e(t) * level,
      pan: range(r, -0.95, 0.95),
      tilt: 0.62,
      ceiling: 4200,
      maxHarmonics: 20,
      sharp: 1.5,
    });
    yield;
  }
  // the body of the roar, clapping hands and two-finger whistles
  [L, R].forEach((d, c) => {
    const rn = rng(720 + c + v);
    const bp = new Biq('bandpass', sr, 950, 0.55);
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      const e = Math.min(1, t / 0.35) * Math.exp(-Math.max(0, t - 0.8) / 0.95);
      d[i] += bp.run(rn() * 2 - 1) * e * 0.3 * (1 + 0.25 * Math.sin(TAU * 2.3 * t + c));
    }
  });
  yield;
  for (let i = 0; i < 150; i++) {
    const at = 0.15 + r() ** 1.2 * 3.2;
    addNoise(r() < 0.5 ? L : R, sr, r, { start: at, amp: range(r, 0.05, 0.3) * clamp((3.8 - at) / 2.5, 0, 1), tau: range(r, 0.002, 0.006), filter: new Biq('bandpass', sr, range(r, 900, 2600), 1.3) });
    if (i % 50 === 0) yield;
  }
  for (let w = 0; w < 2; w++) {
    const at = range(r, 0.3, 1.8);
    const base = range(r, 1700, 2300);
    const d = w ? L : R;
    const n = Math.round(0.55 * sr);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const x = i / n;
      ph += (TAU * base * (1 + 0.35 * Math.sin(Math.PI * x * 1.3))) / sr;
      d[Math.round(at * sr) + i] += Math.sin(ph) * Math.sin(Math.PI * x) ** 0.6 * 0.06;
    }
  }
  normalizePeak([L, R], 0.85);
  for (const d of [L, R]) {
    const n = Math.round(0.5 * sr);
    for (let i = 0; i < n; i++) d[d.length - 1 - i] *= i / n;
  }
  return { ch: [L, R], sr };
}

/** A seamless loop of many people chatting far below. */
export function* murmur(sr: number): Render {
  const len = Math.round(11 * sr);
  const tail = Math.round(1.2 * sr);
  const L = new Float32Array(len + tail);
  const R = new Float32Array(len + tail);
  const r = rng(731);
  const vowels = [VOWELS.ah, VOWELS.eh, VOWELS.oh, VOWELS.oo, VOWELS.ee];
  for (let i = 0; i < 190; i++) {
    const female = r() < 0.5;
    const f = female ? range(r, 190, 310) : range(r, 95, 175);
    const dur = range(r, 0.14, 0.55);
    const start = r() * 11;
    const bend = range(r, -0.18, 0.2);
    const a = vowels[Math.floor(r() * vowels.length)];
    const b = vowels[Math.floor(r() * vowels.length)];
    const e = env(dur, dur * 0.3, dur * 0.45);
    const level = range(r, 0.2, 1) * 0.09;
    addVocal(L, R, sr, {
      start,
      dur,
      f0: (t) => f * (1 + (bend * t) / dur),
      formants: (t) => blend(a, b, t / dur),
      amp: (t) => e(t) * level,
      pan: range(r, -0.9, 0.9),
      tilt: 0.8,
      ceiling: 3200,
      maxHarmonics: 16,
      sharp: 1.7,
    });
    if (i % 4 === 0) yield;
  }
  yield;
  // voices that run past the end wrap round to the start
  for (const d of [L, R]) for (let i = 0; i < tail; i++) d[i] += d[len + i];
  const out: Float32Array[] = [L.slice(0, len), R.slice(0, len)];
  // a soft bed of indistinct noise, itself a seamless loop
  const x = Math.round(0.5 * sr);
  for (const [c, d] of out.entries()) {
    const rn = rng(740 + c);
    const bp = new Biq('bandpass', sr, 620, 0.5);
    const bed = new Float32Array(len + x);
    for (let i = 0; i < bed.length; i++) {
      bed[i] = bp.run(rn() * 2 - 1) * 0.07 * (1 + 0.3 * Math.sin((TAU * i * 2) / len + c * 2));
      if (i % 40000 === 39999) yield;
    }
    yield;
    const loop = makeLoop(bed, len);
    for (let i = 0; i < len; i++) d[i] += loop[i];
    yield;
  }
  normalizePeak(out, 0.7);
  return { ch: out, sr };
}

/** A small bright flurry, used when the crowd joins a held chord. */
export function* crowdBells(sr: number): Render {
  const L = seconds(3, sr);
  const R = seconds(3, sr);
  const r = rng(751);
  const notes = [1396.9, 1760, 2093, 2793.8, 3520, 4186];
  for (let i = 0; i < 46; i++) {
    const at = r() ** 1.3 * 1.9;
    const f = notes[Math.floor(r() * notes.length)];
    addMode(r() < 0.5 ? L : R, sr, f, range(r, 0.05, 0.2), range(r, 0.2, 0.6), at);
  }
  normalizePeak([L, R], 0.6);
  return { ch: [L, R], sr };
}
