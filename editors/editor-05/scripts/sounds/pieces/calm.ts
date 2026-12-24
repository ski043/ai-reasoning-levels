import { HATS, KICKS, rim, shaker, snap, triangleOpen } from '../drums.ts';
import { BODY, CELLO, GLASS, NYLON, PAD, SOFT_LEAD, STEEL, STRINGS, SUB_BASS } from '../patches.ts';
import { arpeggio, bassline, block, changes, shift, tune, voicings } from '../score.ts';
import { electricBass, flute, glockenspiel, musicBox, piano, uprightBass, vibraphone } from '../synth.ts';
import type { Song } from '../song.ts';
import { between, drums, type Piece } from './piece.ts';

const felt = piano({ felt: 0.85 });

export const CALM: Piece[] = [
  {
    id: 'music-morning-light', name: 'Morning Light', group: 'Calm', bpm: 84, bars: 29, joints: [4, 12, 20],
    song: { room: { seconds: 2.6, damp: 0.42, before: 0.02 }, echo: { beats: 0.75, again: 0.35 }, tail: 4 }, finish: { loud: -16.5, glue: 0.3 },
    write: (s) => {
      const a = 'Cadd9 | G/B | Am7 | Fmaj7 | Cadd9 | G/B | Am7 | Fmaj7 G';
      const steps = changes(`Cadd9 | G/B | Am7 | Fmaj7 | ${a} | Fmaj7 | C/E | Dm7 | G7sus4 G | Fmaj7 | C/E | Am7 G | F G | ${a} | Cadd9`);
      const v = voicings(steps, { low: 52, high: 71, count: 4 });
      s.bus({ level: -22, room: -9, eq: [['peak', 300, -2.5]] }).play(felt, arpeggio(steps.slice(0, -1), v.slice(0, -1), '0 2 1 3 2 1 3 2', { vel: 0.5, gate: 2.2 }), { loose: 9 }).play(felt, block(steps, steps.map(({ chord: c }) => [36 + c.bass, 48 + c.bass]), { vel: 0.5 }), { loose: 9 }).play(felt, [{ t: 112, d: 7, n: 64, v: 0.5 }, { t: 112, d: 7, n: 67, v: 0.45 }, { t: 112, d: 7, n: 74, v: 0.4 }], { strum: 60 });
      const first = 'g5:1.5 e5:.5 d5:1 e5:1 | d5:1.5 b4:.5 g4:2 | e5:1.5 c5:.5 b4:1 c5:1 | a4:3 _:1 | g5:1.5 e5:.5 d5:1 e5:1 | g5:1.5 d5:.5 d5:1 b4:1 | c5:1.5 e5:.5 g5!:1 e5:1 | f5:1 e5:1 d5:2';
      const second = 'a5!:1.5 g5:.5 e5:1 c5:1 | g5:3 e5:1 | f5:1.5 e5:.5 d5:1 a4:1 | c5:2 b4:1 d5:1 | a5!:1.5 g5:.5 e5:1 c5:1 | g5:2 c6:2 | b5:1.5 a5:.5 g5:1 d5:1 | a5:1 g5:1 d5:2';
      const melody = [...tune(first, { at: 16, vel: 0.72 }), ...tune(second, { at: 48, vel: 0.78 }), ...tune(`${first} | c5:3 _:1`, { at: 80, vel: 0.72 })];
      s.bus({ level: -21.5, room: -8, echo: -17 }).play(felt, melody, { gate: 1.15, loose: 10 });
      const [late, pick] = between(steps, 4, 29);
      s.bus({ level: -28, room: -10, low: 160, ride: [[16, -8], [32, 0], [112, 0]] }).play(PAD, block(late, pick(voicings(steps, { low: 57, high: 76, count: 4, tune: [...melody, ...block(steps, v)] })), { gate: 1 }));
      s.bus({ level: -27, room: -9, ride: [[48, -7], [64, 0]] }).play(STRINGS, tune('c5+a5:4 | c5+g5:4 | a4+f5:4 | c5+g5:2 b4+g5:2 | a4+c6:4 | c5+c6:4 | c5+b5:2 b4+b5:2 | a4+a5:2 b4+g5:2', { at: 48, vel: 0.6 }), { gate: 1.05 });
      s.bus({ level: -21.5, room: -26, high: 1800 }).play(uprightBass, bassline(late.slice(0, -1), '1 = = 5 1 = 8 5', { low: 31, vel: 0.7 }), { loose: 6 }).play(uprightBass, tune('c2:4', { at: 112, vel: 0.7 }));
      s.bus({ level: -27, room: -8, echo: -12 }).play(glockenspiel, shift(tune('_:3 g5:.5 c6:.5 | _:3 d6:.5 b5:.5 | _:3 e6:.5 c6:.5 | _:2 a5:.5 c6:.5 e6:1 | _:3 g5:.5 c6:.5 | _:3 d6:.5 b5:.5 | _:3 e6:.5 g6:.5 | _:4 | c6:.5 e6:.5 g6:3', { vel: 0.5 }), 80));
      s.bus({ level: -25, room: -20 }).drum(KICKS.soft, [...drums('x.......o.x.....', 12, 27), [108, 0.7]]);
      s.bus({ level: -29.5, room: -14 }).drum(rim, drums('....x.......x..o', 12, 27), { late: 6 });
      s.bus({ level: -34, room: -16, width: 1.4 }).drum(shaker(), drums('o-x-o-x-o-x-o-xo', 8, 28), { pan: 0.25, loose: 5 });
    },
  },
  {
    id: 'music-paper-boats', name: 'Paper Boats', group: 'Calm', bpm: 100, bars: 45, bar: 3, joints: [4, 12, 20, 28, 36],
    song: { room: { seconds: 2.2, damp: 0.38 }, echo: { beats: 1, again: 0.25 }, tail: 4 }, finish: { loud: -16.5, glue: 0.3 },
    write: (s) => {
      const a = 'G | D/F# | Em7 | Cadd9 | G/B | Am7 | D7sus4 | D7';
      const b = 'Cmaj7 | G/B | Am7 | Em7 | Cmaj7 | G/B | Am7 | D7';
      const steps = changes(`G | D/F# | Em7 | Cadd9 | ${a} | ${a} | ${b} | ${a} | ${b} | G`, 3);
      const v = voicings(steps, { low: 55, high: 72, count: 4 });
      const guitar = arpeggio(steps.slice(0, -1), v.slice(0, -1), '0 1 2 3 2 1', { vel: 0.62, gate: 2.4 });
      s.bus({ level: -20.5, room: -13, eq: BODY, width: 1.2 }).play(NYLON, guitar, { loose: 8 }).play(NYLON, steps.map(({ t, chord: c }) => ({ t, d: 2.6, n: (c.bass < 4 ? 48 : 36) + c.bass, v: 0.85 })), { loose: 7 }).play(NYLON, [55, 59, 62, 67, 71].map((n) => ({ t: 132, d: 3, n, v: 0.6 })), { strum: 45 });
      const first = 'b4:2 d5:1 | a4:2 d5:1 | g4:2 b4:1 | e5:1.5 d5:.5 c5:1 | d5:2 b4:1 | c5:1 b4:1 a4:1 | g4:1 a4:1 c5:1 | a4:3';
      const again = 'b4:2 d5:1 | a4:2 f#5:1 | g5:2 b4:1 | e5:1.5 d5:.5 c5:1 | d5:2 g5:1 | e5:1 d5:1 c5:1 | c5:1 b4:1 a4:1 | c5:3';
      const second = 'e5:2 g5:1 | d5:2 b4:1 | c5:1 d5:1 e5:1 | b4:3 | e5:2 g5:1 | b5!:1.5 a5:.5 g5:1 | e5:1 d5:1 c5:1 | a4:2 d5:1';
      s.bus({ level: -21.5, room: -7, echo: -20 }).play(flute({ air: 0.7 }), [...tune(first, { at: 12, bar: 3 }), ...tune(second, { at: 60, bar: 3, vel: 0.85 }), ...tune(again, { at: 84, bar: 3, vel: 0.85 })], { gate: 0.98, loose: 10 });
      s.bus({ level: -25, room: -8, echo: -14 }).play(musicBox, [...tune(again, { at: 36, bar: 3, vel: 0.6, up: 12 }), ...tune(second, { at: 108, bar: 3, vel: 0.6, up: 12 }), ...tune('g5:.5 b5:.5 d6:.5 g6:1.5', { at: 132, bar: 3, vel: 0.5 })], { loose: 10 });
      const [low, pick] = between(steps, 12, 45, 3);
      s.bus({ level: -25, room: -9, ride: [[36, -8], [48, 0], [132, 0]] }).play(CELLO, low.map(({ t, d, chord: c }) => ({ t, d, n: 48 + c.bass - (c.bass > 7 ? 12 : 0), v: 0.7 }))).play(CELLO, block(low, pick(voicings(steps, { low: 55, high: 72, count: 2, tune: block(steps, v) })), { vel: 0.5, gate: 1 }));
      s.bus({ level: -33, room: -14 }).drum(shaker({ bright: 5800, length: 0.07 }), drums('x..-o-..o-..', 20, 44, 3), { loose: 6, pan: -0.2 });
      s.bus({ level: -34, room: -8 }).drum(triangleOpen, [[60, 0.5], [84, 0.5], [108, 0.5], [132, 0.5]]);
    },
  },
  {
    id: 'music-deep-focus', name: 'Deep Focus', group: 'Calm', bpm: 60, bars: 25, joints: [8, 16, 24],
    song: { room: { seconds: 5.5, size: 1.5, damp: 0.5, before: 0.04 }, echo: { beats: 1.5, again: 0.5, bright: 2200 }, tail: 6 }, finish: { loud: -18, fade: 3 },
    write: (s) => {
      const a = 'Dmaj9 | Dmaj9 | Bm9 | Bm9 | Gmaj9 | Gmaj9 | A9sus4 | A9sus4';
      const steps = changes(`${a} | ${a} | ${a} | Dmaj9`);
      const v = voicings(steps, { low: 54, high: 74, count: 4 });
      const long = steps.filter((_, i) => i % 2 === 0).map((x) => ({ ...x, d: x.d * 2 }));
      const held = v.filter((_, i) => i % 2 === 0);
      s.bus({ level: -21, room: -6, low: 110, width: 1.2 }).play(PAD, block(long, held, { vel: 0.6, gate: 1 }));
      s.bus({ level: -25, room: -5, echo: -12, ride: [[0, -10], [32, 0]] }).play(GLASS, block(long, voicings(long, { low: 68, high: 86, count: 3, tune: block(long, held) }), { vel: 0.5, gate: 0.9 }));
      s.bus({ level: -24, high: 400, ride: [[0, -6], [16, 0]] }).play(SUB_BASS, long.map(({ t, d, chord: c }) => ({ t, d: d * 0.95, n: 24 + c.bass + (c.bass < 7 ? 12 : 0), v: 0.7 })));
      const motif = 'f#5:1.5 a5:2.5 | _:2 e5:2 | d5:1.5 f#5:2.5 | _:1 c#5:1 a4:2 | b4:1.5 d5:2.5 | _:2 f#5:2 | e5:1.5 b4:2.5 | _:4';
      const other = 'a5:1.5 c#6:2.5 | _:2 b5:1 f#5:1 | d5:1.5 a5:2.5 | _:2 f#5:1 e5:1 | d5:1.5 b5:2.5 | _:2 a5:2 | g5:1.5 e5:2.5 | _:2 d5:2';
      s.bus({ level: -23, room: -3, echo: -8 }).play(felt, [...tune(motif, { at: 0, vel: 0.5 }), ...tune(other, { at: 32, vel: 0.55 }), ...tune(motif, { at: 64, vel: 0.5 }), ...tune('f#5:4', { at: 96, vel: 0.4 })], { gate: 2.5, loose: 25 });
      s.bus({ level: -31, room: -4, echo: -6 }).play(vibraphone, arpeggio(long.slice(4, 8), held.slice(4, 8), '. 3 . . 2+ . . 1+ . . . 2 . . 3+ .', { step: 0.5, vel: 0.4 }), { loose: 20 });
    },
  },
  {
    id: 'music-kitchen-window', name: 'Kitchen Window', group: 'Calm', bpm: 92, bars: 34, joints: [2, 10, 18, 26],
    song: { swing: 0.55, room: { seconds: 1.4, damp: 0.4 }, echo: { beats: 0.75, again: 0.3 }, tail: 3.5 }, finish: { loud: -16, glue: 0.4 },
    write: (s) => {
      const a = 'Emaj7 | C#m7 | Amaj7 | B9sus4 | Emaj7 | G#m7 C#m7 | Amaj7 | B9sus4';
      const b = 'Amaj7 | G#m7 | F#m7 | B9sus4 | Amaj7 | G#m7 C#m7 | F#m7 | B9sus4';
      const steps = changes(`Emaj7 | Amaj7 | ${a} | ${b} | ${a} | Amaj7 | B9sus4 | Amaj7 | B9sus4 | Amaj7 | B9sus4 | Emaj7 | Emaj7`);
      const v = voicings(steps, { low: 52, high: 69, count: 4 });
      const last = 33 * 4;
      const strum = (bus: ReturnType<Song['bus']>, up: number) => bus.play(STEEL, block(steps.slice(0, -1), v.slice(0, -1), { rhythm: 'x...o.x...x.o.x.', vel: 0.55, gate: 2.6 }), { strum: 11, loose: 7, up }).play(STEEL, block(steps.slice(-1), v.slice(-1), { vel: 0.55 }), { strum: 40, up });
      strum(s.bus({ level: -24, pan: -0.55, room: -16, low: 140, eq: BODY }), 0);
      strum(s.bus({ level: -25.5, pan: 0.6, room: -16, low: 200, eq: BODY }), 0);
      s.bus({ level: -21, room: -30, high: 2600 }).play(electricBass, bassline(steps.slice(2, -1), '1 = = 1 = 5 8 5', { low: 28, vel: 0.72 })).play(electricBass, [{ t: last, d: 4, n: 28, v: 0.7 }]);
      const first = 'g#5:1.5 f#5:.5 e5:1 b4:1 | e5:1.5 d#5:.5 b4:2 | c#5:1 e5:1 g#5:1.5 e5:.5 | f#5:3 _:1 | g#5:1.5 f#5:.5 e5:1 g#5:1 | b5:1 g#5:1 e5:2 | c#5:1 e5:.5 f#5:.5 g#5:1 e5:1 | f#5:2 e5:2';
      const second = 'c#6!:1 b5:.5 g#5:.5 e5:2 | b5:1 g#5:1 d#5:2 | a5:1 g#5:.5 f#5:.5 c#5:2 | e5:1 f#5:1 b4:2 | c#6!:1 b5:.5 g#5:.5 e5:2 | d#6:1 b5:1 g#5:2 | a5:1 g#5:1 f#5:1 e5:1 | f#5:4';
      const bells = [...tune(first, { at: 8 }), ...tune(first, { at: 72 }), ...tune('g#5:4', { at: 128 })];
      s.bus({ level: -21.5, room: -10, echo: -15 }).play(vibraphone, bells, { loose: 9 });
      s.bus({ level: -21.5, room: -9, echo: -15 }).play(SOFT_LEAD, [...tune(second, { at: 40, vel: 0.75 }), ...tune('c#6:1 b5:.5 g#5:.5 e5:2 | f#5:4 | c#6:1 b5:.5 g#5:.5 e5:2 | f#5:4 | c#6:1 b5:.5 g#5:.5 e5:2 | f#5:1 e5:1 d#5:1 b4:1', { at: 104, vel: 0.7 })], { gate: 0.95, loose: 8 });
      s.bus({ level: -29, room: -10, low: 200 }).play(PAD, block(between(steps, 10, 34)[0], between(steps, 10, 34)[1](voicings(steps, { low: 57, high: 74, count: 4, tune: [...bells, ...tune(second, { at: 40 }), ...block(steps, v)] })), { gate: 1 }));
      s.bus({ level: -22, room: -22 }).drum(KICKS.soft, drums('x.....o.x.o.....', 2, 32));
      s.bus({ level: -25.5, room: -14 }).drum(snap, drums('....x.......x...', 2, 32), { late: 5 }).drum(rim, drums('..............o.|.......-......o.', 10, 32), { vel: 0.5 });
      s.bus({ level: -32, room: -20 }).drum(shaker(), drums('x-o-x-o-x-o-x-oo', 2, 32), { pan: 0.35, loose: 4 }).drum(HATS.pedal, drums('....o.......o...', 10, 32), { pan: -0.2 });
    },
  },
];
