// Three 30 second music beds. Each one is a whole number of bars and is rendered
// into a ring buffer (notes and reverb tails that run past the end come back at
// the start), so it loops without a seam.
import {
  SR, TAU, blockDc, dbToGain, fades, glide, hit, limit, midi, mixInto, noise, osc, peakOf, process, reverb, rmsOf, scale,
  smooth, stereo, svf, voice,
} from './generate-dsp.ts';
import type { Stereo } from './generate-dsp.ts';

const LENGTH = 30;

/** same loudness for all beds, with head room */
function master(buf: Stereo, rmsDb: number): Stereo {
  blockDc(buf, 28);
  scale(buf, dbToGain(rmsDb) / Math.max(1e-6, rmsOf(buf)));
  limit(buf, dbToGain(-2));
  if (peakOf(buf) > dbToGain(-2)) scale(buf, dbToGain(-2) / peakOf(buf));
  fades(buf, 0.0015, 0.0015);
  return buf;
}

// ---------------------------------------------------------------- drums

function kick(out: Stereo, at: number, gain: number, punch = 1): void {
  const body = osc(0.02);
  const rnd = noise(71), tick = svf();
  voice(out, at, 0.45, 0, gain, (t) => {
    const f = 48 + 95 * Math.exp(-t / 0.028);
    return Math.tanh(1.7 * body.sine(f) * hit(t, 0.0015, 0.13 * punch)) + tick.lp(rnd(), 3500) * hit(t, 0.0005, 0.004) * 0.25;
  });
}

function snare(out: Stereo, at: number, gain: number, seed: number): void {
  for (const side of [-1, 1]) {
    const rnd = noise(seed + side), band = svf(), top = svf();
    const tone = osc();
    voice(out, at, 0.35, side * 0.45, gain * 0.6, (t) => {
      const x = rnd();
      return band.bp(x, 1900, 0.7) * hit(t, 0.001, 0.07) * 1.1 + top.hp(x, 5000) * hit(t, 0.001, 0.045) * 0.35 + tone.sine(188) * hit(t, 0.001, 0.05) * 0.45;
    });
  }
}

function clap(out: Stereo, at: number, gain: number, seed: number): void {
  for (const side of [-1, 1]) {
    const rnd = noise(seed + side * 3), band = svf(), air = svf();
    voice(out, at + (side > 0 ? 0.001 : 0), 0.3, side * 0.6, gain * 0.7, (t) => {
      const burst = t < 0.03 ? Math.exp(-(t % 0.01) / 0.003) : Math.exp(-(t - 0.03) / 0.075);
      const x = rnd();
      return (band.bp(x, 1500, 1.1) * 1.3 + air.hp(x, 6000) * 0.25) * burst;
    });
  }
}

function hat(out: Stereo, at: number, gain: number, decay: number, seed: number, pan = 0.25): void {
  const rnd = noise(seed), high = svf(), ring = svf();
  voice(out, at, decay * 5 + 0.01, pan, gain, (t) => ring.bp(high.hp(rnd(), 7200), 10500, 0.9) * hit(t, 0.0008, decay) * 1.6);
}

// ---------------------------------------------------------------- lo-fi beat

/** electric piano: a sine bent by another one, brightest at the start */
function keys(out: Stereo, at: number, note: number, length: number, gain: number, pan: number): void {
  const f = midi(note);
  let carrier = 0, mod = 0;
  const tine = osc();
  voice(out, at, length + 0.5, pan, gain, (t) => {
    // slow pitch drift like a worn tape
    const drift = 1 + 0.0022 * Math.sin(TAU * 0.6 * (at + t)) + 0.0008 * Math.sin(TAU * 5.3 * (at + t));
    carrier += (TAU * f * drift) / SR;
    mod += (TAU * f * drift) / SR;
    const index = 1.5 * Math.exp(-t / 0.25) + 0.25;
    const env = hit(t, 0.008, 1.5) * (t > length ? Math.exp(-(t - length) / 0.12) : 1);
    return (Math.sin(carrier + index * Math.sin(mod)) * 0.9 + tine.sine(f * 7.02) * 0.1 * Math.exp(-t / 0.05)) * env;
  });
}

export function lofiBeat(): Stereo {
  const beat = 60 / 80;
  const bar = beat * 4;
  const drums = stereo(LENGTH, true);
  const chords = stereo(LENGTH, true);
  const bass = stereo(LENGTH, true);
  // Fmaj7, Em7, Dm7, G7, Cmaj7 - two bars each
  const progression = [
    { root: 41, notes: [57, 60, 64, 65] },
    { root: 40, notes: [55, 59, 62, 64] },
    { root: 38, notes: [53, 57, 60, 62] },
    { root: 43, notes: [53, 55, 59, 62] },
    { root: 36, notes: [52, 55, 59, 60] },
  ];
  const human = noise(2001);
  progression.forEach((chord, c) => {
    const start = c * 2 * bar;
    const strum = (at: number, length: number, gain: number) =>
      chord.notes.forEach((n, i) => keys(chords, at + i * 0.018 + (human() + 1) * 0.004, n, length, gain * (i === 3 ? 0.85 : 1), -0.45 + i * 0.3));
    strum(start + 0.005, beat * 3.6, 0.16);
    strum(start + beat * 4.5, beat * 1.2, 0.11);
    strum(start + beat * 6, beat * 1.8, 0.13);
    for (const [at, note, length, gain] of [[0, 0, 1.4, 1], [1.75, 0, 0.5, 0.7], [2.5, 7, 1.2, 0.8], [4, 0, 1.4, 1], [5.75, 12, 0.3, 0.45], [6.5, 7, 1.3, 0.8]]) {
      const o = osc(), o2 = osc(), low = svf();
      const f = midi(chord.root + note);
      voice(bass, start + at * beat, length * beat, 0, 0.3 * gain, (t) => low.lp(o.sine(f) + o2.triangle(f) * 0.35, 420) * smooth(t / 0.012) * Math.exp(-t / 0.9));
    }
  });
  for (let b = 0; b < 10; b++) {
    const start = b * bar;
    // lazy timing: the snare drags a little, off-beats swing
    kick(drums, start, 0.62);
    kick(drums, start + beat * 2.62, 0.48);
    if (b % 2 === 1) kick(drums, start + beat * 1.75, 0.25);
    snare(drums, start + beat + 0.016, 0.34, 2100 + b);
    snare(drums, start + beat * 3 + 0.02, 0.36, 2200 + b);
    if (b % 4 === 3) snare(drums, start + beat * 3.75, 0.1, 2300 + b);
    for (let e = 0; e < 8; e++) {
      const swing = e % 2 ? 0.13 * beat : 0;
      hat(drums, start + (e * beat) / 2 + swing, (e % 2 ? 0.055 : 0.1) * (0.85 + 0.15 * (human() + 1)), e === 7 ? 0.06 : 0.022, 2400 + b * 8 + e);
    }
  }
  // a few quiet vibraphone notes in the second half
  const melody: [bar: number, at: number, note: number][] = [[4, 0.5, 76], [4, 2, 72], [5, 1, 74], [6, 0.5, 74], [6, 2.5, 71], [7, 1.5, 67], [8, 0.5, 76], [8, 2, 79], [9, 1, 74], [9, 2.5, 72]];
  for (const [b, at, note] of melody) {
    const o = osc(), o2 = osc();
    const f = midi(note);
    voice(chords, b * bar + at * beat, 1.8, 0.2, 0.075, (t) => (o.sine(f) + 0.15 * o2.sine(f * 4) * Math.exp(-t / 0.08)) * hit(t, 0.006, 0.5) * (1 + 0.3 * Math.sin(TAU * 5 * t)));
  }
  reverb(chords, { decay: 1.4, wet: 0.22, damping: 0.5 });

  const out = stereo(LENGTH, true);
  mixInto(out, chords);
  mixInto(out, bass, 0.9);
  mixInto(out, drums, 0.85);
  // record surface: hiss and a crackle now and then
  for (const [side, data] of [out.l, out.r].entries()) {
    const rnd = noise(2500 + side), pop = noise(2600), hiss = svf();
    let crack = 0;
    for (let i = 0; i < data.length; i++) {
      if (pop() > 0.99975) crack = (pop() + 1) * 0.012;
      crack *= 0.93;
      data[i] += hiss.bp(rnd(), 4500, 0.5) * 0.0045 + crack * rnd();
    }
  }
  // warm it up: soft saturation and no sharp top
  process(out, () => {
    const low = svf();
    return (x) => low.lp(Math.tanh(x * 1.15) / 1.05, 8200, 0.65);
  });
  return master(out, -18);
}

// ---------------------------------------------------------------- ambient pad

export function ambientPad(): Stereo {
  const span = LENGTH / 4;
  const pad = stereo(LENGTH, true);
  // Cadd9, Am9, Fmaj9, G6sus
  const progression = [
    [36, 55, 62, 64, 67],
    [33, 52, 59, 60, 64],
    [29, 55, 57, 60, 64],
    [31, 55, 57, 62, 64],
  ];
  progression.forEach((chord, c) => {
    const start = c * span;
    const length = span + 2.8;
    const fade = (t: number) => smooth(t / 2.8) * smooth((length - t) / 2.8);
    // root, deep and plain
    const sub = osc(), sub2 = osc();
    voice(pad, start, length, 0, 0.11, (t) => (sub.sine(midi(chord[0])) + 0.35 * sub2.sine(midi(chord[0] + 12))) * fade(t));
    chord.slice(1).forEach((note, v) => {
      for (const side of [-1, 1]) {
        const a = osc(v * 0.17 + (side + 1) * 0.21), b = osc(v * 0.31 + 0.4), low = svf();
        const f = midi(note);
        let drift = 1, cutoff = 700;
        voice(pad, start, length, side * (0.35 + v * 0.17), 0.036, (t, i) => {
          // the slow movement only needs updating every so often
          if (i % 48 === 0) {
            const at = start + t;
            drift = 1 + side * 0.0035 + 0.0012 * Math.sin(TAU * (0.13 + v * 0.02) * at + v);
            cutoff = 700 + 650 * (0.5 + 0.5 * Math.sin(TAU * (at / 15) + v * 0.8 + side));
          }
          return low.lp(a.saw(f * drift) * 0.7 + b.triangle(f * (2 - drift)) * 0.7, cutoff, 0.8) * fade(t);
        });
      }
    });
  });
  // a few glassy notes floating on top
  const bells: [at: number, note: number, pan: number][] = [[2.6, 79, -0.4], [5.4, 86, 0.3], [10.1, 84, 0.5], [13.2, 76, -0.3], [17.8, 81, -0.5], [20.6, 88, 0.2], [25.2, 83, 0.4], [28.4, 79, -0.2]];
  for (const [at, note, pan] of bells) {
    const o = osc(), o2 = osc();
    const f = midi(note);
    voice(pad, at, 4, pan, 0.028, (t) => (o.sine(f) + 0.2 * o2.sine(f * 2.76) * Math.exp(-t / 0.3)) * hit(t, 0.04, 1.1));
  }
  // air
  for (const [side, data] of [pad.l, pad.r].entries()) {
    const rnd = noise(3100 + side), band = svf();
    let swell = 0, centre = 900;
    for (let i = 0; i < data.length; i++) {
      if (i % 48 === 0) {
        swell = 0.5 - 0.5 * Math.cos(TAU * (i / SR / span) + side);
        centre = glide(900, 2600, swell);
      }
      data[i] += band.bp(rnd(), centre, 1.3) * 0.006 * (0.3 + swell);
    }
  }
  reverb(pad, { decay: 4.2, wet: 0.5, damping: 0.45, preDelay: 0.03 });
  return master(pad, -20);
}

// ---------------------------------------------------------------- upbeat pulse

export function upbeat(): Stereo {
  const beat = 60 / 128;
  const bar = beat * 4;
  const drums = stereo(LENGTH, true);
  const music = stereo(LENGTH, true);
  const plucks = stereo(LENGTH, true);
  // C, G, Am, F - one bar each, four times round
  const progression = [
    { root: 36, notes: [60, 64, 67] },
    { root: 43, notes: [59, 62, 67] },
    { root: 45, notes: [60, 64, 69] },
    { root: 41, notes: [60, 65, 69] },
  ];
  const shape = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 4, 3, 2, 1, 2];
  const lead: [at: number, note: number, length: number][] = [
    [0, 76, 1.5], [1.5, 79, 0.5], [2, 76, 1], [3, 72, 1], [4, 74, 1.5], [5.5, 71, 0.5], [6, 74, 2],
    [8, 76, 1.5], [9.5, 81, 0.5], [10, 79, 1], [11, 76, 1], [12, 77, 1.5], [13.5, 76, 0.5], [14, 72, 2],
  ];
  for (let b = 0; b < 16; b++) {
    const start = b * bar;
    const chord = progression[b % 4];
    const full = b >= 4;
    for (let q = 0; q < 4; q++) {
      kick(drums, start + q * beat, 0.6, 0.85);
      hat(drums, start + q * beat + beat / 2, 0.14, 0.045, 4000 + b * 4 + q, 0.2);
      if (b >= 8) for (const s of [0.25, 0.75]) hat(drums, start + (q + s) * beat, 0.05, 0.014, 4200 + b * 8 + q, -0.3);
      if (full && q % 2 === 1) clap(drums, start + q * beat, 0.34, 4400 + b * 4 + q);
      // bass between the kicks
      const o = osc(), o2 = osc(), low = svf();
      const f = midi(chord.root + (q === 3 && b % 2 ? 12 : 0));
      voice(music, start + q * beat + beat / 2, beat * 0.46, 0, 0.21, (t) => low.lp(o.saw(f) * 0.6 + o2.sine(f) * 0.8, 220 + 900 * Math.exp(-t / 0.06), 1.1) * smooth(t / 0.006));
    }
    // fill into the next four bars
    if (b % 4 === 3) for (let s = 0; s < 4; s++) snare(drums, start + (3 + s / 4) * beat, 0.09 + s * 0.035, 4600 + b * 4 + s);
    // chord bed
    chord.notes.forEach((note, i) => {
      for (const side of [-1, 1]) {
        const a = osc(i * 0.3 + side * 0.1), low = svf();
        const f = midi(note) * (1 + side * 0.004);
        voice(music, start, bar + 0.05, side * 0.7, 0.028, (t) => low.lp(a.saw(f), 1800) * smooth(t / 0.03) * smooth((bar + 0.05 - t) / 0.06));
      }
    });
    // arpeggio
    const ladder = [...chord.notes, chord.notes[0] + 12, chord.notes[1] + 12];
    for (let s = 0; s < 16; s++) {
      const o = osc(), o2 = osc(), low = svf();
      const f = midi(ladder[shape[s]] + 12);
      voice(plucks, start + (s * beat) / 4, 0.28, s % 2 ? 0.35 : -0.35, (s % 4 === 0 ? 0.085 : 0.06) * (b < 4 ? 0.8 : 1), (t) =>
        low.lp(o.square(f, 0.32) * 0.6 + o2.saw(f * 1.004) * 0.4, 500 + 4200 * Math.exp(-t / 0.05), 1.3) * hit(t, 0.002, 0.075),
      );
    }
  }
  // a simple tune over the second half
  for (let pass = 0; pass < 2; pass++) {
    for (const [at, note, length] of lead) {
      const o = osc(), o2 = osc(0.25);
      const f = midi(note);
      voice(plucks, 8 * bar + pass * 4 * bar + at * beat, length * beat, 0.05, 0.085, (t) => {
        const vibrato = 1 + 0.004 * Math.sin(TAU * 5.5 * t) * smooth((t - 0.15) / 0.2);
        return (o.triangle(f * vibrato) + 0.3 * o2.sine(f * 2 * vibrato)) * smooth(t / 0.012) * smooth((length * beat - t) / 0.06);
      });
    }
  }
  // echo on the plucks, three sixteenths, bouncing left and right
  const delay = Math.round(((beat * 3) / 4) * SR);
  const dryL = plucks.l.slice(), dryR = plucks.r.slice();
  for (let echo = 1; echo <= 3; echo++) {
    const g = 0.34 ** echo;
    const [a, b] = echo % 2 ? [dryR, dryL] : [dryL, dryR];
    for (let i = 0; i < plucks.length; i++) {
      const j = (i + echo * delay) % plucks.length;
      plucks.l[j] += a[i] * g;
      plucks.r[j] += b[i] * g;
    }
  }
  reverb(plucks, { decay: 1.1, wet: 0.18 });

  const out = stereo(LENGTH, true);
  mixInto(out, music);
  mixInto(out, plucks);
  // the bed ducks on every beat, which gives the pulse
  for (let i = 0; i < out.length; i++) {
    const since = (i / SR) % beat;
    const g = 1 - 0.6 * Math.exp(-since / 0.11) * smooth(since / 0.004) - 0.6 * (1 - smooth(since / 0.004));
    out.l[i] *= g;
    out.r[i] *= g;
  }
  reverb(drums, { decay: 0.5, wet: 0.08 });
  mixInto(out, drums, 0.9);
  return master(out, -16);
}

export const MUSIC: Record<string, () => Stereo> = {
  'lofi-beat': lofiBeat,
  'ambient-pad': ambientPad,
  upbeat,
};
