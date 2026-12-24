import { RATE, stereo, type Stereo } from '../../shared/audio/dsp.ts';
import type { BusOptions } from './song.ts';
import { Dice, string, Svf, synth } from './synth.ts';

/** Sounds that several pieces share. */

export const PAD = synth({ wave: 'saw', voices: 5, detune: 18, spread: 0.9, a: 1.1, d: 1, s: 0.9, r: 1.8, cut: 850, res: 0.6, track: 0.3, drift: 0.35, steep: true });
export const GLASS = synth({ wave: 'triangle', voices: 4, detune: 12, spread: 1, a: 0.7, d: 1.2, s: 0.8, r: 1.6, cut: 2400, track: 0.4, drift: 0.3 });
export const STRINGS = synth({ wave: 'saw', voices: 6, detune: 17, spread: 0.9, a: 0.32, d: 0.6, s: 0.9, r: 0.7, cut: 2100, res: 0.6, track: 0.5, vibrato: 8, rate: 5.4 });
export const STACCATO = synth({ wave: 'saw', voices: 5, detune: 14, spread: 0.8, a: 0.011, d: 0.18, s: 0.22, r: 0.13, cut: 1900, sweep: 0.9, fd: 0.13, track: 0.5, noise: 0.03 });
export const CELLO = synth({ wave: 'saw', voices: 3, detune: 7, spread: 0.35, a: 0.14, d: 0.5, s: 0.85, r: 0.35, cut: 1150, res: 0.8, track: 0.6, vibrato: 11, rate: 5.1 });
export const BRASS = synth({ wave: 'saw', voices: 4, detune: 11, spread: 0.6, a: 0.05, d: 0.5, s: 0.8, r: 0.22, cut: 650, sweep: 1.7, fa: 0.1, fd: 0.7, fs: 0.6, track: 0.5 });
export const STAB = synth({ wave: 'saw', voices: 4, detune: 13, spread: 0.6, a: 0.008, d: 0.2, s: 0.35, r: 0.1, cut: 900, sweep: 1.9, fa: 0.02, fd: 0.18, track: 0.5 });
export const LEAD = synth({ wave: 'saw', voices: 3, detune: 9, spread: 0.5, a: 0.012, d: 0.4, s: 0.75, r: 0.22, cut: 2700, sweep: 0.8, fd: 0.5, vibrato: 13, track: 0.6, from: -0.9, glide: 0.025 });
export const SOFT_LEAD = synth({ wave: 'triangle', voices: 2, detune: 6, spread: 0.3, a: 0.03, d: 0.4, s: 0.8, r: 0.25, cut: 2200, vibrato: 12, track: 0.5, from: -0.5, glide: 0.04 });
export const REED = synth({ wave: 'square', width: 0.5, a: 0.03, d: 0.3, s: 0.8, r: 0.09, cut: 1100, res: 0.8, track: 0.7, vibrato: 7, noise: 0.012 });
export const PLUCK = synth({ wave: 'saw', voices: 3, detune: 10, spread: 0.7, a: 0.002, d: 0.3, s: 0, r: 0.2, cut: 850, sweep: 2.5, fd: 0.16, track: 0.6 });
export const SYNTH_BASS = synth({ wave: 'saw', sub: 0.6, a: 0.003, d: 0.25, s: 0.6, r: 0.06, cut: 380, sweep: 1.9, fd: 0.14, res: 1.1, track: 0.4, drive: 1.6 });
export const ROUND_BASS = synth({ wave: 'triangle', sub: 0.35, a: 0.006, d: 0.4, s: 0.75, r: 0.07, cut: 620, sweep: 0.8, fd: 0.2, track: 0.4, drive: 1.4 });
export const SUB_BASS = synth({ wave: 'sine', a: 0.012, d: 0.6, s: 0.85, r: 0.12, cut: 3000, drive: 1.3 });
export const CHOIR = synth({ wave: 'saw', voices: 6, detune: 26, spread: 0.9, a: 0.5, d: 0.6, s: 0.9, r: 0.9, cut: 3000, vibrato: 14, rate: 4.7, track: 0.2, noise: 0.03 });
/** Turns a bright tone into an open “ah”. */
export const VOWEL: BusOptions['eq'] = [['peak', 640, 11, 3], ['peak', 1120, 9, 4], ['peak', 2700, 6, 4], ['highshelf', 3600, -14, 0.7]];

export const NYLON = string({ ring: 2.4, bright: 0.42, release: 0.22, pick: 0.2 });
export const STEEL = string({ ring: 3.2, bright: 0.74, release: 0.2, pick: 0.13 });
export const UKULELE = string({ ring: 0.95, bright: 0.5, release: 0.16, pick: 0.24 });
export const MUTED = string({ ring: 0.22, bright: 0.45, release: 0.05, pick: 0.1 });
export const PIZZICATO = string({ ring: 0.5, bright: 0.3, release: 0.2, pick: 0.3 });
export const POWER = string({ ring: 6, bright: 0.7, release: 0.06, pick: 0.09 });
export const PALM = string({ ring: 0.34, bright: 0.42, release: 0.05, pick: 0.09 });
/** A wooden box gives strings their body. */
export const BODY: BusOptions['eq'] = [['peak', 110, 4, 1.4], ['peak', 220, 3, 1.6], ['peak', 420, 1.5, 1.2], ['highshelf', 6500, -4]];
export const CABINET: BusOptions['eq'] = [['peak', 130, 4, 1], ['peak', 480, -4, 0.9], ['peak', 2400, 5, 0.9], ['highshelf', 5200, -16, 0.8]];

export const reverse = (b: Stereo): Stereo => ({ l: b.l.slice().reverse(), r: b.r.slice().reverse() });

/** Noise that climbs, for the moment before something begins. */
export function rise(seconds: number, dice: Dice, from = 300, to = 9000): Stereo {
  const b = stereo(Math.round(seconds * RATE));
  const [l, r] = [new Svf(), new Svf()];
  for (let i = 0; i < b.l.length; i++) {
    const x = i / b.l.length;
    if ((i & 31) === 0) { const f = from * (to / from) ** x; l.set(f, 1.6); r.set(f * 1.04, 1.6); }
    l.low(dice.both());
    r.low(dice.both());
    const g = x ** 2.2 * Math.min(1, (b.l.length - i) / 400);
    b.l[i] = l.band * g;
    b.r[i] = r.band * g;
  }
  return b;
}

/** The opposite: air that settles after a hit. */
export function fall(seconds: number, dice: Dice, from = 7000, to = 250): Stereo {
  const b = stereo(Math.round(seconds * RATE));
  const [l, r] = [new Svf(), new Svf()];
  for (let i = 0; i < b.l.length; i++) {
    const x = i / b.l.length;
    if ((i & 31) === 0) { const f = from * (to / from) ** Math.sqrt(x); l.set(f, 0.9); r.set(f * 1.05, 0.9); }
    const g = (1 - x) ** 2.4 * Math.min(1, i / 60);
    b.l[i] = l.low(dice.both()) * g;
    b.r[i] = r.low(dice.both()) * g;
  }
  return b;
}
