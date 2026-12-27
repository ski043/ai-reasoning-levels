// Chords and written phrases, shared by the three pieces.

import { noteToMidi } from './dsp';

export interface Chord {
  name: string;
  /** Pitch class of the root, 0 = C. */
  root: number;
  /** Semitones above the root that make up the chord. */
  tones: number[];
  /** Colour tones a melody may lean on. */
  tensions: number[];
  /** Rootless piano voicing. */
  voicing: number[];
}

const QUALITIES: Record<string, { tones: number[]; tensions: number[]; voicing: number[] }> = {
  '': { tones: [0, 4, 7], tensions: [9, 2], voicing: [0, 4, 7] },
  '6': { tones: [0, 4, 7, 9], tensions: [2, 11], voicing: [4, 7, 9, 2] },
  'maj7': { tones: [0, 4, 7, 11], tensions: [2, 9, 6], voicing: [4, 7, 11, 2] },
  '7': { tones: [0, 4, 7, 10], tensions: [2, 9], voicing: [4, 10, 2, 9] },
  'm7': { tones: [0, 3, 7, 10], tensions: [2, 5], voicing: [3, 7, 10, 2] },
  'm6': { tones: [0, 3, 7, 9], tensions: [2], voicing: [3, 7, 9, 2] },
  'dim7': { tones: [0, 3, 6, 9], tensions: [2], voicing: [0, 3, 6, 9] },
};

export function chord(name: string): Chord {
  const m = /^([A-G](?:#|b)?)(.*)$/.exec(name);
  const q = m && QUALITIES[m[2]];
  if (!m || !q) throw new Error(`bad chord ${name}`);
  return { name, root: noteToMidi(`${m[1]}4`) % 12, ...q };
}

/** The midi note with this pitch class in [low, low+12). */
export const above = (pc: number, low: number) => low + ((((pc - low) % 12) + 12) % 12);

export const voicing = (c: Chord, low = 55): number[] =>
  c.voicing.map((i) => above((c.root + i) % 12, low)).sort((a, b) => a - b);

export const isChordTone = (c: Chord, midi: number) => c.tones.includes((((midi - c.root) % 12) + 12) % 12);

export const isColourTone = (c: Chord, midi: number) => c.tensions.includes((((midi - c.root) % 12) + 12) % 12);

export interface Written {
  /** Beat within the bar. */
  beat: number;
  beats: number;
  midi: number;
}

/** "A4:1.5 C5:.5 r:1 D5:1" read left to right. */
export function phrase(text: string): { notes: Written[]; length: number } {
  const notes: Written[] = [];
  let beat = 0;
  for (const part of text.trim().split(/\s+/)) {
    const [name, len] = part.split(':');
    const beats = Number(len);
    if (!(beats > 0)) throw new Error(`bad phrase ${text}`);
    if (name !== 'r') notes.push({ beat, beats, midi: noteToMidi(name) });
    beat += beats;
  }
  return { notes, length: Math.round(beat * 1000) / 1000 };
}

export interface Segment {
  beat: number;
  beats: number;
  chord: Chord;
}

/** "F6" fills the bar, "Gm7 C7" splits it evenly, "F:3 Bb:1" is explicit. */
export function bar(text: string, length = 4): Segment[] {
  const parts = text.trim().split(/\s+/);
  let beat = 0;
  return parts.map((p) => {
    const [name, len] = p.split(':');
    const beats = len ? Number(len) : length / parts.length;
    const s = { beat, beats, chord: chord(name) };
    beat += beats;
    return s;
  });
}

export const chordAt = (segments: Segment[], beat: number): Chord => {
  let c = segments[0].chord;
  for (const s of segments) if (s.beat <= beat + 1e-6) c = s.chord;
  return c;
};
