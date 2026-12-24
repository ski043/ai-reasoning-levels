import { CYMBALS, HATS, KICKS, SNARES, bongo, clap, highConga, shaker, snap, stomp, tambourine } from '../drums.ts';
import { BODY, LEAD, MUTED, PAD, PLUCK, rise, ROUND_BASS, SOFT_LEAD, STEEL, STRINGS, UKULELE } from '../patches.ts';
import { bassline, block, changes, tune, voicings } from '../score.ts';
import { electricBass, flute, glockenspiel, marimba, piano, vibraphone } from '../synth.ts';
import { between, drums, type Piece } from './piece.ts';

const grand = piano({ felt: 0.15 });

export const UPBEAT: Piece[] = [
  {
    id: 'music-first-steps', name: 'First Steps', group: 'Upbeat', bpm: 118, bars: 41, joints: [4, 12, 20, 28, 36],
    song: { room: { seconds: 1.1, damp: 0.35 }, echo: { beats: 0.5, again: 0.2 }, tail: 2.5 }, finish: { loud: -14.5, glue: 0.5, tilt: 0.5 },
    write: (s) => {
      const a = 'D | A | Bm | G | D | A | Bm | G';
      const b = 'G | A | D | Bm | G | A | D | D';
      const steps = changes(`D | A | Bm | G | ${a} | ${a} | ${b} | ${a} | D | A | G | A | D`);
      const v = voicings(steps, { low: 60, high: 72, count: 4 });
      const uke = (level: number, pan: number, from: number) => s.bus({ level, pan, room: -17, low: 190, eq: [['peak', 420, 3, 1.2], ['highshelf', 7000, -3]] }).play(UKULELE, block(between(steps, from, 40)[0], between(steps, from, 40)[1](v), { rhythm: 'X...x.x...x.x.x.', vel: 0.7, gate: 1.6 }), { strum: 13, loose: 6 }).play(UKULELE, block(steps.slice(-1), v.slice(-1), { vel: 0.8 }), { strum: 22 });
      uke(-20.5, -0.3, 0);
      uke(-24, 0.55, 12);
      const first = 'f#5:.5 f#5:.5 a5:1 f#5:.5 e5:.5 d5:1 | e5:.5 e5:.5 e5:1 c#5:1 _:1 | d5:.5 d5:.5 f#5:1 d5:.5 c#5:.5 b4:1 | b4:.5 d5:.5 g5:1 f#5:.5 e5:.5 d5:1 | f#5:.5 f#5:.5 a5:1 b5:.5 a5:.5 f#5:1 | e5:.5 f#5:.5 e5:1 c#5:.5 e5:.5 a5:1 | b5!:1 a5:.5 f#5:.5 d5:1 f#5:1 | g5:1 f#5:.5 e5:.5 d5:2';
      const second = 'b5!:1.5 a5:.5 g5:1 b5:1 | a5:1.5 g5:.5 e5:1 c#5:1 | f#5:1 a5:1 d6:1.5 a5:.5 | b5:1.5 a5:.5 f#5:2 | b5!:1.5 a5:.5 g5:1 b5:1 | c#6:1 b5:.5 a5:.5 e5:1 a5:1 | d6:3 a5:1 | d6:2 _:2';
      s.bus({ level: -21, room: -11, echo: -18 }).play(flute({ air: 0.22, overtone: 0.06, vibrato: 16, a: 0.03 }), [...tune(first, { at: 48, up: 12, vel: 0.75 }), ...tune(first, { at: 112, up: 12, vel: 0.8 })], { gate: 0.86, loose: 7 });
      s.bus({ level: -22, room: -11, echo: -15 }).play(glockenspiel, [...tune(first, { at: 16, vel: 0.7, up: 12 }), ...tune(second, { at: 80, vel: 0.75 }), ...tune('f#5:.5 a5:.5 d6:3', { at: 160 })], { loose: 4 }).play(glockenspiel, tune(first, { at: 112, vel: 0.45, up: 12 }), { loose: 4 });
      s.bus({ level: -20, room: -30, high: 2400 }).play(electricBass, bassline(between(steps, 4, 40)[0], '1 . 1 5 . 1 8 5', { low: 31, vel: 0.78, gate: 0.8 })).play(electricBass, [{ t: 160, d: 3, n: 38, v: 0.8 }]);
      s.bus({ level: -21, room: -16 }).drum(stomp, [...drums('X.......X.......', 4, 40), [160, 1]], { kick: true });
      s.bus({ level: -22, room: -13, width: 1.3 }).drum(clap(), [...drums('....x.......x...', 4, 12), ...drums('....X.......X...|....X.......X.x.', 12, 40), [160, 0.9]]).drum(clap({ bright: 1700 }), drums('....x.......x...', 20, 40), { late: 12, pan: 0.4, vel: 0.6 });
      s.bus({ level: -29.5, room: -18 }).drum(tambourine, drums('..x...x...x...x.', 12, 40), { pan: 0.3 }).drum(shaker(), drums('o-x-o-x-o-x-o-x-', 4, 40), { pan: -0.35, vel: 0.8 });
      s.bus({ level: -25, room: -12, pan: 0.15 }).play(grand, block(between(steps, 20, 40)[0], between(steps, 20, 40)[1](v.map((c) => c.map((n) => n + 12))), { rhythm: 'x...........o...', vel: 0.55, gate: 1 }), { loose: 5 });
      s.bus({ level: -28, room: -10 }).drum(CYMBALS.splash, [[48, 0.7], [80, 0.9], [112, 0.9], [144, 0.8]]);
    },
  },
  {
    id: 'music-good-news', name: 'Good News', group: 'Upbeat', bpm: 122, bars: 41, joints: [8, 16, 24, 32],
    song: { room: { seconds: 1.5, damp: 0.35 }, echo: { beats: 0.75, again: 0.35 }, tail: 3 }, finish: { loud: -14.5, glue: 0.6 },
    write: (s) => {
      const verse = 'G | D/F# | Em7 | Cadd9 | G | D/F# | Em7 | Cadd9';
      const hook = 'C | D | Em7 | G/B | C | D | G | G';
      const steps = changes(`${verse} | ${verse} | ${hook} | ${verse} | ${hook} | G`);
      const v = voicings(steps, { low: 55, high: 72, count: 4 });
      const keys = s.bus({ level: -20.5, room: -14, low: 120, duck: 0.25 });
      keys.play(grand, block(steps.slice(0, 40), v.slice(0, 40), { rhythm: 'x.x.x.x.X.x.x.x.', vel: 0.56, gate: 1.5 }), { loose: 5 }).play(grand, steps.slice(0, 40).map(({ t, d, chord: c }) => ({ t, d, n: 36 + c.bass, v: 0.6 }))).play(grand, block(steps.slice(-1), v.slice(-1), { vel: 0.7 }), { strum: 15 });
      const theme = 'd5:.5 g5:.5 b5:1 a5:.5 g5:.5 d5:1 | f#5:.5 a5:.5 a5:1 f#5:1 d5:1 | e5:.5 g5:.5 b5:1 a5:.5 g5:.5 e5:1 | e5:.5 g5:.5 d5:1 c5:1 d5:1 | d5:.5 g5:.5 b5:1 a5:.5 g5:.5 d6:1 | a5:1 f#5:.5 a5:.5 d5:2 | b5:1 a5:.5 g5:.5 e5:1 g5:1 | c5:.5 d5:.5 e5:1 d5:2';
      const hookTune = 'g5!:1 g5:.5 a5:.5 g5:1 e5:1 | f#5:1 f#5:.5 g5:.5 a5:2 | b5!:1 a5:.5 g5:.5 f#5:1 g5:1 | d5:3 d5:1 | e5!:1 g5:.5 a5:.5 g5:1 e5:1 | f#5:1 a5:.5 b5:.5 a5:1 f#5:1 | g5:3 d5:1 | g5:2 _:2';
      s.bus({ level: -21.5, room: -12, echo: -12, duck: 0.2 }).play(PLUCK, [...tune(theme, { at: 32, vel: 0.75 }), ...tune(theme, { at: 96, vel: 0.8 })], { loose: 3 }).play(glockenspiel, tune(theme, { at: 96, vel: 0.4, up: 12 }), { loose: 3 });
      s.bus({ level: -20.5, room: -12, echo: -14, duck: 0.2 }).play(LEAD, [...tune(hookTune, { at: 64, vel: 0.75 }), ...tune(hookTune, { at: 128, vel: 0.82 }), ...tune('g5:3 _:1', { at: 160, vel: 0.7 })], { gate: 0.92, loose: 3 });
      s.bus({ level: -25, room: -10, low: 220, duck: 0.45 }).play(STRINGS, [...block(between(steps, 16, 24)[0], voicings(between(steps, 16, 24)[0], { low: 62, high: 79, count: 3 }), { gate: 1 }), ...block(between(steps, 32, 41)[0], voicings(between(steps, 32, 41)[0], { low: 62, high: 79, count: 3 }), { gate: 1 })]);
      s.bus({ level: -19.5, high: 3500, duck: 0.35 }).play(ROUND_BASS, bassline(between(steps, 8, 40)[0], '1 1 1 1 1 1 1 5', { low: 31, vel: 0.78, gate: 0.85 })).play(ROUND_BASS, [{ t: 160, d: 3, n: 31, v: 0.8 }]);
      s.bus({ level: -19, room: -34 }).drum(KICKS.house, [...drums('X...X...X...X...', 8, 24), ...drums('X.......X.......', 24, 28), ...drums('X...X...X...X...', 28, 40), [160, 1]], { kick: true });
      s.bus({ level: -21.5, room: -15, width: 1.3 }).drum(clap(), [...drums('....X.......X...', 8, 23), ...drums('....X...X.X.X.XX', 23, 24), ...drums('....X.......X...', 24, 39), ...drums('....X...X.X.X.XX', 39, 40), [160, 0.8]]);
      s.bus({ level: -29.5, room: -22 }).drum(HATS.open, drums('..x...x...x...x.', 16, 24), { pan: 0.15 }).drum(HATS.open, drums('..x...x...x...x.', 32, 40), { pan: 0.15 }).drum(HATS.closed, drums('x.o-x.o-x.o-x.oo', 8, 40), { pan: -0.2 }).drum(tambourine, drums('....x.......x...', 16, 40), { pan: 0.35 });
      s.bus({ level: -27, room: -8 }).drum(CYMBALS.crash, [[64, 0.9], [96, 0.7], [128, 1], [160, 1]]).sound(rise(3.9, s.dice), 56, 0.8).sound(rise(3.9, s.dice), 120, 0.9);
    },
  },
  {
    id: 'music-long-weekend', name: 'Long Weekend', group: 'Upbeat', bpm: 108, bars: 37, joints: [4, 12, 20, 28],
    song: { swing: 0.54, room: { seconds: 1.3, damp: 0.4 }, echo: { beats: 0.75, again: 0.35 }, tail: 3 }, finish: { loud: -14.5, glue: 0.6 },
    write: (s) => {
      const a = 'Amaj7 | F#m7 | Dmaj7 | E9sus4 | Amaj7 | F#m7 | Dmaj7 | E9sus4';
      const b = 'Dmaj7 | C#m7 | Bm7 | E9sus4 | Dmaj7 | C#m7 F#m7 | Bm7 | E9sus4';
      const steps = changes(`Dmaj7 | C#m7 | Bm7 | E9sus4 | ${a} | ${a} | ${b} | ${a} | Amaj7`);
      const v = voicings(steps, { low: 57, high: 74, count: 4 });
      s.bus({ level: -23.5, room: -16, low: 260, pan: 0.4, eq: [['peak', 1300, 4, 1.1], ['highshelf', 6500, -3]] }).play(MUTED, block(steps.slice(4, 36), v.slice(4, 36), { rhythm: '..x.o.x...x.o.xo', vel: 0.75, gate: 1 }), { strum: 5, loose: 4 });
      s.bus({ level: -22.5, room: -14, low: 180, pan: -0.25, eq: BODY, ride: [[0, 0], [16, -2]] }).play(STEEL, block(steps.slice(0, -1), v.slice(0, -1), { rhythm: 'x=====x=..x===o=', vel: 0.55, gate: 1 }), { strum: 14, loose: 6 }).play(STEEL, block(steps.slice(-1), v.slice(-1), { vel: 0.6 }), { strum: 35 });
      const first = 'e5:.75 e5:.25 g#5:1 e5:.5 c#5:.5 b4:1 | c#5:.75 e5:.25 a5:1 g#5:.5 e5:.5 c#5:1 | f#5:.75 f#5:.25 a5:1 f#5:.5 e5:.5 c#5:1 | b4:1 d5:.5 e5:.5 f#5:2 | e5:.75 e5:.25 g#5:1 b5:.5 g#5:.5 e5:1 | c#5:.75 e5:.25 a5:1 c#6:.5 a5:.5 g#5:1 | f#5:1 a5:.5 f#5:.5 e5:1 c#5:1 | b4:1.5 c#5:.5 e5:2';
      const second = 'a5!:1.5 f#5:.5 c#6:1 a5:1 | g#5:1.5 e5:.5 b5:2 | f#5:1 a5:.5 b5:.5 d6:1 b5:1 | a5:1 f#5:1 e5:2 | a5!:1.5 f#5:.5 c#6:1 e6:1 | b5:1 g#5:1 a5:1 c#6:1 | d6:1 c#6:.5 b5:.5 a5:1 f#5:1 | b5:4';
      s.bus({ level: -21, room: -12, echo: -13 }).play(SOFT_LEAD, [...tune(first, { at: 48, vel: 0.78 }), ...tune(second, { at: 80, vel: 0.8 })], { gate: 0.9, loose: 5 });
      s.bus({ level: -22, room: -12, echo: -14 }).play(marimba, [...tune(first, { at: 16, vel: 0.75 }), ...tune(first, { at: 112, vel: 0.7 }), ...tune('e5:.5 g#5:.5 c#6:3', { at: 144, vel: 0.7 })], { loose: 5 }).play(vibraphone, tune(first, { at: 112, vel: 0.5, up: 12 }), { loose: 5 });
      s.bus({ level: -26, room: -9, low: 220, duck: 0.4 }).play(PAD, block(between(steps, 12, 37)[0], between(steps, 12, 37)[1](v), { gate: 1 }));
      s.bus({ level: -19.5, high: 2800, duck: 0.2 }).play(electricBass, bassline(between(steps, 4, 36)[0], '1 . . 1 . 5 8 . 1 . . 1 5 . 7 8', { low: 28, step: 0.25, vel: 0.78, gate: 1.1 })).play(electricBass, [{ t: 144, d: 3, n: 33, v: 0.75 }]);
      s.bus({ level: -19.5, room: -34 }).drum(KICKS.tight, [...drums('X...X...X...X...', 4, 28), ...drums('X.......X.o.....', 28, 32), ...drums('X...X...X...X...', 32, 36), [144, 0.9]], { kick: true });
      s.bus({ level: -21.5, room: -16 }).drum(SNARES.tight, drums('....X.......X...|....X.......X..o', 4, 36)).drum(snap, drums('....x.......x...', 12, 36), { pan: 0.2 });
      s.bus({ level: -29, room: -20 }).drum(HATS.closed, drums('x-ox-oxo-xo-x-oo', 4, 36), { pan: -0.2 }).drum(HATS.open, drums('..........x.....', 12, 36), { pan: -0.2 }).drum(bongo, drums('...o..x..o....x.', 20, 36), { pan: 0.45, vel: 0.5 }).drum(highConga, drums('......o...x..o..', 20, 36), { pan: 0.3, vel: 0.5 });
      s.bus({ level: -28, room: -9 }).drum(CYMBALS.crash, [[48, 0.7], [80, 0.9], [112, 0.8], [144, 0.8]]);
    },
  },
];
