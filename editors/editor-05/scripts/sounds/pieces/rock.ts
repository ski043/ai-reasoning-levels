import { clap, CYMBALS, HATS, KICKS, SNARES, tambourine, tom } from '../drums.ts';
import { BODY, CABINET, PALM, POWER, STEEL } from '../patches.ts';
import { bassline, block, changes, tune, voicings, type Note, type Step } from '../score.ts';
import type { Song } from '../song.ts';
import { electricBass, piano } from '../synth.ts';
import { between, drums, type Piece } from './piece.ts';

const grand = piano({ felt: 0.1 });

/** Root, fifth and octave: all a distorted guitar needs. */
const power = (steps: readonly Step[]): number[][] => steps.map(({ chord: c }) => {
  const root = c.bass >= 4 ? 36 + c.bass : 48 + c.bass;
  return [root, root + 7, root + 12];
});
const eighths = (steps: readonly Step[], rhythm: string): Note[] => bassline(steps, rhythm, { low: 40, step: 0.5, vel: 0.8, gate: 0.9 });
/** The same part played twice, one on each side, is what makes guitars wide. */
const guitars = (s: Song, level: number, play: (bus: ReturnType<Song['bus']>) => void): void => {
  for (const pan of [-0.75, 0.75]) play(s.bus({ level: level - 3, pan, room: -20, drive: 9, low: 85, high: 6500, eq: CABINET }));
};

export const ROCK: Piece[] = [
  {
    id: 'music-full-tank', name: 'Full Tank', group: 'Rock', bpm: 138, bars: 45, joints: [4, 12, 20, 28, 36],
    song: { room: { seconds: 1.1, damp: 0.35 }, echo: { beats: 0.75, again: 0.3 }, tail: 3.5 }, finish: { loud: -13.5, glue: 0.7 },
    write: (s) => {
      const verse = 'E5 | E5 | G5 | A5 | E5 | E5 | C5 | D5';
      const hook = 'E5 | C5 | G5 | D5 | E5 | C5 | A5 | B5';
      const steps = changes(`E5 | E5 | G5 | A5 | ${verse} | ${hook} | ${verse} | ${hook} | ${hook} | E5`);
      const full = [...between(steps, 0, 4)[0], ...between(steps, 12, 20)[0], ...between(steps, 28, 44)[0]];
      const tight = [...between(steps, 4, 12)[0], ...between(steps, 20, 28)[0]];
      guitars(s, -19, (bus) => bus.play(POWER, block(full, power(full), { rhythm: 'x=====x===x=x===', vel: 0.8, gate: 0.94 }), { strum: 3, loose: 7 }).play(PALM, eighths(tight, '1 1 1 1 1 1 1 1'), { loose: 5 }).play(PALM, eighths(tight, '5 5 5 5 5 5 5 5'), { loose: 5, vel: 0.8 }).play(POWER, block(tight, power(tight), { rhythm: '......x=........', vel: 0.7, gate: 0.8 }), { loose: 6 }).play(POWER, block(steps.slice(-1), power(steps.slice(-1)), { vel: 0.9, gate: 1 }), { strum: 6 }));
      const theme = 'b5:1.5 g5:.5 e5:2 | g5:1.5 e5:.5 c5:1 e5:1 | d5:1.5 b4:.5 g5:2 | f#5:1 g5:.5 f#5:.5 d5:2 | b5:1.5 g5:.5 e5:1 b5:1 | c6:1.5 b5:.5 g5:1 e5:1 | a5:1 g5:.5 e5:.5 c6:1 a5:1 | b5:2 d#5:1 f#5:1';
      const solo = 'e6:1.5 d6:.5 b5:2 | c6:1 b5:.5 g5:.5 e5:2 | b5:.5 d6:.5 g6:1 d6:1 b5:1 | a5:1.5 f#5:.5 d5:2 | e6:.5 e6:.5 g6:1 e6:1 b5:1 | c6:.5 e6:.5 g6:1 e6:1 c6:1 | a5:.5 c6:.5 e6:1 c6:.5 a5:.5 e6:1 | f#6:2 d#6:2';
      s.bus({ level: -20.5, room: -13, echo: -13, drive: 6, low: 200, high: 7000, eq: [['peak', 900, 3, 0.8], ['peak', 2600, 4, 1], ['highshelf', 5500, -10]] }).play(POWER, [...tune(theme, { at: 48, vel: 0.8 }), ...tune(theme, { at: 112, vel: 0.85 }), ...tune(solo, { at: 144, vel: 0.9 }), ...tune('e6:4', { at: 176, vel: 0.8 })], { gate: 1, loose: 6 });
      s.bus({ level: -19, high: 3200, drive: 2.2 }).play(electricBass, [...bassline(between(steps, 2, 44)[0], '1 1 1 1 1 1 1 1', { low: 28, vel: 0.82, gate: 0.85 }), { t: 176, d: 5, n: 28, v: 0.9 }], { loose: 5 });
      s.bus({ level: -18.5, room: -26 }).drum(KICKS.rock, [...drums('X.....x.X.......|X.....x.X.x.....', 4, 12), ...drums('X..x..x.X..x....', 12, 20), ...drums('X.....x.X.......|X.....x.X.x.....', 20, 28), ...drums('X..x..x.X..x....', 28, 44), [176, 1]], { kick: true });
      s.bus({ level: -19.5, room: -14 }).drum(SNARES.acoustic, [...drums('....X.......X...', 4, 19), ...drums('....X...X.X.XXXX', 19, 20), ...drums('....X.......X...', 20, 27), ...drums('....X...X.X.XXXX', 27, 28), ...drums('....X.......X...', 28, 43), ...drums('X.XXX.XXX.XXXXXX', 43, 44), [14, 0.7], [14.5, 0.8], [15, 0.9], [15.25, 0.8], [15.5, 1], [15.75, 1]]);
      s.bus({ level: -26, room: -20 }).drum(HATS.closed, [...drums('x.o.x.o.x.o.x.o.', 4, 12), ...drums('x.o.x.o.x.o.x.o.', 20, 28)], { pan: 0.3 }).drum(HATS.open, [...drums('x...x...x...x...', 12, 20), ...drums('x...x...x...x...', 36, 44)], { pan: 0.3 }).drum(CYMBALS.ride, drums('x.o.x.o.x.o.x.o.', 28, 36), { pan: 0.35, vel: 0.8 }).drum(HATS.pedal, [[0, 0.8], [1, 0.8], [2, 0.8], [3, 0.8], [4, 0.8], [5, 0.8], [6, 0.8], [7, 0.8]]);
      s.bus({ level: -24.5, room: -12 }).drum(CYMBALS.crash, [[0, 0.9], [16, 0.8], [48, 1], [80, 0.8], [112, 1], [128, 0.8], [144, 1], [176, 1]], { pan: -0.2 }).drum(tom, [[78.5, 0.8], [78.75, 0.8], [79.5, 0.9]], { pan: 0.4 });
    },
  },
  {
    id: 'music-open-road', name: 'Open Road', group: 'Rock', bpm: 112, bars: 37, joints: [4, 12, 20, 28],
    song: { room: { seconds: 1.5, damp: 0.35 }, echo: { beats: 0.75, again: 0.35 }, tail: 4 }, finish: { loud: -14, glue: 0.6 },
    write: (s) => {
      const verse = 'G | Cadd9 | G/B | D | G | Cadd9 | Em7 | D';
      const hook = 'C | G | D | Em | C | G | D | D';
      const steps = changes(`G | Cadd9 | G | D | ${verse} | ${hook} | ${verse} | ${hook} | G`);
      const v = voicings(steps, { low: 50, high: 71, count: 5, root: true });
      const body = between(steps, 0, 36);
      for (const [pan, level] of [[-0.5, -23], [0.5, -24]] as const) s.bus({ level, pan, room: -16, low: 120, eq: BODY }).play(STEEL, block(body[0], body[1](v), { rhythm: 'X...x.x...x.x.x.', vel: 0.62, gate: 2 }), { strum: 10, loose: 7 }).play(STEEL, block(steps.slice(-1), v.slice(-1), { vel: 0.7 }), { strum: 28 });
      const loud = [...between(steps, 12, 20)[0], ...between(steps, 28, 37)[0]];
      guitars(s, -21.5, (bus) => bus.play(POWER, block(loud, power(loud), { vel: 0.75, gate: 0.97 }), { strum: 4, loose: 8 }));
      const theme = 'd5:.5 g5:1 b5:.5 a5:1 g5:1 | e5:1.5 g5:.5 d5:2 | d5:.5 g5:1 b5:.5 d6:1 b5:1 | a5:3 _:1 | d5:.5 g5:1 b5:.5 a5:1 g5:1 | e5:1.5 g5:.5 c6:1 b5:1 | b5:1 a5:.5 g5:.5 e5:1 g5:1 | a5:3 _:1';
      const high = 'e6!:1.5 d6:.5 c6:1 g5:1 | b5:1.5 a5:.5 g5:2 | a5:1 b5:.5 a5:.5 f#5:1 d5:1 | g5:3 b5:1 | e6!:1.5 d6:.5 c6:1 e6:1 | d6:1.5 b5:.5 g5:2 | a5:1 b5:1 a5:1 f#5:1 | a5:4';
      s.bus({ level: -21, room: -12, echo: -13, drive: 3.5, low: 220, high: 7000, eq: [['peak', 2400, 4, 1], ['highshelf', 5500, -7]] }).play(POWER, [...tune(theme, { at: 16, vel: 0.62 }), ...tune(high, { at: 48, vel: 0.82 }), ...tune(theme, { at: 80, vel: 0.7 }), ...tune(high, { at: 112, vel: 0.88 }), ...tune('g5:4', { at: 144, vel: 0.7 })], { gate: 1, loose: 8 });
      s.bus({ level: -25, room: -13 }).play(grand, block(loud, voicings(loud, { low: 60, high: 77, count: 3 }), { rhythm: 'x.x.x.x.x.x.x.x.', vel: 0.55, gate: 1.4 }), { loose: 5 });
      s.bus({ level: -19, high: 2600, drive: 1.6 }).play(electricBass, [...bassline(between(steps, 4, 36)[0], '1 = 1 1 = 1 1 5', { low: 28, vel: 0.8, gate: 0.9 }), { t: 144, d: 5, n: 31, v: 0.8 }], { loose: 6 });
      s.bus({ level: -19, room: -26 }).drum(KICKS.rock, [...drums('X.......X.x.....', 4, 36), [144, 1]], { kick: true });
      s.bus({ level: -20.5, room: -14 }).drum(SNARES.acoustic, [...drums('....X.......X...', 4, 11), ...drums('....X.......XoXX', 11, 12), ...drums('....X.......X...', 12, 27), ...drums('....X...X.X.XXXX', 27, 28), ...drums('....X.......X...', 28, 36)]);
      s.bus({ level: -28, room: -18 }).drum(HATS.closed, [...drums('x.o.x.o.x.o.x.o.', 4, 12), ...drums('x.o.x.o.x.o.x.o.', 20, 28)], { pan: 0.3 }).drum(HATS.open, [...drums('x...x...x...x...', 12, 20), ...drums('x...x...x...x...', 28, 36)], { pan: 0.3, vel: 0.8 }).drum(tambourine, [...drums('....x.......x...', 12, 20), ...drums('..x.x.x...x.x.x.', 28, 36)], { pan: -0.35 }).drum(clap(), drums('....x.......x...', 0, 4), { vel: 0.8 });
      s.bus({ level: -26, room: -12 }).drum(CYMBALS.crash, [[16, 0.6], [48, 1], [80, 0.7], [112, 1], [128, 0.7], [144, 1]], { pan: -0.2 });
    },
  },
];
