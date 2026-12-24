import { clap, CYMBALS, HATS, highTom, KICKS, shaker, SNARES, tom } from '../drums.ts';
import { fall, GLASS, LEAD, PAD, PLUCK, rise, ROUND_BASS, STAB, SUB_BASS, SYNTH_BASS } from '../patches.ts';
import { arpeggio, bassline, block, changes, tune, voicings } from '../score.ts';
import { fm, synth } from '../synth.ts';
import { between, drums, type Piece } from './piece.ts';

const arp = synth({ wave: 'saw', voices: 2, detune: 8, spread: 0.6, a: 0.002, d: 0.16, s: 0.15, r: 0.1, cut: 1100, sweep: 1.8, fd: 0.12, track: 0.5, res: 1.2 });
const glassKeys = fm({ ratio: 2, index: 2.2, fall: 0.18, ring: 0.9, r: 0.35, wide: 0.003 });
const bellKeys = fm({ ratio: 3.5, index: 1.6, fall: 0.3, ring: 1.4, r: 0.6, wide: 0.002 });

export const ELECTRONIC: Piece[] = [
  {
    id: 'music-night-drive', name: 'Night Drive', group: 'Electronic', bpm: 100, bars: 33, joints: [8, 16, 24],
    song: { room: { seconds: 2.2, damp: 0.3 }, echo: { beats: 0.75, again: 0.42 }, tail: 3.5 }, finish: { loud: -14.5, glue: 0.6 },
    write: (s) => {
      const a = 'Am | F | C | G | Am | F | C | Em7';
      const b = 'F | G | Am | C | F | G | Am | G';
      const steps = changes(`${a} | ${a} | ${b} | ${b} | Am`);
      const v = voicings(steps, { low: 57, high: 72, count: 3 });
      const body = between(steps, 0, 32);
      s.bus({ level: -24, room: -14, echo: -13, duck: 0.3, sweep: [[0, 700], [28, 2200], [60, 5000], [96, 12000]] }).play(arp, arpeggio(body[0], body[1](v), '0 1 2 0+ 2 1 2 0+ 0 1 2 1+ 0+ 2 1 2', { step: 0.25, vel: 0.62, gate: 0.9 }), { loose: 2 });
      s.bus({ level: -25, room: -10, low: 150, duck: 0.35, chorus: 0.4 }).play(PAD, block(steps, voicings(steps, { low: 55, high: 74, count: 4 }), { gate: 1 }));
      s.bus({ level: -19, high: 4500, duck: 0.3 }).play(SYNTH_BASS, bassline(between(steps, 4, 32)[0], '1 1 8 1 1 8 1 8', { low: 33, vel: 0.78, gate: 0.72 }), { loose: 2 }).play(SYNTH_BASS, [{ t: 128, d: 3.5, n: 33, v: 0.8 }]);
      const theme = 'a5:1.5 g5:.5 e5:2 | f5:1 e5:.5 d5:.5 c5:2 | g5:1.5 e5:.5 c5:1 e5:1 | d5:3 _:1 | a5:1.5 c6:.5 b5:1 a5:1 | a5:1 g5:.5 f5:.5 c5:2 | e5:1.5 g5:.5 g5:1 e5:1 | d5:2 b4:2';
      const high = 'c6!:1.5 b5:.5 a5:1 f5:1 | b5:1.5 a5:.5 g5:1 d5:1 | c6:1 b5:.5 a5:.5 e5:2 | g5:1 a5:.5 g5:.5 e5:2 | a5:1 c6:1 f6:1.5 e6:.5 | d6:1.5 b5:.5 g5:2 | e6:1 c6:.5 a5:.5 e5:2 | d5:1 e5:1 g5:1 b5:1';
      s.bus({ level: -20.5, room: -12, echo: -12, duck: 0.15 }).play(LEAD, [...tune(theme, { at: 32, vel: 0.72 }), ...tune(high, { at: 64, vel: 0.78 }), ...tune(high, { at: 96, vel: 0.8 }), ...tune('a5:4', { at: 128, vel: 0.7 })], { gate: 0.96, loose: 3 });
      s.bus({ level: -25, room: -10, echo: -12, duck: 0.2 }).play(glassKeys, tune('c5+a5:2 _:2 | d5+b5:2 _:2 | e5+c6:2 _:2 | e5+g5:2 _:2 | f5+a5:2 _:2 | g5+b5:2 _:2 | e5+c6:2 _:2 | d5+b5:2 _:2', { at: 96, vel: 0.6 }));
      s.bus({ level: -19, room: -36 }).drum(KICKS.house, [...drums('X.......X.......', 4, 8), ...drums('X.......X.x.....', 8, 16), ...drums('X...X...X...X...', 16, 32), [128, 1]], { kick: true });
      // The snare of the eighties: a big room that is cut off.
      s.bus({ level: -20.5, room: -5 }).drum(SNARES.fat, [...drums('....X.......X...', 8, 31), ...drums('....X.......X.XX', 31, 32), [128, 0.8]]);
      s.bus({ level: -30, room: -20 }).drum(HATS.closed, drums('x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.xx', 4, 32), { pan: 0.2 }).drum(HATS.open, drums('..x...x...x...x.', 16, 32), { pan: 0.2 });
      s.bus({ level: -24, room: -10 }).drum(highTom, [[62, 0.8], [62.5, 0.7], [94, 0.8], [94.25, 0.7]], { pan: -0.4 }).drum(tom, [[63, 0.9], [63.5, 0.9], [94.75, 0.8], [95.25, 0.9], [95.5, 0.9]], { pan: 0.4 });
      s.bus({ level: -27, room: -8 }).drum(CYMBALS.crash, [[32, 0.8], [64, 1], [96, 1], [128, 0.9]]).sound(rise(2.4, s.dice), 60).sound(rise(2.4, s.dice), 92);
    },
  },
  {
    id: 'music-signal', name: 'Signal', group: 'Electronic', bpm: 124, bars: 41, joints: [8, 16, 24, 32],
    song: { room: { seconds: 1.8, damp: 0.35 }, echo: { beats: 0.75, again: 0.45 }, tail: 3 }, finish: { loud: -14, glue: 0.7 },
    write: (s) => {
      const a = 'Fm9 | Dbmaj9 | Abmaj7 | Ebadd9 | Fm9 | Dbmaj9 | Abmaj7 | Cm7';
      const steps = changes(`${a} | ${a} | ${a} | ${a} | ${a} | Fm9`);
      const v = voicings(steps, { low: 56, high: 74, count: 4 });
      const body = between(steps, 0, 40);
      s.bus({ level: -20.5, room: -13, echo: -15, low: 170, duck: 0.65, sweep: [[0, 500], [28, 3000], [32, 9000], [92, 9000], [96, 900], [124, 5000], [128, 12000]] }).play(STAB, block(body[0], body[1](v), { rhythm: 'X..x..x...x..x..', vel: 0.62, gate: 1.1 }), { loose: 2 }).play(STAB, block(steps.slice(-1), v.slice(-1), { vel: 0.6 }));
      s.bus({ level: -27, room: -9, low: 200, duck: 0.7, width: 1.3 }).play(GLASS, block(steps, voicings(steps, { low: 63, high: 80, count: 4, tune: block(steps, v) }), { gate: 1 }));
      s.bus({ level: -18.5, high: 3500, duck: 0.6 }).play(ROUND_BASS, [...bassline(between(steps, 8, 24)[0], '. . 1 . . 1 1 . . . 1 . 5 . 8 .', { low: 29, step: 0.25, vel: 0.82, gate: 1.2 }), ...bassline(between(steps, 28, 40)[0], '. . 1 . . 1 1 . . . 1 . 5 . 8 .', { low: 29, step: 0.25, vel: 0.82, gate: 1.2 })]).play(SUB_BASS, [{ t: 160, d: 3.5, n: 29, v: 0.8 }]);
      const hook = 'c5:.75 eb5:.75 f5:1 eb5:.5 c5:.5 ab4:.5 | c5:.75 eb5:.75 f5:.5 ab5:1 f5:1 | c5:.75 eb5:.75 g5:1 eb5:.5 c5:1 | bb4:.75 c5:.75 eb5:.5 g5:1 f5:1 | c5:.75 eb5:.75 f5:1 eb5:.5 c5:.5 ab4:.5 | c5:.75 eb5:.75 f5:.5 ab5:1 c6:1 | c6:.75 bb5:.75 g5:1 eb5:.5 c5:1 | bb4:.75 c5:.75 eb5:.5 g5:2';
      s.bus({ level: -21, room: -11, echo: -10, duck: 0.25 }).play(PLUCK, [...tune(hook, { at: 64, vel: 0.78, up: 0 }), ...tune(hook, { at: 128, vel: 0.82 })], { loose: 2 }).play(bellKeys, tune(hook, { at: 128, vel: 0.35, up: 12 }), { loose: 2 });
      s.bus({ level: -24, room: -8, echo: -8, duck: 0.3 }).play(bellKeys, tune('f5:1.5 c6:2.5 | eb6:1.5 c6:2.5 | c6:1.5 g5:2.5 | bb5:4 | f5:1.5 c6:2.5 | eb6:1.5 f6:2.5 | g6:1.5 eb6:2.5 | bb5:4', { at: 96, vel: 0.55 }));
      s.bus({ level: -18, room: -36 }).drum(KICKS.house, [...drums('X...X...X...X...', 4, 23), ...drums('X...X...X.......', 23, 24), ...drums('X...X...X...X...', 32, 40), [112, 0.8], [116, 0.8], [120, 0.8], [122, 0.8], [124, 0.8], [125, 0.8], [160, 1]], { kick: true });
      s.bus({ level: -21, room: -14, width: 1.4 }).drum(clap(), [...drums('....X.......X...', 8, 24), ...drums('....X.......X...', 32, 40), ...Array.from({ length: 16 }, (_, i) => [124 + i * 0.25, 0.3 + i * 0.04] as const), [160, 0.8]]);
      s.bus({ level: -27.5, room: -20 }).drum(HATS.open, [...drums('..X...X...X...X.', 8, 24), ...drums('..X...X...X...X.', 32, 40)]);
      s.bus({ level: -31, room: -22 }).drum(HATS.closed, [...drums('o.xoo.xoo.xoo.xo', 16, 24), ...drums('o.xoo.xoo.xoo.xo', 28, 40)], { pan: 0.3 }).drum(shaker({ length: 0.03 }), [...drums('xoXoxoXoxoXoxoXo', 4, 24), ...drums('xoXoxoXoxoXoxoXo', 32, 40)], { pan: -0.35, vel: 0.8 });
      s.bus({ level: -25, room: -8 }).drum(CYMBALS.crash, [[32, 0.7], [64, 0.8], [128, 1], [160, 0.9]]).sound(rise(7.2, s.dice), 113, 1.1).sound(rise(3.4, s.dice), 57, 0.7).sound(fall(2.4, s.dice), 96, 0.8).sound(fall(2.4, s.dice), 128, 0.8);
    },
  },
  {
    id: 'music-glass-garden', name: 'Glass Garden', group: 'Electronic', bpm: 90, bars: 30, joints: [4, 12, 20, 28],
    song: { room: { seconds: 3.2, size: 1.2, damp: 0.4 }, echo: { beats: 0.75, again: 0.5 }, tail: 4 }, finish: { loud: -15.5, glue: 0.5 },
    write: (s) => {
      const a = 'Emaj9 | Emaj9 | C#m9 | C#m9 | Amaj9 | Amaj9 | F#m9 | B9sus4';
      const steps = changes(`Emaj9 | Emaj9 | Amaj9 | B9sus4 | ${a} | ${a} | ${a} | Emaj9 | Emaj9`);
      const v = voicings(steps, { low: 59, high: 76, count: 4 });
      const body = between(steps, 0, 29);
      s.bus({ level: -22.5, room: -9, echo: -9, width: 1.3, ride: [[0, -4], [16, 0]] }).play(bellKeys, arpeggio(body[0], body[1](v), '0 . 2 1+ . 3 0+ . 1 . 3 2 . 1+ . 2+', { step: 0.25, vel: 0.5, gate: 1.5 }), { loose: 4 });
      s.bus({ level: -20.5, high: 900, duck: 0.4 }).play(SUB_BASS, bassline(between(steps, 4, 28)[0], '1 = = = = 1 = 5', { low: 28, vel: 0.8 })).play(SUB_BASS, [{ t: 112, d: 7, n: 28, v: 0.7 }]);
      const theme = 'b5:1.5 g#5:.5 f#5:2 | _:2 d#5:.5 e5:.5 g#5:1 | g#5:1.5 e5:.5 d#5:2 | _:2 b4:.5 d#5:.5 e5:1 | e5:1.5 g#5:.5 b5:2 | _:2 c#6:1 b5:1 | a5:1.5 g#5:.5 e5:2 | f#5:3 _:1';
      s.bus({ level: -22, room: -8, echo: -9 }).play(PLUCK, [...tune(theme, { at: 48, vel: 0.66 }), ...tune(theme, { at: 80, vel: 0.72 })], { loose: 4 });
      s.bus({ level: -25, room: -8, low: 160, duck: 0.45, chorus: 0.3 }).play(PAD, block(steps, voicings(steps, { low: 54, high: 73, count: 4, tune: [...tune(theme, { at: 48 }), ...tune(theme, { at: 80 })] }), { gate: 1 }));
      s.bus({ level: -21, room: -30 }).drum(KICKS.deep, [...drums('X.........x.....', 4, 20), ...drums('X.....x...x.....', 20, 28), [112, 0.8]], { kick: true });
      s.bus({ level: -24, room: -8 }).drum(SNARES.tight, drums('........x.......', 12, 28), { vel: 0.7 }).drum(clap({ bright: 1700 }), drums('........x.......', 12, 28), { vel: 0.7 });
      s.bus({ level: -31.5, room: -14, echo: -14 }).drum(HATS.tick, drums('..x.o.x...xo..x.|..x.o.x..ox...oo', 8, 28), { pan: 0.35 }).drum(shaker({ length: 0.025 }), drums('x.o.x.o.x.o.x.o.', 12, 28), { pan: -0.35 });
      s.bus({ level: -29, room: -6 }).drum(CYMBALS.soft, [[48, 0.6], [80, 0.8], [112, 0.7]]).sound(rise(5, s.dice, 400, 6000), 72.5, 0.7);
    },
  },
];
