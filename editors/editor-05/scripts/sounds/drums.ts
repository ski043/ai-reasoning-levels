import { RATE, stereo, type Stereo } from '../../shared/audio/dsp.ts';
import { Dice, Svf, TAU } from './synth.ts';

/** Drums. Every one is drawn once in a few variants, and then placed many times. */

export type Drum = (dice: Dice) => Stereo;

const make = (seconds: number, draw: (t: number, i: number) => number): Stereo => {
  const b = stereo(Math.round(seconds * RATE));
  for (let i = 0; i < b.l.length; i++) b.l[i] = draw(i / RATE, i);
  b.r.set(b.l);
  return b;
};
const fade = (t: number, time: number): number => Math.exp(-t / time);
const rise = (i: number, n: number): number => Math.min(1, i / n);

export interface Kick { low: number; high: number; drop: number; ring: number; click: number; drive?: number }

export const kick = (o: Kick): Drum => (dice) => {
  let phase = 0;
  const click = new Svf(3200, 0.8);
  return make(o.ring * 5, (t, i) => {
    phase += (o.low + (o.high - o.low) * fade(t, o.drop) + o.high * 2 * fade(t, 0.003)) / RATE;
    click.low(dice.both());
    const body = Math.sin(TAU * phase) * fade(t, o.ring) * (1 - Math.min(1, t / (o.ring * 5)) ** 4);
    return Math.tanh(body * (o.drive ?? 1.6)) * 0.85 * rise(i, 20) + click.band * o.click * fade(t, 0.004);
  });
};
export const KICKS = {
  soft: kick({ low: 52, high: 120, drop: 0.028, ring: 0.13, click: 0.1, drive: 1.2 }),
  tight: kick({ low: 54, high: 190, drop: 0.022, ring: 0.12, click: 0.5, drive: 2 }),
  house: kick({ low: 49, high: 210, drop: 0.026, ring: 0.17, click: 0.42, drive: 2.4 }),
  deep: kick({ low: 43, high: 150, drop: 0.035, ring: 0.26, click: 0.25, drive: 1.8 }),
  dusty: kick({ low: 58, high: 130, drop: 0.024, ring: 0.1, click: 0.16, drive: 2.6 }),
  rock: kick({ low: 58, high: 170, drop: 0.02, ring: 0.11, click: 0.85, drive: 2.2 }),
};

export interface Snare { tone: number; ring: number; wires: number; bright: number; body?: number; snap?: number }

export const snare = (o: Snare): Drum => (dice) => {
  let a = 0;
  let b = 0;
  const wires = new Svf(o.bright, 0.7);
  const low = new Svf(420, 0.6);
  const snap = new Svf(2200, 0.9);
  return make(Math.max(o.ring, o.wires) * 6, (t, i) => {
    const drop = 1 + 0.5 * fade(t, 0.008);
    a += (o.tone * drop) / RATE;
    b += (o.tone * 1.63 * drop) / RATE;
    wires.low(dice.both());
    low.low(wires.high);
    snap.low(dice.both());
    const body = (Math.sin(TAU * a) * 0.8 + Math.sin(TAU * b) * 0.4) * fade(t, o.ring) * (o.body ?? 0.7);
    const rattle = (wires.band * 0.6 + low.high * 0.35) * (0.35 * fade(t, 0.012) + 0.65 * fade(t, o.wires));
    return Math.tanh((body + rattle * 0.95 + snap.band * (o.snap ?? 0.4) * fade(t, 0.005)) * 1.5) * 0.8 * rise(i, 8);
  });
};
export const SNARES = {
  acoustic: snare({ tone: 185, ring: 0.055, wires: 0.075, bright: 3200 }),
  dusty: snare({ tone: 175, ring: 0.05, wires: 0.055, bright: 2100, body: 0.8, snap: 0.25 }),
  tight: snare({ tone: 215, ring: 0.04, wires: 0.05, bright: 4200, snap: 0.6 }),
  fat: snare({ tone: 160, ring: 0.09, wires: 0.12, bright: 2700, body: 0.9 }),
  trap: snare({ tone: 230, ring: 0.05, wires: 0.09, bright: 5200, body: 0.55, snap: 0.7 }),
};

/** Many hands are never exactly together. */
export const clap = (o: { bright?: number; ring?: number } = {}): Drum => (dice) => {
  const l = new Svf(o.bright ?? 1300, 1.1);
  const r = new Svf((o.bright ?? 1300) * 1.08, 1.1);
  const hands = [0, 0.009 + dice.next() * 0.003, 0.019 + dice.next() * 0.004, 0.028 + dice.next() * 0.004];
  const out = stereo(Math.round((o.ring ?? 0.09) * 6 * RATE));
  for (let i = 0; i < out.l.length; i++) {
    const t = i / RATE;
    let e = 0;
    hands.forEach((h, k) => { if (t >= h) e = Math.max(e, k === 3 ? fade(t - h, o.ring ?? 0.09) * 0.9 : fade(t - h, 0.006)); });
    const [a, b] = [dice.both(), dice.both()];
    l.low(a * 0.8 + b * 0.2);
    r.low(b * 0.8 + a * 0.2);
    out.l[i] = Math.tanh(l.band * e * 1.7) * 0.85;
    out.r[i] = Math.tanh(r.band * e * 1.7) * 0.85;
  }
  return out;
};

export const snap: Drum = (dice) => {
  const f = new Svf(1900, 2.6);
  const g = new Svf(3400, 1.6);
  const h = 0.011 + dice.next() * 0.003;
  return make(0.3, (t, i) => {
    f.low(dice.both());
    g.low(dice.both());
    const e = 0.4 * fade(t, 0.004) + (t >= h ? fade(t - h, 0.022) : 0);
    return Math.tanh((f.band * 1.3 + g.band * 0.6) * e * 1.4) * rise(i, 6);
  });
};

/** Six squares that do not fit together sound like metal. */
const metal = (freq: number) => {
  const ratios = [1, 1.342, 1.2312, 1.6532, 1.9523, 2.1523];
  const phase = ratios.map((_, i) => i * 0.13);
  return (): number => {
    let s = 0;
    for (let k = 0; k < 6; k++) {
      phase[k] += (freq * ratios[k]) / RATE;
      if (phase[k] >= 1) phase[k] -= 1;
      s += phase[k] < 0.5 ? 1 : -1;
    }
    return s / 6;
  };
};

export const hat = (o: { ring: number; bright?: number; metal?: number; freq?: number }): Drum => (dice) => {
  const m = metal((o.freq ?? 540) * (1 + dice.both() * 0.015));
  const hp = new Svf(o.bright ?? 7600, 0.8);
  const hp2 = new Svf((o.bright ?? 7600) * 0.86, 0.7);
  const share = o.metal ?? 0.5;
  return make(o.ring * 6, (t, i) => {
    hp.low(m() * share * 1.6 + dice.both() * (1 - share));
    hp2.low(hp.high);
    return hp2.high * 0.75 * (0.45 * fade(t, 0.006) + 0.55 * fade(t, o.ring)) * rise(i, 5);
  });
};
export const HATS = {
  closed: hat({ ring: 0.022 }),
  tick: hat({ ring: 0.012, bright: 9000 }),
  open: hat({ ring: 0.13, bright: 7000 }),
  dusty: hat({ ring: 0.026, bright: 5200, metal: 0.3 }),
  pedal: hat({ ring: 0.04, bright: 6200, metal: 0.4 }),
};

export const cymbal = (o: { ring: number; bright?: number; bell?: number }): Drum => (dice) => {
  const out = stereo(Math.round(o.ring * 4.5 * RATE));
  for (const side of [out.l, out.r]) {
    const m = metal(410 * (1 + dice.both() * 0.05));
    const m2 = metal(677 * (1 + dice.both() * 0.05));
    const hp = new Svf(o.bright ?? 4200, 0.6);
    const bell = new Svf(2900, 5);
    for (let i = 0; i < side.length; i++) {
      const t = i / RATE;
      hp.low(m() * 0.5 + m2() * 0.5 + dice.both() * 0.55);
      bell.low(m());
      side[i] = (hp.high * 0.5 * (0.5 * fade(t, 0.05) + 0.5 * fade(t, o.ring)) + bell.band * (o.bell ?? 0) * fade(t, o.ring * 0.4)) * rise(i, 12);
    }
  }
  return out;
};
export const CYMBALS = {
  crash: cymbal({ ring: 0.75 }),
  splash: cymbal({ ring: 0.28, bright: 5600 }),
  ride: cymbal({ ring: 0.5, bright: 6200, bell: 0.22 }),
  soft: cymbal({ ring: 0.9, bright: 6000 }),
};

/** Seeds in a box, moved back and forth. */
export const shaker = (o: { bright?: number; length?: number } = {}): Drum => (dice) => {
  const f = new Svf(o.bright ?? 6800, 1.2);
  const length = o.length ?? 0.05;
  return make(length * 3.4, (t) => {
    f.low(dice.both() * (dice.next() > 0.45 ? 1 : 0.25));
    return f.band * 0.8 * (t < length ? (t / length) ** 1.6 : fade(t - length, length * 0.4));
  });
};
export const tambourine: Drum = (dice) => {
  const jingles = [6100, 7350, 8900, 10400].map((f) => new Svf(f * (1 + dice.both() * 0.02), 14));
  return make(0.42, (t, i) => {
    const x = dice.both();
    let s = 0;
    for (const j of jingles) { j.low(x); s += j.band; }
    return s * 0.32 * (0.5 * fade(t, 0.012) + 0.5 * fade(t, 0.06)) * rise(i, 10);
  });
};

/** Wood, skin and other things that are hit. */
const tonal = (freq: number, ring: number, o: { drop?: number; second?: number; noise?: number; bright?: number; noiseRing?: number } = {}): Drum => (dice) => {
  let a = 0;
  let b = 0;
  const n = new Svf(o.bright ?? 1800, 0.9);
  return make(ring * 6.5, (t, i) => {
    const f = freq * (1 + (o.drop ?? 0) * fade(t, 0.03));
    a += f / RATE;
    b += (f * (o.second ?? 1.6)) / RATE;
    n.low(dice.both());
    return (Math.sin(TAU * a) * fade(t, ring) + Math.sin(TAU * b) * 0.35 * fade(t, ring * 0.45) + n.band * (o.noise ?? 0.2) * fade(t, o.noiseRing ?? 0.006)) * 0.75 * rise(i, 14);
  });
};
export const rim = tonal(1720, 0.012, { second: 0.29, noise: 0.5, bright: 2600 });
export const block = tonal(980, 0.03, { second: 2.35, noise: 0.15 });
export const lowBlock = tonal(660, 0.036, { second: 2.35, noise: 0.15 });
export const conga = tonal(205, 0.11, { drop: 0.12, noise: 0.4, bright: 1400 });
export const highConga = tonal(305, 0.075, { drop: 0.1, noise: 0.5, bright: 1700 });
export const bongo = tonal(430, 0.06, { drop: 0.08, noise: 0.35, bright: 2300 });
export const tom = tonal(118, 0.16, { drop: 0.5, noise: 0.35, bright: 1100 });
export const highTom = tonal(172, 0.13, { drop: 0.45, noise: 0.35, bright: 1300 });
export const cowbell: Drum = () => {
  const f = new Svf(2100, 0.9);
  let [a, b] = [0, 0];
  return make(0.5, (t, i) => {
    a = (a + 562 / RATE) % 1;
    b = (b + 845 / RATE) % 1;
    f.low((a < 0.5 ? 1 : -1) + (b < 0.5 ? 1 : -1));
    return f.band * 0.45 * (0.6 * fade(t, 0.02) + 0.4 * fade(t, 0.09)) * rise(i, 6);
  });
};
export const triangleOpen: Drum = () => make(2.4, (t, i) => ([[4100, 1, 0.8], [6630, 0.6, 0.6], [9870, 0.35, 0.35], [12300, 0.2, 0.2]] as const).reduce((s, [f, g, r]) => s + Math.sin(TAU * f * t) * g * fade(t, r), 0) * 0.25 * rise(i, 10));

/** A big drum in a big hall. */
export const taiko = (freq = 62): Drum => (dice) => {
  let [a, b] = [0, 0];
  const skin = new Svf(300, 0.8);
  const stick = new Svf(1500, 0.8);
  return make(2.2, (t, i) => {
    a += (freq * (1 + 0.6 * fade(t, 0.035))) / RATE;
    b += (freq * 1.59 * (1 + 0.4 * fade(t, 0.03))) / RATE;
    const x = dice.both();
    skin.low(x);
    stick.low(x);
    return Math.tanh((Math.sin(TAU * a) * fade(t, 0.32) + Math.sin(TAU * b) * 0.4 * fade(t, 0.14) + skin.band * 0.9 * fade(t, 0.035) + stick.band * 0.28 * fade(t, 0.008)) * 1.3) * 0.85 * rise(i, 16);
  });
};
/** A foot on a wooden floor. */
export const stomp: Drum = (dice) => {
  let a = 0;
  const wood = new Svf(210, 1.1);
  const room = new Svf(700, 0.6);
  return make(0.7, (t, i) => {
    a += (72 * (1 + 0.7 * fade(t, 0.02))) / RATE;
    const x = dice.both();
    wood.low(x);
    room.low(x);
    return Math.tanh((Math.sin(TAU * a) * fade(t, 0.09) + wood.band * 1.4 * fade(t, 0.03) + room.band * 0.3 * fade(t, 0.05)) * 1.4) * 0.8 * rise(i, 12);
  });
};
