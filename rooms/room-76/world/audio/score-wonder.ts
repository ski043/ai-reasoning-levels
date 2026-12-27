// Music for the surprise: the room unwraps and the Year Whale rises. Timed in
// seconds against its 28 second flight: hush, swell at 5, a lift into B flat
// as it passes overhead, home to D major at 24.

import { noteToMidi } from './dsp';

export type WonderPart = 'pad' | 'choir' | 'lead' | 'strings' | 'harp' | 'pulse' | 'bell' | 'timp' | 'swell' | 'crash';

export interface WonderEvent {
  t: number;
  d: number;
  part: WonderPart;
  midi: number;
  vel: number;
  vowel?: 'ah' | 'oo';
}

export interface WonderChord {
  from: number;
  to: number;
  name: string;
  bass: string;
  notes: string[];
  harp: string[];
}

export const WONDER_CHORDS: WonderChord[] = [
  // held breath
  { from: 0, to: 2.6, name: 'Dsus2', bass: 'D2', notes: ['A3', 'D4', 'E4'], harp: ['A4', 'D5', 'E5', 'A5'] },
  { from: 2.6, to: 5, name: 'Gmaj7#11', bass: 'G2', notes: ['B3', 'C#4', 'F#4'], harp: ['B4', 'C#5', 'F#5', 'B5'] },
  // the rise
  { from: 5, to: 8.2, name: 'Dadd9', bass: 'D2', notes: ['A3', 'D4', 'E4', 'F#4'], harp: ['D4', 'E4', 'F#4', 'A4', 'D5', 'E5', 'F#5', 'A5'] },
  { from: 8.2, to: 11.4, name: 'Bm11', bass: 'B1', notes: ['A3', 'D4', 'E4', 'F#4'], harp: ['B3', 'D4', 'E4', 'F#4', 'A4', 'B4', 'D5', 'F#5'] },
  { from: 11.4, to: 14.6, name: 'Gmaj7#11', bass: 'G1', notes: ['B3', 'C#4', 'D4', 'F#4'], harp: ['G3', 'B3', 'C#4', 'F#4', 'G4', 'B4', 'C#5', 'F#5'] },
  { from: 14.6, to: 17.8, name: 'Asus4add9', bass: 'A1', notes: ['A3', 'B3', 'D4', 'E4'], harp: ['A3', 'B3', 'D4', 'E4', 'A4', 'B4', 'D5', 'E5'] },
  // overhead
  { from: 17.8, to: 21, name: 'Bbmaj7', bass: 'Bb1', notes: ['Bb3', 'D4', 'F4', 'A4'], harp: ['Bb3', 'D4', 'F4', 'A4', 'Bb4', 'D5', 'F5', 'A5'] },
  { from: 21, to: 24, name: 'Cadd9', bass: 'C2', notes: ['C4', 'D4', 'E4', 'G4'], harp: ['C4', 'D4', 'E4', 'G4', 'C5', 'D5', 'E5', 'G5'] },
  // home
  { from: 24, to: 28.6, name: 'Dadd9', bass: 'D2', notes: ['A3', 'D4', 'E4', 'F#4'], harp: ['D4', 'F#4', 'A4', 'D5', 'E5', 'F#5', 'A5', 'D6'] },
];

/** Slow line carried by choir and horn: [start, length, note]. */
export const WONDER_LEAD: [number, number, string][] = [
  [5, 1.6, 'A4'], [6.6, 1.6, 'D5'],
  [8.2, 3.2, 'F#5'],
  [11.4, 1.1, 'B4'], [12.5, 1, 'C#5'], [13.5, 1.1, 'D5'],
  [14.6, 2.2, 'E5'], [16.8, 1, 'D5'],
  [17.8, 2.3, 'F5'], [20.1, 0.9, 'D5'],
  [21, 2, 'G5'], [23, 1, 'E5'],
  [24, 4.6, 'F#5'],
];

export const WONDER_SECONDS = 31.5;

export function wonderScore(): WonderEvent[] {
  const out: WonderEvent[] = [];
  const add = (part: WonderPart, t: number, d: number, midi: number, vel: number, vowel?: 'ah' | 'oo') =>
    out.push({ part, t, d, midi, vel, vowel });
  // overall swell: quiet, build from 5, crest towards the arrival
  const level = (t: number) =>
    t < 5 ? 0.42 + t * 0.02 : t < 17.8 ? 0.68 + ((t - 5) / 12.8) * 0.22 : t < 24 ? 0.95 : t < 26 ? 1 : 0.8;

  for (const c of WONDER_CHORDS) {
    const dur = c.to - c.from;
    const v = level(c.from);
    const bass = noteToMidi(c.bass);
    for (const n of c.notes) add('pad', c.from, dur + 0.3, noteToMidi(n), v);
    add('pad', c.from, dur + 0.3, bass + 12, v * 0.8);
    if (c.from >= 5) {
      for (const n of c.notes) add('choir', c.from, dur + 0.15, noteToMidi(n), v * 0.62, c.from >= 17.8 ? 'ah' : 'oo');
      for (const n of c.notes.slice(1)) add('strings', c.from, dur + 0.2, noteToMidi(n) + 12, v * 0.55);
      add('strings', c.from, dur + 0.2, bass + 12, v * 0.75);
    }
    // the harp: sparse drops at first, then running arpeggios up and down
    if (c.from < 5) {
      c.harp.forEach((n, i) => add('harp', c.from + 0.35 + i * 0.52, 2, noteToMidi(n), 0.26 + i * 0.03));
    } else {
      const up = c.harp.map(noteToMidi);
      const line = [...up, ...up.slice(1, -1).reverse()];
      const step = c.from < 11.4 ? 0.2667 : c.from < 24 ? 0.2 : 0.13;
      const end = c.from >= 24 ? c.from + step * line.length * 0.75 : c.to;
      for (let i = 0, t = c.from; t < end - 0.05; i++, t += step) {
        add('harp', t, 1.6, line[i % line.length], v * (i % 4 === 0 ? 0.42 : 0.3));
      }
    }
  }
  // the deep pulse: a heartbeat that quickens
  for (let t = 0.4; t < 5; t += 1.6) add('pulse', t, 0.5, noteToMidi('D2'), 0.45);
  for (let t = 5; t < 23.8; t += t < 14.6 ? 0.8 : 0.4) {
    const c = WONDER_CHORDS.find((x) => t >= x.from && t < x.to)!;
    const strong = Math.abs(((t - 5) / 0.8) % 1) < 0.1;
    add('pulse', t, strong ? 0.42 : 0.2, noteToMidi(c.bass) + (noteToMidi(c.bass) < 33 ? 12 : 0), level(t) * (strong ? 0.66 : 0.32));
  }
  add('pulse', 24, 3.5, noteToMidi('D2'), 1);

  for (const [t, d, n] of WONDER_LEAD) add('lead', t, d, noteToMidi(n), level(t) * 0.85);

  // glints and arrivals
  [['F#6', 1.2], ['A6', 2.2], ['E6', 3.6], ['D6', 4.3]].forEach(([n, t]) => add('bell', t as number, 2, noteToMidi(n as string), 0.26));
  for (const [t, notes] of [
    [5, ['D5', 'A5', 'D6']],
    [17.8, ['D6', 'F6', 'A6']],
    [24, ['D5', 'F#5', 'A5', 'D6', 'F#6']],
  ] as [number, string[]][]) {
    notes.forEach((n, i) => add('bell', t + i * 0.09, 3, noteToMidi(n), 0.48));
  }
  ['A6', 'F#6', 'E6', 'D6', 'A5'].forEach((n, i) => add('bell', 25.4 + i * 0.55, 2.5, noteToMidi(n), 0.3 - i * 0.02));
  add('swell', 2.6, 2.4, 0, 0.3);
  add('swell', 15.5, 2.4, 0, 0.4);
  add('swell', 21.7, 2.4, 0, 0.55);
  add('timp', 5, 2, noteToMidi('D2'), 0.8);
  add('timp', 17.8, 2, noteToMidi('Bb1'), 0.75);
  for (let k = 0; k < 12; k++) add('timp', 22.6 + k * 0.115, 0.2, noteToMidi('D2'), 0.14 + k * 0.035);
  add('timp', 24, 3, noteToMidi('D2'), 1);
  add('crash', 5, 3, 0, 0.22);
  add('crash', 24, 4, 0, 0.45);
  out.sort((a, b) => a.t - b.t);
  return out;
}
