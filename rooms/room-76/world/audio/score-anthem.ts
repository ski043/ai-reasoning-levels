// Auld Lang Syne (traditional, public domain) in our own arrangement, in F.
// Bells and one quiet horn for the verse, everyone for the chorus.

import { above, bar, phrase, type Segment } from './theory';

export type AnthemPart =
  | 'bell' | 'celesta' | 'horn' | 'trumpet' | 'counter' | 'tuba' | 'strings' | 'lowstr' | 'melstr'
  | 'choirPad' | 'choir' | 'crowdM' | 'crowdW' | 'harp' | 'timp' | 'swell' | 'crash' | 'cheer' | 'sparkle';

export interface AnthemEvent {
  t: number;
  d: number;
  part: AnthemPart;
  midi: number;
  vel: number;
}

export const ANTHEM_BPM = 84;

/** The tune, bar by bar. Bar 0 is the introduction with its one-note pickup. */
export const ANTHEM_TUNE = [
  'r:3 C4:1',
  // verse
  'F4:1.5 F4:.5 F4:1 A4:1',
  'G4:1.5 F4:.5 G4:1 A4:1',
  'F4:1.5 F4:.5 A4:1 C5:1',
  'D5:3 D5:1',
  'C5:1.5 A4:.5 A4:1 F4:1',
  'G4:1.5 F4:.5 G4:1 A4:1',
  'F4:1.5 D4:.5 D4:1 C4:1',
  'F4:3 D5:1',
  // chorus
  'C5:1.5 A4:.5 A4:1 F4:1',
  'G4:1.5 F4:.5 G4:1 D5:1',
  'C5:1.5 A4:.5 A4:1 C5:1',
  'D5:3 D5:1',
  'C5:1.5 A4:.5 A4:1 F4:1',
  'G4:1.5 F4:.5 G4:1 A4:1',
  'F4:1.5 D4:.5 D4:1 C4:1',
  'F4:4',
];

export const ANTHEM_CHORDS = [
  'F',
  'F', 'C7', 'F:2 F7:2', 'Bb', 'F', 'C7', 'Bb:2 C7:2', 'F:3 Bb:1',
  'F', 'C7:3 Bb:1', 'F:2 F7:2', 'Bb', 'F:2 Dm7:2', 'Gm7:2 C7:2', 'Bb:2 C7:2', 'F',
];

/** French horns answering under the chorus. */
export const ANTHEM_COUNTER = [
  'A3:2 C4:2',
  'Bb3:2 C4:1 D4:1',
  'C4:2 Eb4:2',
  'D4:2 F4:2',
  'C4:2 D4:2',
  'D4:2 E4:2',
  'F4:2 E4:2',
  'C4:4',
];

export interface AnthemScore {
  events: AnthemEvent[];
  seconds: number;
  harmony: Segment[][];
}

export function anthemScore(): AnthemScore {
  const beat = 60 / ANTHEM_BPM;
  const bars = ANTHEM_TUNE.length;
  // time of each beat, broadening over the last two bars
  const time: number[] = [0];
  const total = bars * 4;
  for (let b = 0; b < total + 16; b++) {
    const rit = b >= total - 7 ? 1 + 0.36 * Math.min(1, (b - (total - 7)) / 5) : 1;
    time.push(time[b] + beat * rit);
  }
  const at = (b: number) => {
    const i = Math.floor(b);
    return time[i] + (time[i + 1] - time[i]) * (b - i);
  };
  const events: AnthemEvent[] = [];
  const add = (part: AnthemPart, from: number, beats: number, midi: number, vel: number, legato = 1) => {
    const t = at(from);
    events.push({ part, t, d: (at(from + beats) - t) * legato, midi, vel });
  };
  const harmony = ANTHEM_CHORDS.map((c) => bar(c));
  const tones = (seg: Segment, low: number) =>
    seg.chord.tones.map((i) => above((seg.chord.root + i) % 12, low)).sort((a, b) => a - b);

  // ---- introduction: bells and a harp sweep over a swelling chord
  [77, 81, 84, 89, 91].forEach((m, i) => add('bell', i * 0.5, 2, m, 0.5 - i * 0.02));
  [53, 57, 60, 65, 67, 69, 72, 77, 81, 84].forEach((m, i) => add('harp', 0.1 + i * 0.16, 2, m, 0.34));
  for (const m of [53, 57, 60, 67]) add('strings', 0, 4, m, 0.55);
  add('lowstr', 0, 4, 41, 0.7);
  for (const m of [60, 65, 69]) add('choirPad', 1, 3, m, 0.45);

  for (let b = 0; b < bars; b++) {
    const chorus = b >= 9;
    const start = b * 4;
    const { notes } = phrase(ANTHEM_TUNE[b]);
    for (const n of notes) {
      const from = start + n.beat;
      if (!chorus) {
        add('horn', from, n.beats, n.midi, 0.74, 0.97);
        if (b >= 1) add('celesta', from, n.beats, n.midi + 12, 0.3);
        // the second half of the verse is warmed by strings an octave up
        if (b >= 5) add('melstr', from, n.beats, n.midi + 12, 0.3, 0.98);
      } else {
        const last = b === bars - 1;
        const beats = last ? n.beats + 6 : n.beats;
        add('trumpet', from, beats, n.midi, 0.7, 0.97);
        add('melstr', from, beats, n.midi + 12, 0.62, 0.99);
        add('choir', from, beats, n.midi, 0.66, 0.98);
        add('crowdM', from, beats, n.midi - 12, 0.62, 0.95);
        add('crowdW', from, beats, n.midi, 0.42, 0.95);
        add('bell', from, n.beats, n.midi + 12, 0.24);
      }
    }
    if (b === 0) continue;

    // ---- harmony
    for (const seg of harmony[b]) {
      const from = start + seg.beat;
      const beats = seg.beats + (b === bars - 1 ? 6 : 0);
      const chordNotes = tones(seg, 53);
      for (const m of chordNotes) add('strings', from, beats, m, chorus ? 0.56 : 0.32, 1.02);
      const root = above(seg.chord.root, 36);
      add('lowstr', from, beats, root, chorus ? 0.8 : 0.55, 1);
      for (const m of tones(seg, 55).slice(0, 3)) add('choirPad', from, beats, m, chorus ? 0.42 : 0.2, 1.02);
      if (chorus) add('tuba', from, beats, above(seg.chord.root, 34), 0.5, 0.92);
    }
    // harp walks up each chord in the verse, ripples in the chorus
    for (let k = 0; k < 4; k++) {
      const seg = harmony[b].filter((s) => s.beat <= k).pop()!;
      const up = [...tones(seg, 53), ...tones(seg, 65)];
      add('harp', start + k, 1.5, up[k % up.length], chorus ? 0.26 : 0.24);
      if (chorus) add('harp', start + k + 0.5, 1, up[(k + 2) % up.length], 0.2);
    }
    // handbells mark the downbeats
    const chime = tones(harmony[b][0], 77);
    add('bell', start, 3, chime[b % chime.length], chorus ? 0.34 : 0.22);

    if (chorus) {
      const timp = above(harmony[b][0].chord.root, 36);
      add('timp', start, 2, timp > 45 ? timp - 12 : timp, b === 9 || b === bars - 1 ? 0.85 : 0.5);
      if (b % 2 === 0) add('timp', start + 2, 1, 36, 0.3);
      for (const n of phrase(ANTHEM_COUNTER[b - 9]).notes) {
        add('counter', start + n.beat, n.beats + (b === bars - 1 ? 6 : 0), n.midi, 0.5, 0.98);
      }
    }
  }

  // ---- arrivals
  const chorusAt = 9 * 4;
  const finalAt = (bars - 1) * 4;
  events.push({ part: 'swell', t: at(chorusAt) - 2.3, d: 2.4, midi: 0, vel: 0.5 });
  add('crash', chorusAt, 4, 0, 0.42);
  for (let k = 0; k < 8; k++) add('timp', chorusAt - 2 + k * 0.25, 0.25, 36, 0.16 + k * 0.045);
  events.push({ part: 'swell', t: at(finalAt) - 2.3, d: 2.4, midi: 0, vel: 0.55 });
  add('crash', finalAt, 4, 0, 0.55);
  // ---- coda: a peal, a roll, and the street roaring back
  const peal = [89, 84, 81, 77, 84, 81, 77, 72, 89, 93, 96];
  peal.forEach((m, i) => add('bell', finalAt + 0.5 + i * 0.5, 2, m, 0.36));
  for (let k = 0; k < 14; k++) add('timp', finalAt + 4 + k * 0.22, 0.25, 41, 0.1 + k * 0.025);
  add('timp', finalAt + 7.2, 2, 41, 0.8);
  add('crash', finalAt + 7.2, 3, 0, 0.45);
  for (const m of [65, 69, 72, 77, 81, 84]) add('bell', finalAt + 7.2, 3, m, 0.26);
  add('cheer', finalAt - 1, 4, 0, 0.3);
  add('cheer', finalAt + 5.5, 4, 1, 0.6);
  add('sparkle', finalAt + 7.2, 3, 0, 0.5);

  events.sort((a, b) => a.t - b.t);
  return { events, seconds: at(finalAt + 10) + 2.5, harmony };
}
