// "The Year-Keeper's Foxtrot": an original slow swing in F, written for this
// room. A four bar piano introduction, then two 32 bar AABA choruses that loop.
//
//   chorus 1: clarinet melody, piano comping, walking bass, brushes, vibraphone
//             answering in the gaps
//   chorus 2: vibraphone takes A over clarinet guide tones, muted trumpet
//             varies A, a piano solo on the bridge, then clarinet and trumpet
//             together for the last A

import { above, bar, chordAt, isChordTone, phrase, voicing, type Chord, type Segment, type Written } from './theory';

export type BandPart = 'piano' | 'bass' | 'clar' | 'tpt' | 'vibe' | 'sweep' | 'tap' | 'ride' | 'kick';

export interface BandEvent {
  /** Seconds from the start of the piece. */
  t: number;
  /** Sounding length in seconds. */
  d: number;
  part: BandPart;
  midi: number;
  vel: number;
  /** Bar index (0 is the first introduction bar) and beat, for checking. */
  bar: number;
  beat: number;
}

export const BPM = 96;
export const BEAT = 60 / BPM;
export const SWING = 0.64;
export const BARS_INTRO = 4;
export const BARS_LOOP = 64;

// ------------------------------------------------------------------ the tune

export const INTRO_CHORDS = ['Gm7', 'C7', 'F6 D7', 'Gm7 C7'];
export const INTRO_TUNE = [
  'r:1 D5:1 F5:1 A5:1',
  'G5:1.5 E5:.5 C5:2',
  'A4:1 C5:1 D5:1 F#5:1',
  'Bb4:1 D5:1 C5:1 G4:1',
];

export const CHORDS_A1 = ['F6', 'F#dim7', 'Gm7', 'C7', 'A7', 'D7', 'G7', 'C7'];
export const CHORDS_A2 = ['F6', 'F#dim7', 'Gm7', 'C7', 'F6 D7', 'Gm7 C7', 'F6', 'Cm7 F7'];
export const CHORDS_B = ['Bbmaj7', 'Bbm6', 'Am7', 'D7', 'G7', 'G7', 'Gm7', 'C7'];
export const CHORDS_A3 = ['F6', 'F#dim7', 'Gm7', 'C7', 'A7', 'D7', 'Gm7 C7', 'F6 C7'];

export const TUNE_A1 = [
  'A4:1.5 C5:.5 D5:1 C5:1',
  'Eb5:2.5 D5:.5 C5:1',
  'Bb4:1.5 D5:.5 F5:1.5 D5:.5',
  'E5:2 r:1 G4:.5 A4:.5',
  'C#5:1.5 E5:.5 G5:1 F5:.5 E5:.5',
  'F#5:2 D5:1 A4:1',
  'B4:1 D5:.5 F5:1.5 E5:.5 D5:.5',
  'D5:1 C5:2 r:.5 G4:.5',
];
export const TUNE_A2 = [
  'A4:1.5 C5:.5 D5:1 C5:1',
  'Eb5:2.5 D5:.5 C5:1',
  'Bb4:1.5 D5:.5 F5:1.5 D5:.5',
  'E5:1.5 G5:.5 E5:1 C5:1',
  'A4:1 C5:1 D5:1 F#5:1',
  'G5:1.5 F5:.5 E5:1 Bb4:1',
  'A4:3 r:1',
  'r:2.5 C5:.5 D5:.5 Eb5:.5',
];
export const TUNE_B = [
  'F5:2.5 D5:.5 F5:1',
  'G5:1.5 F5:.5 Db5:2',
  'C5:1 E5:1 G5:1.5 E5:.5',
  'F#5:1.5 A5:.5 D5:2',
  'B4:1 D5:1 F5:1 E5:1',
  'D5:3 r:1',
  'Bb4:1 D5:1 F5:1 A5:1',
  'G5:1.5 E5:.5 C5:1 r:.5 G4:.5',
];
export const TUNE_A3 = [
  'A4:1.5 C5:.5 D5:1 C5:1',
  'Eb5:2.5 D5:.5 C5:1',
  'Bb4:1.5 D5:.5 F5:1.5 D5:.5',
  'E5:2 r:1 G4:.5 A4:.5',
  'C#5:1.5 E5:.5 G5:1 Bb5:1',
  'A5:1.5 F#5:.5 D5:1 C5:1',
  'Bb4:1 D5:1 E5:1 G5:1',
  'F5:2.5 r:1.5',
];

/** Chorus two, second A: the muted trumpet plays around the tune. */
export const TUNE_TPT = [
  'r:.5 A4:.5 C5:.5 A4:.5 D5:1.5 C5:.5',
  'Eb5:1 C5:.5 Eb5:.5 D5:1 C5:1',
  'r:.5 Bb4:.5 D5:.5 F5:.5 A5:1 G5:.5 F5:.5',
  'E5:1 G5:.5 E5:.5 C5:1 Bb4:1',
  'A4:.5 C5:.5 F5:1 E5:.5 D5:.5 F#5:1',
  'G5:1 Bb5:.5 G5:.5 E5:1 C5:1',
  'D5:.5 C5:.5 A4:2 r:1',
  'r:2 C5:.5 Eb5:.5 D5:.5 Eb5:.5',
];

/** Chorus two, bridge: the pianist takes a solo. */
export const TUNE_SOLO = [
  'D5:.5 F5:.5 A5:1.5 F5:.5 D5:1',
  'Db5:.5 F5:.5 G5:1.5 F5:.5 Db5:1',
  'C5:.5 E5:.5 G5:.5 C6:.5 A5:1 G5:1',
  'F#5:.5 A5:.5 C6:1 A5:1 F#5:1',
  'r:.5 F5:.5 E5:.5 D5:.5 B4:1 D5:1',
  'F5:.3333 E5:.3333 F5:.3334 G5:1 D5:1 r:1',
  'Bb4:.5 D5:.5 F5:.5 A5:.5 G5:1 F5:1',
  'E5:1.5 C5:.5 D5:.5 E5:.5 G4:1',
];

/** Little vibraphone replies where the tune breathes (chorus one bar: notes). */
const ANSWERS: Record<number, string> = {
  3: 'r:2 C5:.3333 E5:.3333 G5:.3334 Bb5:1',
  7: 'r:1 E5:.5 G5:.5 Bb5:1 r:1',
  11: 'r:3 C6:.5 G5:.5',
  14: 'r:1 F5:.3333 A5:.3333 C6:.3334 D6:2',
  21: 'r:3 G5:.3333 B5:.3333 D6:.3334',
  31: 'r:2.5 A5:.5 C6:.5 D6:.5',
};

// -------------------------------------------------------------- arranging

const swung = (beat: number) => {
  const whole = Math.floor(beat + 1e-6);
  const frac = beat - whole;
  return Math.abs(frac - 0.5) < 0.01 ? whole + SWING : beat;
};

class Writer {
  readonly events: BandEvent[] = [];
  constructor(private humanise: () => number) {}

  add(part: BandPart, barIndex: number, beat: number, beats: number, midi: number, vel: number, legato = 0.96): void {
    const start = swung(beat);
    const len = Math.max(0.1, swung(beat + beats) - start);
    const loose = (this.humanise() - 0.5) * (part === 'bass' || part === 'kick' ? 0.006 : 0.012);
    this.events.push({
      t: Math.max(0, (barIndex * 4 + start) * BEAT + loose),
      d: len * BEAT * legato,
      part,
      midi,
      vel: vel * (0.93 + this.humanise() * 0.12),
      bar: barIndex,
      beat,
    });
  }

  tune(part: BandPart, barIndex: number, text: string, vel: number, legato = 0.96, shift = 0): Written[] {
    const { notes } = phrase(text);
    for (const n of notes) {
      // lean a touch on the downbeats and long notes
      const accent = (n.beat % 2 === 0 ? 1.06 : 1) * (n.beats >= 2 ? 1.05 : 1);
      this.add(part, barIndex, n.beat, n.beats, n.midi + shift, vel * accent, legato);
    }
    return notes;
  }
}

/**
 * Walking bass: root on the downbeat, a smooth two-note path, then a half step
 * into the next root.
 */
export function walk(segments: { bar: number; seg: Segment }[], loopTo: number): { bar: number; beat: number; midi: number }[] {
  const out: { bar: number; beat: number; midi: number }[] = [];
  const LOW = 29; // F1
  const HIGH = 50; // D3
  // settle every root first, so each approach note aims where the line will go
  let previous = 41;
  const roots = segments.map(({ seg }) => {
    // stay close to the last root, drifting back towards the middle register
    const near = previous > 43 ? previous - 4 : previous < 35 ? previous + 4 : previous;
    let best = above(seg.chord.root, LOW + 2);
    for (let m = best; m <= HIGH - 3; m += 12) if (Math.abs(m - near) < Math.abs(best - near)) best = m;
    previous = best;
    return best;
  });
  let last = 41;
  segments.forEach(({ bar: b, seg }, i) => {
    const c = seg.chord;
    const root = roots[i];
    const target = roots[i + 1] ?? roots[loopTo];
    const third = c.tones[1];
    const fifth = c.tones[2];
    const push = (beat: number, midi: number) => {
      out.push({ bar: b, beat: seg.beat + beat, midi });
      last = midi;
    };
    push(0, root);
    if (seg.beats < 3) {
      // chromatic step from whichever side is nearer
      const approach = root > target ? target + 1 : target - 1;
      push(1, approach === root ? root + fifth - (root + fifth > HIGH ? 12 : 0) : approach);
      return;
    }
    const sixth = c.tones[3] ?? 9;
    const shapes: number[][] = [
      [2, third], [third, fifth], [fifth, third], [fifth, sixth], [12, sixth],
      [sixth - 12, fifth - 12], [-1, fifth - 12], [third, 2],
    ];
    let best: number[] = [];
    let bestCost = Infinity;
    shapes.forEach((shape, k) => {
      for (const approach of [target - 1, target + 1]) {
        const line = [root, root + shape[0], root + shape[1], approach];
        let cost = ((k + b) % 4) * 0.9; // rotate the preference from bar to bar
        for (let n = 1; n < 4; n++) {
          const leap = Math.abs(line[n] - line[n - 1]);
          cost += leap + (leap === 0 ? 30 : 0) + (leap > 7 ? 8 : 0);
          if (line[n] < LOW - 1 || line[n] > HIGH) cost += 40;
        }
        cost += Math.abs(target - approach) * 0.5;
        if (cost < bestCost) {
          bestCost = cost;
          best = line;
        }
      }
    });
    push(1, best[1]);
    push(2, best[2]);
    push(3, best[3]);
  });
  return out;
}

export interface BandScore {
  events: BandEvent[];
  /** Index of the first looping event. */
  loopFrom: number;
  introSeconds: number;
  loopSeconds: number;
  /** Chords of every bar, for tests. */
  harmony: Segment[][];
}

export function gramophoneScore(seed = 0x2027): BandScore {
  let s = seed;
  const humanise = () => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return (s >>> 8) / 16777216;
  };
  const w = new Writer(humanise);
  const chorus = [...CHORDS_A1, ...CHORDS_A2, ...CHORDS_B, ...CHORDS_A3];
  const harmony = [...INTRO_CHORDS, ...chorus, ...chorus].map((c) => bar(c));
  const I = BARS_INTRO;
  const C2 = I + 32;

  // ---- introduction: piano alone, then the rhythm section ambles in
  INTRO_TUNE.forEach((t, b) => w.tune('piano', b, t, 0.72, 0.98));
  for (let b = 0; b < I; b++) {
    for (const seg of harmony[b]) {
      for (const m of voicing(seg.chord)) w.add('piano', b, seg.beat, seg.beats * 0.9, m, 0.3);
    }
  }
  w.add('sweep', 3, 2, 1, 0, 0.35);
  w.add('sweep', 3, 3, 1, 0, 0.5);
  w.add('tap', 3, 3, 0.5, 0, 0.35);
  w.add('tap', 3, 3.5, 0.5, 0, 0.45);

  // ---- walking bass (two-feel under the piano solo)
  const segs: { bar: number; seg: Segment }[] = [];
  for (let b = 2; b < harmony.length; b++) for (const seg of harmony[b]) segs.push({ bar: b, seg });
  const loopSeg = segs.findIndex((x) => x.bar === I);
  const solo = (b: number) => b >= C2 + 16 && b < C2 + 24;
  const line = walk(segs, loopSeg);
  for (const n of line) {
    if (solo(n.bar)) continue;
    const down = n.beat % 2 === 0;
    w.add('bass', n.bar, n.beat, 1, n.midi, down ? 0.8 : 0.68, 0.92);
  }
  for (const n of line) {
    if (!solo(n.bar) || n.beat !== 0) continue;
    const c = harmony[n.bar][0].chord;
    w.add('bass', n.bar, 0, 2, n.midi, 0.75, 0.9);
    w.add('bass', n.bar, 2, 2, n.midi + c.tones[2] - (n.midi + c.tones[2] > 46 ? 12 : 0), 0.62, 0.9);
  }

  // ---- brushes
  for (let b = I; b < harmony.length; b++) {
    const quiet = solo(b) ? 0.7 : 1;
    const phraseEnd = (b - I) % 8 === 7;
    for (let k = 0; k < 4; k++) {
      w.add('sweep', b, k, 1, 0, (k % 2 ? 0.6 : 0.36) * quiet);
    }
    w.add('tap', b, 1, 0.5, 0, 0.42 * quiet);
    w.add('tap', b, 3, 0.5, 0, 0.46 * quiet);
    w.add('kick', b, 0, 1, 0, 0.5 * quiet);
    w.add('kick', b, 2, 1, 0, 0.38 * quiet);
    // cymbal comes up for the bridges and the last chorus section
    const lift = (b - I) % 32 >= 16 ? 1 : 0.6;
    for (const k of [0, 1, 1.5, 2, 3, 3.5]) w.add('ride', b, k, 0.5, 0, (k % 1 ? 0.2 : 0.3) * lift * quiet);
    if (phraseEnd) {
      w.add('tap', b, 2.6667, 0.33, 0, 0.3);
      w.add('tap', b, 3.3333, 0.33, 0, 0.36);
      w.add('tap', b, 3.6667, 0.33, 0, 0.44);
    }
  }

  // ---- piano accompaniment
  const stab = (b: number, beat: number, beats: number, vel: number) => {
    const c = chordAt(harmony[b], beat);
    voicing(c).forEach((m, k) => w.add('piano', b, beat + k * 0.012, beats, m, vel * (k === 3 ? 1 : 0.86), 1));
  };
  for (let b = I; b < harmony.length; b++) {
    const local = (b - I) % 32;
    const bridge = local >= 16 && local < 24;
    const second = b >= C2;
    if (harmony[b].length > 1) {
      for (const seg of harmony[b]) {
        stab(b, seg.beat, 0.9, 0.36);
        stab(b, seg.beat + 1, 0.45, 0.4);
      }
    } else if (solo(b)) {
      stab(b, 1, 0.45, 0.34);
      stab(b, 3, 0.45, 0.36);
    } else if (bridge && !second) {
      stab(b, 0, 2.3, 0.33);
      stab(b, 2.5, 0.4, 0.3);
    } else if (second && local < 8) {
      stab(b, 1, 0.4, 0.3);
      stab(b, 3, 0.4, 0.33);
    } else {
      const pattern = local % 4;
      if (pattern === 1) {
        stab(b, 0, 0.9, 0.38);
        stab(b, 1.5, 0.45, 0.42);
      } else if (pattern === 3) {
        stab(b, 1, 0.4, 0.38);
        stab(b, 2.5, 0.4, 0.34);
        stab(b, 3, 0.4, 0.4);
      } else {
        stab(b, 1, 0.45, 0.38);
        stab(b, 3, 0.45, 0.42);
      }
    }
  }

  // ---- chorus one: clarinet sings the tune
  const one = [...TUNE_A1, ...TUNE_A2, ...TUNE_B, ...TUNE_A3];
  one.forEach((t, b) => w.tune('clar', I + b, t, 0.82));
  for (const [b, t] of Object.entries(ANSWERS)) w.tune('vibe', I + Number(b), t, 0.42, 1.4);
  // soft bars of vibraphone colour beneath the bridge
  for (let b = 16; b < 24; b += 2) {
    const top = voicing(harmony[I + b][0].chord, 67);
    top.slice(1).forEach((m, k) => w.add('vibe', I + b, k * 0.3333, 3, m, 0.2, 1.3));
  }

  // ---- chorus two
  // A: vibraphone has the tune, decorated; clarinet holds guide tones below
  TUNE_A1.forEach((t, i) => {
    const b = C2 + i;
    const notes = w.tune('vibe', b, t, 1.05, 1.25);
    for (const n of notes) {
      if (n.beats >= 2) {
        // roll up to the long note through the chord
        const c = chordAt(harmony[b], n.beat);
        const under = c.tones.map((x) => above((c.root + x) % 12, n.midi - 12)).sort((a, z) => a - z);
        under.slice(-2).forEach((m, k) => w.add('vibe', b, n.beat + 1 + k * 0.5, 0.8, m, 0.42, 1.3));
      }
    }
  });
  let guide = 64;
  for (let i = 0; i < 8; i++) {
    for (const seg of harmony[C2 + i]) {
      const c = seg.chord;
      const options = [c.tones[1], c.tones[3] ?? c.tones[2]].map((x) => {
        let m = above((c.root + x) % 12, 57);
        if (Math.abs(m + 12 - guide) < Math.abs(m - guide) && m + 12 <= 70) m += 12;
        return m;
      });
      guide = options.sort((a, z) => Math.abs(a - guide) - Math.abs(z - guide))[0];
      w.add('clar', C2 + i, seg.beat, seg.beats, guide, 0.25, 0.99);
    }
  }
  // A: muted trumpet variation
  TUNE_TPT.forEach((t, i) => w.tune('tpt', C2 + 8 + i, t, 0.78, 0.9));
  // B: piano solo, doubled an octave up on the longer notes
  TUNE_SOLO.forEach((t, i) => {
    const b = C2 + 16 + i;
    const notes = w.tune('piano', b, t, 1.18, 1);
    for (const n of notes) if (n.beats >= 1) w.add('piano', b, n.beat + 0.01, n.beats, n.midi - 12, 0.66, 1);
  });
  // A: clarinet again, trumpet harmonising underneath, vibraphone glinting
  TUNE_A3.forEach((t, i) => {
    const b = C2 + 24 + i;
    const notes = w.tune('clar', b, t, 0.82);
    for (const n of notes) {
      const c = chordAt(harmony[b], n.beat);
      let m = n.midi - 3;
      while (m > n.midi - 10 && !isChordTone(c, m)) m--;
      w.add('tpt', b, n.beat, n.beats, m, 0.44, 0.94);
    }
    const sparkle = voicing(harmony[b][0].chord, 72);
    w.add('vibe', b, 0, 2, sparkle[sparkle.length - 1], 0.26, 1.4);
  });
  // turnaround at the very end of the loop
  const last = C2 + 31;
  w.tune('piano', last, 'r:2 C5:.3333 E5:.3333 G5:.3334 Bb5:.5 G5:.5', 0.6);

  const introSeconds = I * 4 * BEAT;
  const loopSeconds = BARS_LOOP * 4 * BEAT;
  const events = w.events;
  // humanised downbeats may fall a hair before the loop point; keep them inside
  for (const e of events) {
    if (e.bar >= I && e.t < introSeconds) e.t = introSeconds;
    if (e.bar < I && e.t >= introSeconds) e.t = introSeconds - 0.001;
  }
  events.sort((a, b) => a.t - b.t);
  const loopFrom = events.findIndex((e) => e.t >= introSeconds);
  return { events, loopFrom, introSeconds, loopSeconds, harmony };
}
