// Struck and plucked instrument notes built from decaying vibration modes.

import { Biq, TAU, addMode, addNoise, fadeEdges, mtof, normalizePeak, rng, seconds } from './dsp';
import type { Render, Rendered } from './foley';

const done = (ch: Float32Array[], sr: number, peak: number, outFade: number, attack = 0.002): Rendered => {
  normalizePeak(ch, peak);
  fadeEdges(ch, sr, attack, outFade);
  return { ch, sr };
};

/** A slightly worn upright piano: inharmonic partials, two beating strings. */
export function* pianoNote(sr: number, midi: number): Render {
  const f = mtof(midi);
  const length = Math.max(1.3, Math.min(3.2, 3.4 - (midi - 36) * 0.042));
  const d = seconds(length, sr);
  const B = 0.00028 * Math.pow(2, (midi - 60) / 18);
  const base = 1.15 * Math.pow(2, (60 - midi) / 24);
  const partials = Math.min(16, Math.floor(7200 / f));
  for (let k = 1; k <= partials; k++) {
    const hz = f * k * Math.sqrt(1 + B * k * k);
    // the hammer strikes at one eighth of the string, thinning every 8th partial
    const comb = Math.abs(Math.sin((Math.PI * k) / 8.3)) * 0.85 + 0.15;
    const a = (comb / Math.pow(k, 1.22)) * (k === 1 ? 1.25 : 1);
    const tau = base / (1 + 0.32 * (k - 1));
    addMode(d, sr, hz * 0.99965, a * 0.55, tau, 0, 0.1 * k);
    addMode(d, sr, hz * 1.00045, a * 0.45, tau * 0.8, 0, 0.4 * k);
    // prompt sound: a fast first decay on top of the singing tail
    addMode(d, sr, hz, a * 0.5, tau * 0.14, 0, 0);
    if (k % 6 === 0) yield;
  }
  const r = rng(400 + midi);
  addNoise(d, sr, r, { start: 0, amp: 0.3, tau: 0.007, filter: new Biq('bandpass', sr, Math.min(3200, f * 5), 0.8) });
  addMode(d, sr, 132, 0.09, 0.022);
  return done([d], sr, 0.8, 0.12, 0.003);
}

/** Plucked double bass with a little finger thump. */
export function* bassNote(sr: number, midi: number): Render {
  const f = mtof(midi);
  const d = seconds(1.25, sr);
  for (let k = 1; k <= 11; k++) {
    const hz = f * k * Math.sqrt(1 + 0.0001 * k * k);
    const a = k === 1 ? 1 : k === 2 ? 0.78 : 0.95 / Math.pow(k, 1.25);
    addMode(d, sr, hz, a, 0.46 / Math.pow(k, 0.55), 0, 0);
  }
  addMode(d, sr, f, 0.35, 0.12);
  const r = rng(500 + midi);
  addNoise(d, sr, r, { start: 0, amp: 0.3, tau: 0.009, filter: new Biq('lowpass', sr, 900) });
  addMode(d, sr, 104, 0.18, 0.03);
  return done([d], sr, 0.8, 0.1, 0.006);
}

export function* vibeNote(sr: number, midi: number): Render {
  const f = mtof(midi);
  const d = seconds(2.6, sr);
  addMode(d, sr, f, 1, 0.82);
  addMode(d, sr, f * 1.0016, 0.22, 0.7);
  addMode(d, sr, f * 3.99, 0.2, 0.2);
  addMode(d, sr, f * 10.6, 0.05, 0.04);
  addMode(d, sr, f * 2, 0.03, 0.3);
  const r = rng(600 + midi);
  addNoise(d, sr, r, { start: 0, amp: 0.1, tau: 0.004, filter: new Biq('bandpass', sr, Math.min(6000, f * 4), 1) });
  return done([d], sr, 0.75, 0.4, 0.002);
}

export function* harpNote(sr: number, midi: number): Render {
  const f = mtof(midi);
  const d = seconds(2.4, sr);
  const partials = Math.min(10, Math.floor(8000 / f));
  for (let k = 1; k <= partials; k++) {
    const a = Math.abs(Math.sin(k * 0.9)) / Math.pow(k, 1.5) + (k === 1 ? 0.4 : 0);
    addMode(d, sr, f * k * (1 + 0.00004 * k * k), a, 0.75 / Math.pow(k, 0.75));
  }
  const r = rng(700 + midi);
  addNoise(d, sr, r, { start: 0, amp: 0.09, tau: 0.003, filter: new Biq('bandpass', sr, 2600, 0.8) });
  return done([d], sr, 0.75, 0.5, 0.003);
}

/** Handbell / celesta: strike tone with the bright inharmonic sheen above it. */
export function* chimeNote(sr: number, midi: number): Render {
  const f = mtof(midi);
  const d = seconds(3.4, sr);
  addMode(d, sr, f, 1, 1.05);
  addMode(d, sr, f * 1.0021, 0.35, 0.95, 0, 1.3);
  addMode(d, sr, f * 0.5, 0.1, 1.2);
  addMode(d, sr, f * 2.0, 0.22, 0.55);
  addMode(d, sr, f * 3.01, 0.22, 0.34);
  addMode(d, sr, f * 4.17, 0.11, 0.18);
  addMode(d, sr, f * 5.43, 0.06, 0.1);
  const r = rng(800 + midi);
  addNoise(d, sr, r, { start: 0, amp: 0.14, tau: 0.0025, filter: new Biq('highpass', sr, 3500) });
  return done([d], sr, 0.7, 0.6, 0.001);
}

export function* timpaniNote(sr: number, midi: number): Render {
  const f = mtof(midi);
  const d = seconds(2.6, sr);
  let ph = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr;
    ph += (TAU * f * (1 + 0.035 * Math.exp(-t / 0.08))) / sr;
    d[i] = Math.sin(ph) * Math.exp(-t / 0.75);
  }
  addMode(d, sr, f * 1.5, 0.5, 0.5);
  addMode(d, sr, f * 1.98, 0.32, 0.34);
  addMode(d, sr, f * 2.44, 0.18, 0.22);
  addMode(d, sr, f * 2.9, 0.1, 0.15);
  const r = rng(900 + midi);
  addNoise(d, sr, r, { start: 0, amp: 0.55, tau: 0.02, filter: new Biq('lowpass', sr, 700) });
  return done([d], sr, 0.85, 0.4, 0.003);
}
