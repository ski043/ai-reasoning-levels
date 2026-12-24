import { clamp } from './synth.ts';

/** Writing music as text. All times are in beats. */

export interface Note { t: number; d: number; n: number; v: number }
export interface Chord { bass: number; root: number; tones: number[]; name: string }
export interface Step { t: number; d: number; chord: Chord }

const NAMES: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const pitch = (letter: string, sign: string | undefined): number => NAMES[letter.toLowerCase()] + (sign === '#' ? 1 : sign === 'b' ? -1 : 0);

export function note(name: string): number {
  const m = /^([a-g])([#b])?(-?\d)$/.exec(name);
  if (!m) throw new Error(`What note is "${name}"?`);
  return pitch(m[1], m[2]) + (Number(m[3]) + 1) * 12;
}

/**
 * Reads a melody: `c5:1 e5+g5:.5 _:.5 g5!:2 | …`. A rest is `_`, `!` is louder and
 * `?` softer. Without a length the last one counts. Every bar must be full.
 */
export function tune(text: string, o: { at?: number; vel?: number; bar?: number; up?: number } = {}): Note[] {
  const { at = 0, vel = 0.8, bar = 4, up = 0 } = o;
  const result: Note[] = [];
  let length = 1;
  text.trim().split('|').forEach((part, i) => {
    let t = 0;
    for (const word of part.trim().split(/\s+/).filter(Boolean)) {
      const [names, time] = word.split(':');
      if (time !== undefined) length = Number(time);
      const v = clamp(vel + (names.includes('!') ? 0.14 : 0) - (names.includes('?') ? 0.18 : 0), 0.05, 1);
      const plain = names.replace(/[!?]/g, '');
      if (plain !== '_') for (const n of plain.split('+')) result.push({ t: at + i * bar + t, d: length, n: note(n) + up, v });
      t += length;
    }
    if (Math.abs(t - bar) > 1e-6) throw new Error(`Bar ${i + 1} of "${text.slice(0, 40)}…" has ${t} beats instead of ${bar}`);
  });
  return result;
}

const QUALITY: Record<string, number[]> = {
  '': [0, 4, 7], m: [0, 3, 7], 5: [0, 7], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10],
  9: [0, 4, 7, 10, 14], maj9: [0, 4, 7, 11, 14], m9: [0, 3, 7, 10, 14], add9: [0, 4, 7, 14], madd9: [0, 3, 7, 14], 69: [0, 4, 7, 9, 14], m11: [0, 3, 7, 10, 14, 17], 13: [0, 4, 10, 14, 21],
  sus2: [0, 2, 7], sus4: [0, 5, 7], '7sus4': [0, 5, 7, 10], '9sus4': [0, 5, 7, 10, 14], dim: [0, 3, 6], dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10], aug: [0, 4, 8], '7b9': [0, 4, 7, 10, 13], '7#9': [0, 4, 10, 15], mmaj7: [0, 3, 7, 11],
};

export function chord(name: string): Chord {
  const m = /^([A-G])([#b])?([^/]*)(?:\/([A-G])([#b])?)?$/.exec(name);
  if (!m || !(m[3] in QUALITY)) throw new Error(`What chord is "${name}"?`);
  const root = (pitch(m[1], m[2]) + 12) % 12;
  return { root, bass: m[4] ? (pitch(m[4], m[5]) + 12) % 12 : root, tones: QUALITY[m[3]], name };
}

/** `C | G/B Am7 | F` – chords in one bar share it equally. */
export function changes(text: string, bar = 4, at = 0): Step[] {
  return text.trim().split('|').flatMap((part, i) => {
    const names = part.trim().split(/\s+/);
    return names.map((name, k) => ({ t: at + i * bar + (k * bar) / names.length, d: bar / names.length, chord: chord(name) }));
  });
}

/** The nearest octave of a pitch class to a note. */
export const near = (pc: number, to: number): number => pc + 12 * Math.round((to - pc) / 12);
export const above = (pc: number, low: number): number => pc + 12 * Math.ceil((low - pc) / 12);

/** Two notes a semitone apart, or that plus an octave, rub against each other. */
const rubs = (a: number, b: number): boolean => Math.abs(a - b) === 1 || Math.abs(a - b) === 13;

/** Lays out chords so that every voice moves as little as possible and nothing rubs, not even against a melody. */
export function voicings(steps: readonly Step[], o: { low: number; high: number; count?: number; root?: boolean; tune?: readonly Note[] }): number[][] {
  const middle = (o.low + o.high) / 2;
  let last: number[] | null = null;
  return steps.map(({ t, d, chord: c }) => {
    let classes = [...new Set(c.tones.map((x) => (c.root + x) % 12))];
    const count = o.count ?? classes.length;
    // The bass has the root, so rich chords can do without it, and then without the fifth.
    if (!o.root && classes.length > count) classes = classes.filter((x) => x !== c.root);
    if (classes.length > count) classes = classes.filter((x) => x !== (c.root + 7) % 12);
    classes = classes.slice(0, count);
    const sung = (o.tune ?? []).filter((n) => n.d >= 0.75 && n.t < t + d - 0.3 && n.t + n.d > t + 0.3);
    let best: number[] = [];
    let cost = Infinity;
    const judge = (notes: number[]): void => {
      const moved = last ? notes.reduce((s, n, i) => s + Math.abs(n - last![Math.min(i, last!.length - 1)]), 0) : 0;
      const place = Math.max(0, notes.at(-1)! - o.high) * 6 + Math.max(0, o.low - 2 - notes[0]) * 6 + Math.abs(notes.reduce((a, b) => a + b, 0) / notes.length - middle) * 0.8;
      let rough = notes[1] - notes[0] < 3 && notes[0] < 55 ? 5 : 0;
      notes.forEach((n, i) => {
        for (const m of notes.slice(i + 1)) if (rubs(n, m)) rough += 26;
        for (const m of sung) if (rubs(n, m.n)) rough += 5 * m.d;
      });
      if (moved + place + rough < cost) { cost = moved + place + rough; best = notes; }
    };
    for (let start = o.low - 2; start < o.low + 12; start++) {
      if (!classes.includes(start % 12)) continue;
      const order = [...classes].sort((a, b) => ((a - start + 144) % 12) - ((b - start + 144) % 12));
      const notes: number[] = [];
      for (const pc of order) notes.push(above(pc, (notes.at(-1) ?? start - 1) + 1));
      while (notes.length < count) notes.push(notes[notes.length - classes.length] + 12);
      judge(notes);
      // Open layouts: one of the inner notes an octave higher or lower.
      for (let i = 1; i < notes.length - 1; i++) for (const by of [12, -12]) judge(notes.map((n, k) => (k === i ? n + by : n)).sort((a, b) => a - b));
    }
    last = best;
    return best;
  });
}

export type Hit = readonly [t: number, v: number];

/** `X.o.x...` – loud, soft and normal hits on a grid of sixteenths. */
export function hits(text: string, o: { at?: number; step?: number; times?: number } = {}): Hit[] {
  const { at = 0, step = 0.25, times = 1 } = o;
  const cells = [...text.replace(/[\s|]/g, '')];
  const levels: Record<string, number> = { X: 1, x: 0.78, o: 0.5, '-': 0.28 };
  const result: Hit[] = [];
  for (let k = 0; k < times; k++) cells.forEach((c, i) => { if (c !== '.') result.push([at + (k * cells.length + i) * step, levels[c] ?? 0.7]); });
  return result;
}

export const shift = (notes: readonly Note[], by: number, up = 0): Note[] => notes.map((n) => ({ ...n, t: n.t + by, n: n.n + up }));
export const times = (count: number, length: number, make: (at: number, i: number) => Note[]): Note[] => Array.from({ length: count }, (_, i) => make(i * length, i)).flat();
export const span = (steps: readonly Step[]): number => steps.reduce((m, s) => Math.max(m, s.t + s.d), 0);

/** Plays the notes of each chord one after the other: `0 1 2 3 2 1`, `+` goes up an octave, `.` is a rest. */
export function arpeggio(steps: readonly Step[], voiced: readonly number[][], pattern: string, o: { step?: number; vel?: number; gate?: number; accent?: number } = {}): Note[] {
  const cells = pattern.trim().split(/\s+/);
  const { step = 0.5, vel = 0.7, gate = 1, accent = 0.12 } = o;
  return steps.flatMap(({ t, d }, k) => {
    const chordNotes = voiced[k];
    return Array.from({ length: Math.round(d / step) }, (_, i): Note[] => {
      const cell = cells[(Math.round(t / step) % cells.length + i) % cells.length];
      if (cell === '.') return [];
      const up = (cell.match(/\+/g) ?? []).length - (cell.match(/-/g) ?? []).length;
      const index = Number(cell.replace(/[+-]/g, ''));
      const n = chordNotes[index % chordNotes.length] + 12 * (up + Math.floor(index / chordNotes.length));
      return [{ t: t + i * step, d: step * gate, n, v: clamp(vel + (i % Math.round(1 / step) === 0 ? accent : 0), 0.05, 1) }];
    }).flat();
  });
}

/** Holds or repeats whole chords in a rhythm. Without one they last as long as the chord. */
export function block(steps: readonly Step[], voiced: readonly number[][], o: { rhythm?: string; step?: number; vel?: number; gate?: number } = {}): Note[] {
  const { rhythm, step = 0.25, vel = 0.7, gate = 0.95 } = o;
  if (!rhythm) return steps.flatMap(({ t, d }, k) => voiced[k].map((n) => ({ t, d: d * gate, n, v: vel })));
  const cells = [...rhythm.replace(/[\s|]/g, '')];
  const levels: Record<string, number> = { X: 1.2, x: 1, o: 0.7 };
  return steps.flatMap(({ t, d }, k) => Array.from({ length: Math.round(d / step) }, (_, i): Note[] => {
    const at = (Math.round(t / step) + i) % cells.length;
    if (cells[at] === '.' || cells[at] === '=') return [];
    // A sign `=` holds the chord longer.
    let long = 1;
    while (i + long < Math.round(d / step) && cells[(at + long) % cells.length] === '=') long++;
    return voiced[k].map((n) => ({ t: t + i * step, d: long * step * gate, n, v: clamp(vel * (levels[cells[at]] ?? 1), 0.05, 1) }));
  }).flat());
}

/** A bass line from the chords: `1` the bass note, `5` its fifth, `8` the octave, `3` the third, `.` nothing, `=` goes on. */
export function bassline(steps: readonly Step[], rhythm: string, o: { low?: number; step?: number; vel?: number; gate?: number } = {}): Note[] {
  const { low = 33, step = 0.5, vel = 0.8, gate = 0.92 } = o;
  const cells = rhythm.trim().split(/\s+/);
  return steps.flatMap(({ t, d, chord: c }) => Array.from({ length: Math.round(d / step) }, (_, i): Note[] => {
    const at = (Math.round(t / step) + i) % cells.length;
    const cell = cells[at];
    if (cell === '.' || cell === '=') return [];
    let long = 1;
    while (i + long < Math.round(d / step) && cells[(at + long) % cells.length] === '=') long++;
    const root = above(c.bass, low);
    const third = c.tones.includes(3) ? 3 : 4;
    const fifth = c.tones.includes(6) ? 6 : 7;
    const degree: Record<string, number> = { 1: 0, 3: (above((c.root + third) % 12, root) - root), 5: (above((c.root + fifth) % 12, root) - root), 8: 12, 7: (above((c.root + (c.tones.find((x) => x === 10 || x === 11) ?? 10)) % 12, root) - root), 6: 9 };
    const loud = cell.includes('!');
    return [{ t: t + i * step, d: long * step * gate, n: root + (degree[cell.replace('!', '')] ?? 0), v: clamp(vel + (loud ? 0.12 : 0), 0.05, 1) }];
  }).flat());
}
