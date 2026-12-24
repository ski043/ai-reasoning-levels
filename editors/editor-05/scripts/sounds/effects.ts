import { RATE, stereo, type Stereo } from '../../shared/audio/dsp.ts';
import { clap, CYMBALS, HATS, highTom, kick, KICKS, rim, SNARES, stomp, taiko, tom, type Drum } from './drums.ts';
import { BRASS, fall, LEAD, NYLON, PIZZICATO, reverse, rise, STAB, STRINGS } from './patches.ts';
import { note } from './score.ts';
import { filter, reverb, sweep } from './space.ts';
import { clamp, Dice, glockenspiel, hz, kalimba, marimba, Svf, TAU, tubularBell, wave, type Voice, type Wave } from './synth.ts';

/** The sound effects that come with the editor. Each one is drawn from noise, tones and the instruments next door. */

export interface Effect {
  id: string;
  name: string;
  group: string;
  /** How loud it ends up, in LUFS. Its peaks never go above -1.5 dB. */
  loud?: number;
  make: (dice: Dice) => Stereo;
}

const blank = (seconds: number): Stereo => stereo(Math.round(seconds * RATE));
const die = (t: number, time: number): number => (t < 0 ? 0 : Math.exp(-t / time));
/** Swells from nothing to 1 at `peak` (0 to 1) and back. */
const bell = (x: number, peak = 0.5, sharp = 1): number => (x <= 0 || x >= 1 ? 0 : Math.sin(Math.PI * (x < peak ? (0.5 * x) / peak : 0.5 + (0.5 * (x - peak)) / (1 - peak))) ** (2 * sharp));
const mix = (a: number, b: number, x: number): number => a * (b / a) ** clamp(x, 0, 1);

interface NoiseOptions { at?: number; seconds: number; freq: (x: number, t: number) => number; gain: (x: number, t: number) => number; q?: number; kind?: 'band' | 'low' | 'high'; pan?: (x: number) => number; wide?: number }

/** Filtered noise whose colour, strength and place change over its time. */
function noise(b: Stereo, dice: Dice, o: NoiseOptions): Stereo {
  const from = Math.round((o.at ?? 0) * RATE);
  const n = Math.min(b.l.length - from, Math.round(o.seconds * RATE));
  const [fl, fr] = [new Svf(), new Svf()];
  const wide = o.wide ?? 0.8;
  let g = 0;
  let pan = 0;
  for (let i = 0; i < n; i++) {
    if ((i & 15) === 0) {
      const x = i / n;
      const f = o.freq(x, i / RATE);
      fl.set(f, o.q ?? 1);
      fr.set(f * 1.03, o.q ?? 1);
      g = o.gain(x, i / RATE);
      pan = o.pan ? o.pan(x) : 0;
    }
    const a = dice.both();
    const c = a * (1 - wide) + dice.both() * wide;
    const [lowL, lowR] = [fl.low(a), fr.low(c)];
    const l = o.kind === 'low' ? lowL : o.kind === 'high' ? fl.high : fl.band;
    const r = o.kind === 'low' ? lowR : o.kind === 'high' ? fr.high : fr.band;
    b.l[from + i] += l * g * Math.min(1, 1 - pan);
    b.r[from + i] += r * g * Math.min(1, 1 + pan);
  }
  return b;
}

interface ToneOptions { at?: number; seconds: number; freq: (t: number) => number; gain: (t: number) => number; wave?: Wave; width?: number; pan?: number; drive?: number }

/** One tone with any pitch and strength over time. */
function tone(b: Stereo, o: ToneOptions): Stereo {
  const from = Math.round((o.at ?? 0) * RATE);
  const n = Math.min(b.l.length - from, Math.round(o.seconds * RATE));
  const pan = o.pan ?? 0;
  let t = 0;
  for (let i = 0; i < n; i++) {
    const dt = clamp(o.freq(i / RATE), 1, 20000) / RATE;
    let s = wave(o.wave ?? 'sine', t, dt, o.width) * o.gain(i / RATE) * Math.min(1, i / 60, (n - i) / 120);
    if (o.drive) s = Math.tanh(s * o.drive) / Math.tanh(o.drive);
    b.l[from + i] += s * Math.min(1, 1 - pan);
    b.r[from + i] += s * Math.min(1, 1 + pan);
    t += dt;
    if (t >= 1) t -= 1;
  }
  return b;
}

const play = (b: Stereo, dice: Dice, voice: Voice, at: number, name: string | number, seconds: number, vel = 0.8): Stereo => {
  voice(b, Math.round(at * RATE), hz(typeof name === 'number' ? name : note(name)), seconds, vel, dice);
  return b;
};
function hit(b: Stereo, dice: Dice, drum: Drum, at: number, gain = 1, pan = 0, speed = 1): Stereo {
  const d = drum(dice);
  const from = Math.round(at * RATE);
  const n = Math.min(b.l.length - from, Math.floor(d.l.length / speed) - 1);
  for (let i = 0; i < n; i++) {
    const k = i * speed;
    const a = Math.floor(k);
    const part = k - a;
    b.l[from + i] += (d.l[a] * (1 - part) + d.l[a + 1] * part) * gain * Math.min(1, 1 - pan);
    b.r[from + i] += (d.r[a] * (1 - part) + d.r[a + 1] * part) * gain * Math.min(1, 1 + pan);
  }
  return b;
}
const add = (b: Stereo, other: Stereo, at = 0, gain = 1): Stereo => {
  const from = Math.round(at * RATE);
  for (let i = 0; i < Math.min(other.l.length, b.l.length - from); i++) { b.l[from + i] += other.l[i] * gain; b.r[from + i] += other.r[i] * gain; }
  return b;
};
/** Puts a sound into a room. */
const room = (b: Stereo, wet: number, seconds = 1.2, size = 1, damp = 0.4): Stereo => add(b, reverb(b, { seconds, size, damp }), 0, wet);
const cut = (b: Stereo, kind: 'lowpass' | 'highpass', freq: number): Stereo => { filter(b, kind, freq); return b; };
/** Makes a sound that can run for as long as one likes: its end fades into its beginning. */
function endless(b: Stereo, over: number): Stereo {
  const k = Math.round(over * RATE);
  const n = b.l.length - k;
  const out: Stereo = { l: b.l.slice(0, n), r: b.r.slice(0, n) };
  for (let i = 0; i < k; i++) {
    const g = Math.sqrt(i / k);
    const h = Math.sqrt(1 - i / k);
    out.l[i] = b.l[i] * g + b.l[n + i] * h;
    out.r[i] = b.r[i] * g + b.r[n + i] * h;
  }
  return out;
}
/** A slow random curve between 0 and 1. */
function wander(dice: Dice, seconds: number, step: number): (t: number) => number {
  const points = Array.from({ length: Math.ceil(seconds / step) + 3 }, () => dice.next());
  return (t) => {
    const k = Math.min(points.length - 2, Math.floor(t / step));
    const x = t / step - k;
    const s = x * x * (3 - 2 * x);
    return points[k] * (1 - s) + points[k + 1] * s;
  };
}
const key = (b: Stereo, dice: Dice, at: number, loud: number): void => {
  noise(b, dice, { at, seconds: 0.03, freq: () => 2300 + dice.both() * 500, q: 1.6, gain: (_, t) => loud * die(t, 0.004) });
  tone(b, { at, seconds: 0.03, freq: () => 190 + dice.both() * 3, gain: (t) => loud * 0.3 * die(t, 0.008) });
  noise(b, dice, { at: at + 0.055 + dice.next() * 0.02, seconds: 0.02, freq: () => 3100, q: 1.4, gain: (_, t) => loud * 0.35 * die(t, 0.003) });
};
const click = (b: Stereo, dice: Dice, at: number, freq: number, gain = 1): Stereo => {
  noise(b, dice, { at, seconds: 0.02, freq: () => freq, q: 2.2, gain: (_, t) => gain * die(t, 0.0022), wide: 0.1 });
  return tone(b, { at, seconds: 0.02, freq: () => freq * 0.55, gain: (t) => gain * 0.45 * die(t, 0.003) });
};

export const EFFECTS: Effect[] = [
  // ---- whooshes ---------------------------------------------------------------------
  { id: 'fx-whoosh-soft', name: 'Soft whoosh', group: 'Whooshes', make: (d) => noise(noise(blank(0.75), d, { seconds: 0.7, freq: (x) => mix(260, 1500, bell(x, 0.55)), q: 0.9, gain: (x) => bell(x, 0.55, 1.2), pan: (x) => (x - 0.5) * 1.1 }), d, { seconds: 0.7, freq: (x) => mix(120, 420, bell(x, 0.5)), gain: (x) => 0.7 * bell(x, 0.5) }) },
  { id: 'fx-whoosh-fast', name: 'Fast whoosh', group: 'Whooshes', make: (d) => noise(noise(blank(0.42), d, { seconds: 0.38, freq: (x) => mix(500, 4800, bell(x, 0.6)), q: 0.9, gain: (x) => bell(x, 0.62, 1.6), pan: (x) => (x - 0.5) * 1.4 }), d, { seconds: 0.4, freq: (x) => mix(150, 700, bell(x, 0.6)), gain: (x) => 0.6 * bell(x, 0.6, 1.5) }) },
  { id: 'fx-whoosh-deep', name: 'Deep whoosh', group: 'Whooshes', make: (d) => room(tone(noise(blank(2), d, { seconds: 1.2, freq: (x) => mix(80, 620, bell(x, 0.55)), q: 0.8, kind: 'low', gain: (x) => 1.3 * bell(x, 0.55, 1.1), pan: (x) => (x - 0.5) * 0.8 }), { seconds: 1.2, freq: (t) => 46 + 22 * bell(t / 1.2, 0.55), gain: (t) => 0.5 * bell(t / 1.2, 0.55) }), 0.35, 1.3) },
  { id: 'fx-swish', name: 'Swish', group: 'Whooshes', make: (d) => noise(blank(0.26), d, { seconds: 0.24, freq: (x) => mix(2200, 8500, bell(x, 0.45)), q: 1.1, gain: (x) => bell(x, 0.45, 1.5), pan: (x) => (0.5 - x) * 1.2 }) },
  { id: 'fx-whoosh-pass', name: 'Something passes by', group: 'Whooshes', make: (d) => room(noise(tone(tone(blank(2.4), { seconds: 2, freq: (t) => 210 - 65 / (1 + Math.exp(-(t - 1) * 9)), wave: 'saw', gain: (t) => 0.16 * bell(t / 2, 0.5, 2.4) }), { seconds: 2, freq: (t) => 318 - 99 / (1 + Math.exp(-(t - 1) * 9)), wave: 'saw', gain: (t) => 0.1 * bell(t / 2, 0.5, 2.4) }), d, { seconds: 2, freq: (x) => mix(300, 3200, bell(x, 0.5, 2)), q: 0.7, gain: (x) => bell(x, 0.5, 2.6), pan: (x) => Math.tanh((x - 0.5) * 7) * 0.8 }), 0.25, 1) },
  { id: 'fx-whoosh-double', name: 'Double swoosh', group: 'Whooshes', make: (d) => { const b = blank(0.8); for (const [at, dir] of [[0, 1], [0.26, -1]]) noise(b, d, { at, seconds: 0.4, freq: (x) => mix(400, 3400, bell(x, 0.55)), q: 0.9, gain: (x) => bell(x, 0.55, 1.6), pan: (x) => dir * (x - 0.5) * 1.5 }); return b; } },

  // ---- hits ---------------------------------------------------------------------------
  { id: 'fx-boom', name: 'Deep boom', group: 'Hits', loud: -14, make: (d) => room(add(tone(hit(blank(4.5), d, taiko(46), 0, 1), { seconds: 3, freq: (t) => 34 + 46 * die(t, 0.18), gain: (t) => 0.9 * die(t, 0.75), drive: 1.6 }), fall(2.6, d, 2400, 120), 0, 0.35), 0.5, 3.4, 1.5, 0.55) },
  { id: 'fx-big-hit', name: 'Trailer hit', group: 'Hits', loud: -13, make: (d) => { const b = blank(4); hit(b, d, taiko(52), 0, 1); hit(b, d, taiko(88), 0.004, 0.6); hit(b, d, CYMBALS.crash, 0, 0.35); for (const n of ['c2', 'g2', 'c3', 'eb3', 'g3', 'c4']) play(b, d, BRASS, 0, n, 0.5, 0.5); add(b, fall(1.8, d), 0, 0.2); return room(b, 0.55, 2.8, 1.4); } },
  { id: 'fx-sub-drop', name: 'Sub drop', group: 'Hits', loud: -15, make: () => tone(tone(blank(2.4), { seconds: 2.3, freq: (t) => 27 + 95 * die(t, 0.55), gain: (t) => 0.95 * die(t - 0.4, 0.7) || 0.95, drive: 1.5 }), { seconds: 2.3, freq: (t) => 54 + 190 * die(t, 0.55), gain: (t) => 0.16 * die(t, 0.6) }) },
  { id: 'fx-metal-hit', name: 'Metal hit', group: 'Hits', make: (d) => { const b = blank(4.5); play(b, d, tubularBell, 0, 'c#3', 4, 0.9); play(b, d, tubularBell, 0, 'g3', 4, 0.6); play(b, d, tubularBell, 0.002, 'd4', 3, 0.35); hit(b, d, taiko(70), 0, 0.5); noise(b, d, { seconds: 0.2, freq: () => 3800, q: 0.8, gain: (_, t) => 0.7 * die(t, 0.02) }); return room(b, 0.45, 3, 1.3, 0.3); } },
  { id: 'fx-thud', name: 'Thud', group: 'Hits', make: (d) => cut(room(hit(hit(blank(0.9), d, stomp, 0, 1), d, KICKS.soft, 0, 0.5), 0.16, 0.5), 'lowpass', 1800) },
  { id: 'fx-punch', name: 'Punch', group: 'Hits', make: (d) => room(noise(hit(blank(0.5), d, kick({ low: 62, high: 260, drop: 0.018, ring: 0.06, click: 0.4, drive: 3 }), 0, 1), d, { seconds: 0.12, freq: (x) => mix(2600, 500, x), q: 0.7, gain: (_, t) => 1.4 * die(t, 0.022) }), 0.12, 0.35) },
  { id: 'fx-slam', name: 'Door slam', group: 'Hits', make: (d) => { const b = blank(1.8); hit(b, d, stomp, 0, 1); hit(b, d, tom, 0.002, 0.5); noise(b, d, { seconds: 0.25, freq: () => 420, q: 0.6, gain: (_, t) => 1.6 * die(t, 0.035) }); click(b, d, 0.05, 1500, 0.3); return room(b, 0.5, 1.5, 1.2, 0.55); } },

  // ---- interface ----------------------------------------------------------------------
  { id: 'fx-click', name: 'Click', group: 'Clicks and pops', make: (d) => click(click(blank(0.12), d, 0, 2900), d, 0.055, 2200, 0.5) },
  { id: 'fx-tap', name: 'Soft tap', group: 'Clicks and pops', make: (d) => click(tone(blank(0.14), { seconds: 0.12, freq: (t) => 380 + 220 * die(t, 0.008), gain: (t) => die(t, 0.018) }), d, 0, 1300, 0.35) },
  { id: 'fx-pop', name: 'Pop', group: 'Clicks and pops', make: (d) => click(tone(blank(0.16), { seconds: 0.14, freq: (t) => 330 + 900 * Math.min(1, t / 0.045), gain: (t) => Math.min(1, t / 0.006) * die(t - 0.02, 0.018) || Math.min(1, t / 0.006) }), d, 0.001, 1900, 0.15) },
  { id: 'fx-pop-deep', name: 'Deep pop', group: 'Clicks and pops', make: () => tone(blank(0.22), { seconds: 0.2, freq: (t) => 130 + 420 * Math.min(1, t / 0.06), gain: (t) => (t < 0.03 ? Math.min(1, t / 0.008) : die(t - 0.03, 0.028)) }) },
  { id: 'fx-bubbles', name: 'Bubbles', group: 'Clicks and pops', make: (d) => { const b = blank(1.5); let at = 0; for (let i = 0; i < 13; i++) { const f = d.range(260, 900); tone(b, { at, seconds: 0.14, freq: (t) => f * (1 + 1.5 * (t / 0.09) ** 1.4), gain: (t) => d.range(0.7, 0.72) * bell(t / 0.12, 0.35), pan: d.both() * 0.6 }); at += d.range(0.035, 0.16); } return room(b, 0.15, 0.5); } },
  { id: 'fx-blip', name: 'Blip', group: 'Clicks and pops', make: () => tone(tone(blank(0.2), { seconds: 0.06, freq: () => 880, gain: () => 0.6, wave: 'triangle' }), { at: 0.06, seconds: 0.1, freq: () => 1318, gain: (t) => 0.7 * die(t, 0.05), wave: 'triangle' }) },
  { id: 'fx-toggle', name: 'Switch', group: 'Clicks and pops', make: (d) => click(click(tone(blank(0.2), { seconds: 0.05, freq: () => 240, gain: (t) => 0.6 * die(t, 0.01) }), d, 0, 2100), d, 0.07, 3300, 0.7) },
  { id: 'fx-typing', name: 'Typing', group: 'Clicks and pops', loud: -22, make: (d) => { const b = blank(4); let at = 0.02; while (at < 3.8) { key(b, d, at, d.range(0.5, 1)); at += d.next() < 0.12 ? d.range(0.22, 0.42) : d.range(0.07, 0.16); } return room(b, 0.1, 0.35); } },
  { id: 'fx-notify', name: 'Notification', group: 'Clicks and pops', make: (d) => { const b = blank(1.6); play(b, d, kalimba, 0, 'a5', 1, 0.8); play(b, d, glockenspiel, 0, 'a5', 1, 0.35); play(b, d, kalimba, 0.13, 'd6', 1.2, 0.9); play(b, d, glockenspiel, 0.13, 'd6', 1.2, 0.4); return room(b, 0.2, 0.9); } },
  { id: 'fx-message', name: 'Message sent', group: 'Clicks and pops', make: (d) => tone(noise(blank(0.4), d, { seconds: 0.24, freq: (x) => mix(700, 5200, x), q: 1.4, gain: (x) => 0.5 * bell(x, 0.7), pan: (x) => x * 0.6 }), { at: 0.16, seconds: 0.16, freq: (t) => 620 + 900 * Math.min(1, t / 0.05), gain: (t) => 0.8 * bell(t / 0.13, 0.4) }) },
  { id: 'fx-success', name: 'Success', group: 'Clicks and pops', make: (d) => { const b = blank(2.2); ['c5', 'e5', 'g5', 'c6'].forEach((n, i) => { play(b, d, marimba, i * 0.085, n, 1, 0.8); play(b, d, glockenspiel, i * 0.085, n, 1.4, 0.3 + i * 0.08); }); return room(b, 0.25, 1.2); } },
  { id: 'fx-error', name: 'Error', group: 'Clicks and pops', make: () => { const b = blank(0.55); for (const at of [0, 0.2]) { tone(b, { at, seconds: 0.14, freq: () => 196, wave: 'square', width: 0.4, gain: () => 0.35 }); tone(b, { at, seconds: 0.14, freq: () => 207.6, wave: 'square', width: 0.4, gain: () => 0.3 }); } return cut(b, 'lowpass', 2600); } },

  // ---- bells --------------------------------------------------------------------------
  { id: 'fx-ding', name: 'Ding', group: 'Bells and magic', make: (d) => room(play(play(blank(2.6), d, glockenspiel, 0, 'e6', 2.4, 0.9), d, tubularBell, 0, 'e5', 2, 0.12), 0.25, 1.6) },
  { id: 'fx-service-bell', name: 'Reception bell', group: 'Bells and magic', make: (d) => { const b = blank(2.2); for (const [f, g, r] of [[2093, 1, 0.55], [2110, 0.5, 0.5], [5650, 0.4, 0.22], [9900, 0.2, 0.09]]) tone(b, { seconds: 2.1, freq: () => f, gain: (t) => 0.5 * g * die(t, r) }); return click(b, d, 0, 4200, 0.5); } },
  { id: 'fx-chimes', name: 'Wind chimes', group: 'Bells and magic', loud: -20, make: (d) => { const b = blank(5); const notes = ['c6', 'd6', 'e6', 'g6', 'a6', 'c7', 'd7', 'e7']; for (let i = 0; i < 26; i++) play(b, d, glockenspiel, 0.02 + 3 * d.next() ** 1.3, notes[Math.floor(d.next() * notes.length)], 2.5, d.range(0.15, 0.5)); return room(b, 0.45, 2.6, 1.2, 0.25); } },
  { id: 'fx-sparkle', name: 'Sparkle', group: 'Bells and magic', make: (d) => { const b = blank(2); const scale = [84, 86, 88, 91, 93, 96, 98, 100, 103, 105]; for (let i = 0; i < 18; i++) play(b, d, glockenspiel, i * 0.036 + d.next() * 0.012, scale[Math.min(9, Math.floor(i * 0.55 + d.next() * 2))], 0.5, d.range(0.3, 0.7)); return room(b, 0.4, 1.8, 1, 0.2); } },
  { id: 'fx-magic', name: 'Magic', group: 'Bells and magic', make: (d) => { const b = blank(3.2); const scale = [0, 2, 4, 6, 7, 9, 11]; for (let i = 0; i < 22; i++) play(b, d, NYLON, i * 0.042, 60 + 12 * Math.floor(i / 7) + scale[i % 7], 1.4, 0.35 + i * 0.015); for (let i = 0; i < 12; i++) play(b, d, glockenspiel, 0.85 + i * 0.07 + d.next() * 0.04, 96 + scale[Math.floor(d.next() * 7)], 1, d.range(0.15, 0.4)); noise(b, d, { seconds: 1.6, freq: (x) => mix(2000, 11000, x), q: 2, gain: (x) => 0.14 * bell(x, 0.7) }); return room(b, 0.45, 2.2, 1.2, 0.25); } },
  { id: 'fx-reveal', name: 'Reveal', group: 'Bells and magic', make: (d) => { const b = blank(4); for (const [n, at] of [['d3', 0], ['a3', 0], ['d4', 0.02], ['f#4', 0.04], ['a4', 0.06], ['d5', 0.08]] as const) play(b, d, STRINGS, 0.35 + at, n, 1.8, 0.4); add(b, reverse(CYMBALS.splash(d)), 0, 0.5); for (const [i, n] of ['a5', 'd6', 'f#6', 'a6'].entries()) play(b, d, glockenspiel, 0.95 + i * 0.05, n, 2, 0.45); return room(b, 0.4, 2.4, 1.2); } },

  // ---- risers -------------------------------------------------------------------------
  { id: 'fx-riser', name: 'Riser, 4 seconds', group: 'Risers and drops', make: (d) => { const b = rise(4, d, 250, 9000); for (const [f, p] of [[110, -0.4], [110.7, 0.4], [165, 0]]) tone(b, { seconds: 4, freq: (t) => f * 2 ** ((t / 4) ** 1.6 * 2.6), wave: 'saw', gain: (t) => 0.11 * (t / 4) ** 1.8 * (0.65 + 0.35 * Math.sin(TAU * (2 + t * t * 1.1) * t)), pan: p }); return room(b, 0.2, 1); } },
  { id: 'fx-riser-short', name: 'Riser, 1.5 seconds', group: 'Risers and drops', make: (d) => { const b = rise(1.5, d, 400, 10000); tone(b, { seconds: 1.5, freq: (t) => 220 * 2 ** ((t / 1.5) ** 1.5 * 2), wave: 'saw', gain: (t) => 0.12 * (t / 1.5) ** 1.6 }); return b; } },
  { id: 'fx-reverse-cymbal', name: 'Reverse cymbal', group: 'Risers and drops', make: (d) => { const b = reverse(CYMBALS.crash(d)); const from = Math.round(b.l.length - 2.2 * RATE); return { l: b.l.slice(from), r: b.r.slice(from) }; } },
  { id: 'fx-tension', name: 'Tension', group: 'Risers and drops', loud: -19, make: (d) => { const b = blank(6.5); for (const [n, at] of [[60, 0], [61, 0.7], [66, 1.4], [67, 2.1], [72, 2.8], [73, 3.4]]) play(b, d, STRINGS, at, n, 6 - at, 0.35 + at * 0.09); tone(b, { seconds: 6, freq: () => 41, gain: (t) => 0.3 * bell(t / 6, 0.8) }); return room(b, 0.4, 2.5, 1.3); } },
  { id: 'fx-power-down', name: 'Power down', group: 'Risers and drops', make: () => { const b = blank(1.7); for (const [f, p] of [[440, -0.3], [443, 0.3], [220, 0]]) tone(b, { seconds: 1.6, freq: (t) => f * 2 ** (-((t / 1.6) ** 0.8) * 4), wave: 'saw', gain: (t) => 0.3 * (1 - t / 1.6) ** 0.7, pan: p }); sweep(b, [[0, 6000], [1.6, 160]]); return b; } },
  { id: 'fx-tape-stop', name: 'Tape stop', group: 'Risers and drops', make: (d) => { const b = blank(1.1); const chords = [57, 60, 64, 69]; for (const n of chords) tone(b, { seconds: 1, freq: (t) => hz(n) * Math.max(0.01, 1 - t) ** 1.4, wave: 'saw', gain: (t) => 0.18 * Math.min(1, (1 - t) * 3) }); noise(b, d, { seconds: 1, freq: (x) => mix(5000, 120, x), gain: (x) => 0.12 * (1 - x) }); return cut(b, 'lowpass', 3800); } },

  // ---- glitches -----------------------------------------------------------------------
  { id: 'fx-glitch', name: 'Glitch', group: 'Glitches and tape', make: (d) => { const b = blank(0.75); let at = 0; while (at < 0.66) { const len = d.range(0.012, 0.06); const f = d.range(90, 4200); if (d.next() < 0.55) tone(b, { at, seconds: len, freq: (t) => f * (1 + (Math.floor(t * 400) % 3) * 0.7), wave: 'square', width: d.range(0.1, 0.5), gain: () => 0.4, pan: d.both() * 0.7 }); else if (d.next() < 0.8) noise(b, d, { at, seconds: len, freq: () => f + 900, q: 2, gain: (_, t) => (Math.floor(t * 700) % 2 ? 0.9 : 0.1), pan: () => (f % 2) - 1 }); at += len + (d.next() < 0.3 ? d.range(0.01, 0.05) : 0); } return b; } },
  { id: 'fx-static', name: 'Radio static', group: 'Glitches and tape', loud: -20, make: (d) => { const w = wander(d, 2, 0.05); return cut(tone(noise(blank(1.5), d, { seconds: 1.4, freq: (_, t) => 1400 + 2600 * w(t), q: 0.8, gain: (x, t) => Math.min(1, x * 20, (1 - x) * 12) * (0.4 + 0.8 * w(t + 0.2)), wide: 0.2 }), { seconds: 1.4, freq: (t) => 900 + 700 * w(t), gain: (t) => 0.1 * w(t) }), 'highpass', 400); } },
  { id: 'fx-rewind', name: 'Rewind', group: 'Glitches and tape', make: (d) => { const b = blank(1.4); const w = wander(d, 2, 0.06); for (const k of [1, 1.51, 2.27]) tone(b, { seconds: 1.3, freq: (t) => k * (500 + 1900 * (t / 1.3) + 500 * w(t * 1.3)), wave: 'triangle', gain: (t) => 0.22 * (0.5 + 0.5 * Math.sin(TAU * 19 * t)) * Math.min(1, t * 9, (1.3 - t) * 9) }); return noise(b, d, { seconds: 1.3, freq: (x) => mix(1500, 6000, x), gain: (x) => 0.25 * bell(x) }); } },
  { id: 'fx-scratch', name: 'Record scratch', group: 'Glitches and tape', make: (d) => { const b = blank(0.75); for (const [at, len, up] of [[0, 0.13, 1], [0.15, 0.1, 0], [0.27, 0.34, 1]]) { noise(b, d, { at, seconds: len, freq: (x) => (up ? mix(500, 3800, bell(x, 0.35)) : mix(3000, 600, x)), q: 3, gain: (x) => 1.4 * bell(x, 0.35) }); tone(b, { at, seconds: len, freq: (t) => (up ? 180 + 700 * bell(t / len, 0.35) : 800 - 500 * (t / len)), wave: 'saw', gain: (t) => 0.25 * bell(t / len, 0.35) }); } return cut(b, 'highpass', 150); } },

  // ---- camera -------------------------------------------------------------------------
  { id: 'fx-shutter', name: 'Camera shutter', group: 'Camera', make: (d) => { const b = blank(0.35); click(b, d, 0, 2600, 1); noise(b, d, { at: 0.004, seconds: 0.05, freq: () => 4200, q: 0.8, gain: (_, t) => 0.6 * die(t, 0.012) }); click(b, d, 0.075, 1900, 0.8); noise(b, d, { at: 0.08, seconds: 0.08, freq: () => 3000, q: 0.8, gain: (_, t) => 0.45 * die(t, 0.018) }); tone(b, { at: 0.075, seconds: 0.05, freq: () => 150, gain: (t) => 0.5 * die(t, 0.012) }); return room(b, 0.1, 0.4); } },
  { id: 'fx-focus', name: 'Focus beeps', group: 'Camera', make: () => tone(tone(blank(0.32), { seconds: 0.055, freq: () => 2730, gain: () => 0.5 }), { at: 0.11, seconds: 0.055, freq: () => 2730, gain: () => 0.5 }) },
  { id: 'fx-countdown', name: 'Countdown', group: 'Camera', make: (d) => { const b = blank(4); for (let i = 0; i < 3; i++) tone(b, { at: i, seconds: 0.13, freq: () => 880, gain: (t) => 0.6 * die(t - 0.08, 0.02) || 0.6 }); tone(b, { at: 3, seconds: 0.7, freq: () => 1760, gain: (t) => 0.6 * (t < 0.5 ? 1 : die(t - 0.5, 0.05)) }); return room(b, 0.05 * (0.9 + d.next() * 0.1), 0.4); } },
  { id: 'fx-projector', name: 'Film projector', group: 'Camera', loud: -26, make: (d) => { const b = blank(6.2); for (let i = 0; i < 6.2 * 24; i++) { const at = i / 24; click(b, d, at, 1500 + d.both() * 120, 0.5); click(b, d, at + 0.018, 2500 + d.both() * 200, 0.22); } noise(b, d, { seconds: 6.2, freq: () => 700, q: 0.6, gain: (_, t) => 0.09 * (1 + 0.35 * Math.sin(TAU * 24 * t)) }); tone(b, { seconds: 6.2, freq: () => 98, wave: 'triangle', gain: () => 0.06 }); return endless(b, 0.2); } },

  // ---- nature -------------------------------------------------------------------------
  { id: 'fx-rain', name: 'Rain', group: 'Nature', loud: -26, make: (d) => { const b = blank(13); noise(b, d, { seconds: 13, freq: () => 5200, q: 0.5, gain: () => 0.3, wide: 1 }); noise(b, d, { seconds: 13, freq: () => 900, q: 0.5, gain: () => 0.12, wide: 1 }); for (let i = 0; i < 2600; i++) { const f = d.range(1400, 6500); const g = 0.05 + 0.3 * d.next() ** 4; noise(b, d, { at: d.next() * 12.9, seconds: 0.02, freq: () => f, q: 4, gain: (_, t) => g * die(t, 0.003), pan: () => (f % 7) / 3.5 - 1 }); } return endless(b, 1); } },
  { id: 'fx-wind', name: 'Wind', group: 'Nature', loud: -24, make: (d) => { const b = blank(14); const [u, v] = [wander(d, 14, 1.3), wander(d, 14, 0.9)]; noise(b, d, { seconds: 14, freq: (_, t) => 220 + 620 * u(t), q: 1.8, gain: (_, t) => 0.35 + 0.9 * u(t), wide: 0.7 }); noise(b, d, { seconds: 14, freq: (_, t) => 700 + 900 * v(t), q: 5, gain: (_, t) => 0.35 * v(t) ** 2, wide: 0.5 }); return endless(b, 2); } },
  { id: 'fx-waves', name: 'Sea waves', group: 'Nature', loud: -24, make: (d) => { const b = blank(17); for (const [at, len, p] of [[-2, 9, -0.3], [5.5, 9.5, 0.3], [13, 9, -0.2]]) { const from = Math.max(0, at); noise(b, d, { at: from, seconds: Math.min(17 - from, len + Math.min(0, at)), freq: (_, t) => { const x = (t + from - at) / len; return mix(280, 3400, bell(x, 0.42)); }, q: 0.5, kind: 'low', gain: (_, t) => 0.9 * bell((t + from - at) / len, 0.42, 1.3), pan: () => p, wide: 1 }); } noise(b, d, { seconds: 17, freq: () => 420, q: 0.5, kind: 'low', gain: () => 0.16, wide: 1 }); return endless(b, 2); } },
  { id: 'fx-fire', name: 'Camp fire', group: 'Nature', loud: -26, make: (d) => { const b = blank(11); const u = wander(d, 11, 0.4); noise(b, d, { seconds: 11, freq: () => 300, q: 0.6, kind: 'low', gain: (_, t) => 0.35 + 0.3 * u(t), wide: 0.8 }); noise(b, d, { seconds: 11, freq: () => 3200, q: 0.6, gain: (_, t) => 0.05 + 0.04 * u(t), wide: 1 }); for (let i = 0; i < 260; i++) { const f = d.range(900, 5200); const g = 0.1 + 0.9 * d.next() ** 5; noise(b, d, { at: d.next() * 10.9, seconds: 0.03, freq: () => f, q: 2, gain: (_, t) => g * die(t, 0.003 + g * 0.004), pan: () => (f % 5) / 5 - 0.5 }); } return endless(b, 1); } },
  { id: 'fx-thunder', name: 'Thunder', group: 'Nature', loud: -17, make: (d) => { const b = blank(7); const u = wander(d, 8, 0.16); noise(b, d, { seconds: 0.7, freq: (x) => mix(5000, 500, x), q: 0.6, gain: (_, t) => 0.9 * die(t, 0.09) * (0.4 + u(t * 5)) }); noise(b, d, { seconds: 6.6, freq: (x) => mix(420, 70, x), q: 0.6, kind: 'low', gain: (x, t) => 2.6 * Math.min(1, t * 5) * (1 - x) ** 1.6 * (0.25 + u(t)), wide: 0.6 }); return room(b, 0.6, 3.5, 1.7, 0.6); } },
  { id: 'fx-crickets', name: 'Crickets', group: 'Nature', loud: -30, make: (d) => { const b = blank(9); for (const [f, period, p, g, off] of [[4300, 0.92, -0.6, 1, 0], [4720, 1.13, 0.5, 0.7, 0.3], [3900, 1.37, 0.1, 0.4, 0.7]]) for (let at = off; at < 8.6; at += period + d.both() * 0.05) for (let k = 0; k < 3; k++) tone(b, { at: at + k * 0.075, seconds: 0.05, freq: () => f, gain: (t) => 0.3 * g * bell(t / 0.05) * (0.6 + 0.4 * Math.sin(TAU * 130 * t)), pan: p }); noise(b, d, { seconds: 9, freq: () => 2600, q: 0.5, gain: () => 0.012, wide: 1 }); return room(b, 0.2, 1.2); } },
  { id: 'fx-birds', name: 'Birds', group: 'Nature', loud: -24, make: (d) => { const b = blank(9); let at = 0.2; while (at < 8) { const base = d.range(2600, 4400); const p = d.both() * 0.8; const g = d.range(0.2, 0.7); const count = 2 + Math.floor(d.next() * 5); const bend = d.range(-0.35, 0.5); for (let k = 0; k < count && at < 8.6; k++) { const len = d.range(0.05, 0.13); tone(b, { at, seconds: len, freq: (t) => base * (1 + bend * (t / len) + 0.06 * Math.sin(TAU * 32 * t)), gain: (t) => g * bell(t / len, 0.35), pan: p }); at += len + d.range(0.02, 0.07); } at += d.range(0.15, 0.8); } noise(b, d, { seconds: 9, freq: () => 900, q: 0.4, gain: () => 0.02, wide: 1 }); return room(b, 0.35, 1.6, 1.2); } },

  // ---- people and comedy -----------------------------------------------------------------
  { id: 'fx-applause', name: 'Applause', group: 'People and comedy', loud: -19, make: (d) => { const b = blank(6.5); const hands = Array.from({ length: 6 }, () => clap({ bright: d.range(900, 2200), ring: d.range(0.012, 0.03) })(d)); for (let i = 0; i < 90; i++) { const h = hands[i % 6]; const speed = d.range(0.17, 0.3); const p = d.both() * 0.9; const g = d.range(0.1, 0.45); const start = d.next() * 0.5; const stop = d.range(3.6, 6); const rate = d.range(0.75, 1.35); for (let at = start; at < stop; at += speed + d.both() * 0.03) { const from = Math.round(at * RATE); const fade = clamp((stop - at) / 1.2, 0.15, 1); for (let k = 0; k * rate < 2400 && from + k < b.l.length; k++) { const s = h.l[Math.floor(k * rate)] * g * fade; b.l[from + k] += s * Math.min(1, 1 - p); b.r[from + k] += s * Math.min(1, 1 + p); } } } return room(b, 0.3, 1.2, 1.2); } },
  { id: 'fx-heartbeat', name: 'Heartbeat', group: 'People and comedy', make: (d) => { const b = blank(4.4); for (let at = 0.05; at < 4; at += 0.88) { hit(b, d, KICKS.soft, at, 1, 0, 0.75); hit(b, d, KICKS.soft, at + 0.27, 0.65, 0, 0.85); } return cut(room(b, 0.2, 0.6), 'lowpass', 260); } },
  { id: 'fx-boing', name: 'Boing', group: 'People and comedy', make: () => { const b = blank(1.1); for (const k of [1, 2.02, 3.03]) tone(b, { seconds: 1, freq: (t) => k * (170 + 60 * t) * (1 + 0.28 * die(t, 0.35) * Math.sin(TAU * (11 + 9 * t) * t)), wave: 'triangle', gain: (t) => (0.6 / k) * die(t, 0.28) }); return b; } },
  { id: 'fx-slide-up', name: 'Slide whistle up', group: 'People and comedy', make: (d) => noise(tone(blank(0.95), { seconds: 0.85, freq: (t) => (520 + 1250 * (t / 0.85) ** 1.3) * (1 + 0.012 * Math.sin(TAU * 7 * t)), gain: (t) => 0.6 * Math.min(1, t * 25, (0.85 - t) * 12) }), d, { seconds: 0.85, freq: (x) => 520 + 1250 * x ** 1.3, q: 8, gain: (x) => 0.3 * Math.min(1, (1 - x) * 8) }) },
  { id: 'fx-slide-down', name: 'Slide whistle down', group: 'People and comedy', make: (d) => noise(tone(blank(1.1), { seconds: 1, freq: (t) => (1750 - 1250 * t ** 0.8) * (1 + 0.012 * Math.sin(TAU * 7 * t)), gain: (t) => 0.6 * Math.min(1, t * 25, (1 - t) * 10) }), d, { seconds: 1, freq: (x) => 1750 - 1250 * x ** 0.8, q: 8, gain: (x) => 0.3 * Math.min(1, (1 - x) * 8) }) },
  { id: 'fx-sad-trombone', name: 'Sad trombone', group: 'People and comedy', make: () => { const b = blank(3.2); const fl = new Svf(); for (const [at, n, len] of [[0, 58, 0.42], [0.46, 57, 0.42], [0.92, 56, 0.42], [1.38, 55, 1.5]]) tone(b, { at, seconds: len, freq: (t) => hz(n) * (1 - 0.03 * die(t, 0.05)) * (len > 1 ? 1 + 0.022 * Math.sin(TAU * 5.5 * t) - 0.05 * (t / len) ** 3 : 1), wave: 'saw', gain: (t) => 0.5 * Math.min(1, t * 30, (len - t) * 12) }); for (let i = 0; i < b.l.length; i++) { const t = i / RATE; if ((i & 15) === 0) { const local = t < 1.38 ? (t % 0.46) / 0.42 : (t - 1.38) * 1.1; fl.set(420 + 1100 * bell(clamp(local, 0, 1), 0.4), 2.6); } b.l[i] = fl.low(b.l[i]); b.r[i] = b.l[i]; } return room(b, 0.2, 0.9); } },
  { id: 'fx-rimshot', name: 'Ba-dum-tss', group: 'People and comedy', make: (d) => { const b = blank(2.2); hit(b, d, highTom, 0, 0.8, -0.2); hit(b, d, tom, 0.15, 1, 0.2); hit(b, d, SNARES.acoustic, 0.36, 0.6); hit(b, d, KICKS.tight, 0.36, 0.7); hit(b, d, CYMBALS.splash, 0.36, 0.9); hit(b, d, HATS.open, 0.36, 0.4); return room(b, 0.25, 0.9); } },
  { id: 'fx-drum-roll', name: 'Drum roll', group: 'People and comedy', make: (d) => { const b = blank(5); const s = Array.from({ length: 5 }, () => SNARES.acoustic(d)); let at = 0; let i = 0; while (at < 3.2) { const x = at / 3.2; add(b, s[i++ % 5], at, (0.16 + 0.5 * x ** 1.6) * d.range(0.85, 1.1)); at += 0.044 + d.both() * 0.004; } add(b, s[0], 3.3, 1); hit(b, d, KICKS.tight, 3.3, 1); hit(b, d, CYMBALS.crash, 3.3, 0.9); return room(b, 0.25, 1); } },
  { id: 'fx-air-horn', name: 'Air horn', group: 'People and comedy', make: () => { const b = blank(1.7); for (const [at, len] of [[0, 0.14], [0.2, 0.14], [0.4, 1]]) for (const [f, p] of [[466, -0.3], [587, 0.3], [470, 0.2], [698, -0.1]]) tone(b, { at, seconds: len, freq: (t) => f * (1 - 0.06 * die(t, 0.025)) * (1 - 0.05 * clamp((t - len + 0.12) / 0.12, 0, 1)), wave: 'saw', gain: (t) => 0.26 * Math.min(1, t * 60, (len - t) * 25), pan: p, drive: 2 }); return room(cut(b, 'lowpass', 4500), 0.22, 0.9); } },
  { id: 'fx-gasp', name: 'Dramatic sting', group: 'People and comedy', make: (d) => { const b = blank(3.2); for (const [at, notes, len] of [[0, [48, 54, 60, 66], 0.24], [0.34, [47, 53, 59, 65, 71], 1.4]] as const) for (const n of notes) { play(b, d, BRASS, at, n, len, 0.6); play(b, d, STRINGS, at, n + 12, len, 0.4); } hit(b, d, taiko(60), 0, 0.5); hit(b, d, taiko(52), 0.34, 0.9); return room(b, 0.35, 1.8, 1.2); } },

  // ---- games --------------------------------------------------------------------------
  { id: 'fx-coin', name: 'Coin', group: 'Games', make: () => tone(tone(blank(0.65), { seconds: 0.075, freq: () => 988, wave: 'square', gain: () => 0.35 }), { at: 0.075, seconds: 0.5, freq: () => 1319, wave: 'square', gain: (t) => 0.35 * die(t, 0.16) }) },
  { id: 'fx-jump', name: 'Jump', group: 'Games', make: () => tone(blank(0.32), { seconds: 0.28, freq: (t) => 190 + 560 * (t / 0.28) ** 0.8, wave: 'square', width: 0.3, gain: (t) => 0.4 * (1 - t / 0.28) }) },
  { id: 'fx-laser', name: 'Laser', group: 'Games', make: () => tone(tone(blank(0.4), { seconds: 0.36, freq: (t) => 160 + 2400 * die(t, 0.07), wave: 'saw', gain: (t) => 0.45 * die(t, 0.12) }), { seconds: 0.36, freq: (t) => 165 + 2500 * die(t, 0.075), wave: 'square', gain: (t) => 0.2 * die(t, 0.1) }) },
  { id: 'fx-power-up', name: 'Power up', group: 'Games', make: () => { const b = blank(0.95); for (let i = 0; i < 14; i++) tone(b, { at: i * 0.055, seconds: 0.055, freq: () => hz(60 + [0, 4, 7, 12, 5, 9, 12, 17, 7, 11, 14, 19, 24, 24][i]), wave: 'square', width: 0.25, gain: () => 0.35 }); return b; } },
  { id: 'fx-level-up', name: 'Level up', group: 'Games', make: (d) => { const b = blank(1.9); const line = [[0, 67], [0.1, 72], [0.2, 76], [0.3, 79], [0.45, 76], [0.55, 79]]; line.forEach(([at, n], i) => tone(b, { at, seconds: i === 5 ? 0.75 : 0.1, freq: (t) => hz(n) * (1 + (t > 0.2 ? 0.008 * Math.sin(TAU * 6 * t) : 0)), wave: 'square', gain: (t) => 0.32 * (i === 5 ? die(t, 0.4) : 1) })); for (const n of [60, 64, 67]) tone(b, { at: 0.55, seconds: 0.75, freq: () => hz(n), wave: 'square', width: 0.25, gain: (t) => 0.14 * die(t, 0.4) }); return room(b, 0.12 + 0.01 * d.next(), 0.6); } },
  { id: 'fx-game-over', name: 'Game over', group: 'Games', make: () => { const b = blank(2.1); [[0, 72, 0.2], [0.24, 67, 0.2], [0.48, 64, 0.2], [0.72, 69, 0.14], [0.88, 71, 0.14], [1.04, 69, 0.14], [1.2, 68, 0.75]].forEach(([at, n, len]) => { tone(b, { at, seconds: len, freq: (t) => hz(n) * (1 + 0.012 * Math.sin(TAU * 6 * t)), wave: 'square', gain: (t) => 0.32 * Math.min(1, (len - t) * 8) }); tone(b, { at, seconds: len, freq: () => hz(n - 24), wave: 'triangle', gain: (t) => 0.4 * Math.min(1, (len - t) * 8) }); }); return b; } },

  // ---- everyday -----------------------------------------------------------------------
  { id: 'fx-cash', name: 'Cash register', group: 'Everyday', make: (d) => { const b = blank(1.7); click(b, d, 0, 1700, 0.9); click(b, d, 0.06, 2300, 0.7); noise(b, d, { at: 0.08, seconds: 0.16, freq: () => 1500, q: 0.8, gain: (x) => 0.5 * bell(x, 0.7) }); hit(b, d, stomp, 0.23, 0.35); for (const [f, g, r] of [[2637, 1, 0.4], [2650, 0.5, 0.35], [5274, 0.5, 0.25], [7900, 0.25, 0.14]]) tone(b, { at: 0.24, seconds: 1.4, freq: () => f, gain: (t) => 0.45 * g * die(t, r) }); for (let i = 0; i < 9; i++) noise(b, d, { at: 0.28 + i * 0.035 + d.next() * 0.02, seconds: 0.05, freq: () => d.range(5000, 9000), q: 7, gain: (_, t) => 0.7 * die(t, 0.012) }); return room(b, 0.12, 0.6); } },
  { id: 'fx-clock', name: 'Ticking clock', group: 'Everyday', loud: -28, make: (d) => { const b = blank(8); for (let i = 0; i < 8; i++) { click(b, d, i + 0.002, i % 2 ? 2300 : 2700, 0.8); hit(b, d, rim, i + 0.002, i % 2 ? 0.2 : 0.28); } return room(b, 0.12, 0.6); } },
  { id: 'fx-stopwatch', name: 'Stopwatch', group: 'Everyday', loud: -26, make: (d) => { const b = blank(5); for (let i = 0; i < 25; i++) click(b, d, i * 0.2 + 0.002, i % 5 === 0 ? 4200 : 3700, i % 5 === 0 ? 0.8 : 0.55); return b; } },
  { id: 'fx-knock', name: 'Knock on a door', group: 'Everyday', make: (d) => { const b = blank(1.4); for (const [at, g] of [[0, 0.8], [0.19, 0.75], [0.38, 1]]) { tone(b, { at, seconds: 0.2, freq: (t) => 175 + 50 * die(t, 0.008), gain: (t) => 0.8 * g * die(t, 0.03) }); tone(b, { at, seconds: 0.12, freq: () => 460, gain: (t) => 0.35 * g * die(t, 0.016) }); noise(b, d, { at, seconds: 0.06, freq: () => 1400, q: 0.9, gain: (_, t) => 0.8 * g * die(t, 0.007) }); } return room(b, 0.3, 0.8, 0.9, 0.55); } },
  { id: 'fx-page', name: 'Page turn', group: 'Everyday', make: (d) => { const w = wander(d, 1, 0.018); return noise(noise(blank(0.7), d, { seconds: 0.55, freq: (x) => mix(2400, 5200, bell(x, 0.6)), q: 0.7, gain: (x, t) => bell(x, 0.55) * (0.25 + 0.9 * w(t)), pan: (x) => 0.6 - x * 1.2 }), d, { at: 0.44, seconds: 0.14, freq: () => 1500, q: 0.8, gain: (_, t) => 0.8 * die(t, 0.022), pan: () => -0.4 }); } },
  { id: 'fx-phone', name: 'Old telephone', group: 'Everyday', make: () => { const b = blank(3.4); for (const start of [0, 0.5]) for (const [f, g] of [[1180, 1], [1480, 0.8], [2950, 0.5], [3710, 0.4]]) tone(b, { at: start, seconds: start ? 1.6 : 0.38, freq: () => f, gain: (t) => 0.2 * g * (0.25 + 0.75 * Math.abs(Math.sin(Math.PI * 21 * t))) * (t < (start ? 0.55 : 0.36) ? 1 : die(t - 0.55, 0.22)) }); return room(b, 0.15, 0.7); } },
  { id: 'fx-zip', name: 'Zip', group: 'Everyday', make: (d) => { const b = blank(0.55); let at = 0; for (let i = 0; i < 70 && at < 0.5; i++) { const x = at / 0.5; click(b, d, at, 2200 + 2600 * x, 0.3 + 0.5 * bell(x, 0.6)); at += 0.0085 - 0.004 * x; } return b; } },
  { id: 'fx-guitar', name: 'Guitar chord', group: 'Everyday', make: (d) => { const b = blank(4); [40, 47, 52, 56, 59, 64].forEach((n, i) => play(b, d, NYLON, i * 0.028, n, 3.6, 0.75)); return room(b, 0.25, 1.2); } },
  { id: 'fx-pluck-up', name: 'Little steps up', group: 'People and comedy', make: (d) => { const b = blank(1.3); [60, 62, 64, 65, 67, 69, 71, 72].forEach((n, i) => play(b, d, PIZZICATO, i * 0.1, n, 0.3, 0.6 + i * 0.04)); return room(b, 0.2, 0.8); } },
  { id: 'fx-fanfare', name: 'Fanfare', group: 'People and comedy', make: (d) => { const b = blank(2.8); for (const [at, len, ...notes] of [[0, 0.13, 67, 72, 76], [0.16, 0.13, 67, 72, 76], [0.32, 0.13, 67, 72, 76], [0.48, 0.34, 72, 76, 79], [0.86, 0.13, 67, 72, 76], [1.02, 1, 72, 76, 79, 84]]) for (const n of notes) { play(b, d, STAB, at, n - 12, len, 0.5); play(b, d, LEAD, at, n, len, 0.35); } hit(b, d, tom, 1.02, 0.7); hit(b, d, CYMBALS.crash, 1.02, 0.4); return room(b, 0.3, 1.4); } },
];
