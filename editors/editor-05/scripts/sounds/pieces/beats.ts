import { clap, CYMBALS, HATS, KICKS, rim, shaker, snap, SNARES, tambourine } from '../drums.ts';
import { BRASS, CHOIR, LEAD, MUTED, PAD, reverse, rise, STAB, VOWEL } from '../patches.ts';
import { arpeggio, block, changes, tune, voicings, type Hit } from '../score.ts';
import { bass808, Dice, electricBass, electricPiano, flute, fm, piano, tubularBell } from '../synth.ts';
import { between, drums, type Piece } from './piece.ts';

const wurli = electricPiano({ bark: 1.2 });
const dark = piano({ felt: 0.4 });
const bell = fm({ ratio: 1.41, index: 1.4, fall: 0.25, ring: 1.3, r: 0.5 });
/** Three quick hats in the place of one. */
const roll = (at: number, count: number, length: number): Hit[] => Array.from({ length: count }, (_, i) => [at + (i * length) / count, 0.45 + (0.35 * i) / count]);

export const BEATS: Piece[] = [
  {
    id: 'music-heavy-steps', name: 'Heavy Steps', group: 'Hip-hop', bpm: 142, bars: 45, joints: [4, 12, 20, 28, 36],
    song: { room: { seconds: 2.2, damp: 0.42 }, echo: { beats: 0.75, again: 0.4 }, tail: 3 }, finish: { loud: -14, glue: 0.5 },
    write: (s) => {
      const loop = 'e5:1 g5:.5 f#5:.5 b4:2 | e5:1 g5:.5 f#5:.5 a5:1 b5:1 | c6:1 b5:.5 g5:.5 e5:2 | d#5:1 f#5:.5 a5:.5 b5:2';
      const other = 'b5:1 e6:.5 d#6:.5 b5:2 | g5:1 b5:.5 a5:.5 f#5:1 e5:1 | c5:1 e5:.5 g5:.5 c6:2 | b5:1 a5:.5 f#5:.5 d#5:2';
      const parts = [0, 16, 32, 48, 64, 112, 128, 144, 160];
      s.bus({ level: -21.5, room: -9, echo: -12 }).play(dark, [...parts.flatMap((at) => tune(loop, { at, vel: 0.66 })), ...tune('e5:4', { at: 176, vel: 0.6 })], { gate: 1.5, loose: 4 }).play(dark, parts.flatMap((at) => tune('e3+b3:4 | e3+b3:4 | c3+g3:4 | b2+f#3:4', { at, vel: 0.5 })), { loose: 4 });
      s.bus({ level: -25, room: -8, echo: -10 }).play(bell, [48, 64, 144, 160].flatMap((at) => tune(other, { at, vel: 0.55, up: 12 })), { loose: 4 });
      s.bus({ level: -24, room: -8, eq: VOWEL, low: 200 }).play(CHOIR, block(changes('Em | Em | C | B | Em | Em | C | B7'.repeat(1), 4, 80), [[59, 64, 67], [59, 64, 67], [60, 64, 67], [59, 63, 66], [59, 64, 67], [59, 64, 67], [60, 64, 67], [57, 63, 66]], { gate: 1 })).play(CHOIR, block(changes('Em | Em | C | B7 | Em | Em | C | B7', 4, 144), [[64, 67, 71], [64, 67, 71], [64, 67, 72], [63, 66, 69], [64, 67, 71], [64, 67, 71], [64, 67, 72], [63, 66, 69]], { gate: 1 }));
      s.bus({ level: -22.5, room: -9, echo: -12 }).play(flute({ air: 0.9 }), tune('b5:3 g5:1 | a5:2 f#5:2 | g5:3 e5:1 | f#5:4 | b5:3 d6:1 | a5:2 b5:2 | c6:2 g5:2 | b5:4', { at: 80, vel: 0.7 }), { loose: 8 });
      const low = 'e2:1.5 e2:1 e2:1.5 | e2:2.5 g2:.5 a2:1 | c2:1.5 c2:1 c2:1.5 | b1:2 b1:.5 d#2:.5 f#2:1';
      s.bus({ level: -18, high: 5000 }).play(bass808(), [16, 32, 48, 64, 112, 128, 144, 160].flatMap((at) => tune(low, { at, vel: 0.85 })), { gate: 0.94, loose: 0 }).play(bass808({ ring: 2 }), tune('e2:4', { at: 176, vel: 0.9 }), { loose: 0 });
      s.bus({ level: -20.5, room: -34 }).drum(KICKS.tight, [...drums('X.....x...x.....|X.........x..x..', 4, 20), ...drums('X.....x...x.....|X.........x..x..', 28, 44), [176, 1]], { kick: true, loose: 0 });
      s.bus({ level: -20.5, room: -13 }).drum(SNARES.trap, [...drums('........X.......', 4, 20), ...drums('........X.......', 24, 44)], { loose: 0 }).drum(clap({ bright: 1700 }), [...drums('........X.......', 4, 20), ...drums('........X.......', 28, 44), ...drums('............o..o', 35, 36)], { loose: 1 });
      const rolls = [5, 7, 10, 11, 13, 15, 18, 19, 29, 31, 34, 35, 37, 39, 42, 43].flatMap((bar, i) => roll(bar * 4 + (i % 3 === 0 ? 3 : i % 3 === 1 ? 1.5 : 3.5), i % 2 ? 6 : 3, i % 2 ? 1 : 0.5));
      s.bus({ level: -28, room: -24 }).drum(HATS.tick, [...drums('x.x.x.x.x.x.x.x.', 4, 20), ...drums('x.x.x.x.x.x.x.x.', 28, 44), ...rolls], { loose: 0, pan: 0.15 }).drum(HATS.open, [...drums('................|..............x.', 12, 20), ...drums('................|..............x.', 28, 44)], { loose: 0, pan: 0.15 });
      s.bus({ level: -31, room: -14 }).drum(rim, drums('......o......o..', 12, 20), { pan: -0.4 }).drum(shaker({ length: 0.03 }), drums('o.o.o.o.o.o.o.o.', 36, 44), { pan: -0.4 });
      s.bus({ level: -26, room: -8 }).drum(CYMBALS.crash, [[16, 0.7], [80, 0.6], [112, 1], [176, 0.8]]).sound(rise(3.4, s.dice), 104, 0.9).sound(reverse(CYMBALS.splash(new Dice(3))), 13);
      s.bus({ level: -28, room: -6 }).play(tubularBell, [{ t: 0, d: 4, n: 52, v: 0.6 }, { t: 80, d: 4, n: 52, v: 0.6 }, { t: 112, d: 4, n: 52, v: 0.6 }]);
    },
  },
  {
    id: 'music-block-party', name: 'Block Party', group: 'Hip-hop', bpm: 94, bars: 33, joints: [4, 12, 20, 28],
    song: { swing: 0.57, room: { seconds: 1, damp: 0.45 }, echo: { beats: 0.75, again: 0.3 }, tail: 2.5 }, finish: { loud: -14.5, glue: 0.7 },
    write: (s) => {
      const a = 'Dm7 | G9 | Dm7 | G9 | Dm7 | G9 | Bbmaj7 | A7#9';
      const b = 'Gm9 | C13 | Am7 | Dm7 | Gm9 | C13 | Bbmaj7 | A7#9';
      const steps = changes(`Dm7 | G9 | Dm7 | G9 | ${a} | ${a} | ${b} | Dm7 | G9 | Dm7 | G9 | Dm7`);
      const v = voicings(steps, { low: 55, high: 72, count: 4 });
      const body = between(steps, 0, 32);
      s.bus({ level: -21.5, room: -16, chorus: 0.2, drive: 1.3 }).play(wurli, block(body[0], body[1](v), { rhythm: 'x..o..x....o.x..', vel: 0.62, gate: 0.8 }), { loose: 7 }).play(wurli, block(steps.slice(-1), v.slice(-1), { vel: 0.7 }), { strum: 12 });
      const riff = 'd2:.75 d2:.25 _:.5 f2:.5 _:.25 g2:.25 a2:.5 c3:.5 a2:.5 | g2:.75 g2:.25 _:.5 b2:.5 _:.25 d3:.25 f3:.5 d3:.5 b2:.5';
      const turn = 'bb2:.75 bb2:.25 _:.5 d3:.5 _:.25 f3:.25 d3:.5 bb2:.5 f2:.5 | a2:.75 a2:.25 _:.5 c#3:.5 _:.25 e3:.25 g3:.5 e3:.5 c#3:.5';
      const bridge = 'g2:.75 g2:.25 _:.5 bb2:.5 _:.25 d3:.25 f3:.5 d3:.5 bb2:.5 | c3:.75 c3:.25 _:.5 e3:.5 _:.25 g3:.25 bb3:.5 g3:.5 e3:.5 | a2:.75 a2:.25 _:.5 c3:.5 _:.25 e3:.25 g3:.5 e3:.5 c3:.5 | d2:.75 d2:.25 _:.5 f2:.5 _:.25 a2:.25 c3:.5 a2:.5 f2:.5';
      s.bus({ level: -18.5, high: 2800, squash: 0.6 }).play(electricBass, [...[16, 24, 32, 48, 56, 64, 112, 120].flatMap((at) => tune(riff, { at, vel: 0.82 })), ...[40, 72, 104].flatMap((at) => tune(turn, { at, vel: 0.82 })), ...tune(bridge, { at: 80, vel: 0.82 }), ...tune(bridge.split('|').slice(0, 2).join('|'), { at: 96, vel: 0.82 }), ...tune('d2:4', { at: 128 })], { gate: 0.8, loose: 4 });
      s.bus({ level: -24, room: -18, pan: 0.4, low: 300, eq: [['peak', 1200, 5, 1.2], ['highshelf', 6000, -4]] }).play(MUTED, block(between(steps, 12, 32)[0], voicings(between(steps, 12, 32)[0], { low: 60, high: 76, count: 3 }), { rhythm: 'o.x..ox...x.o.x.', vel: 0.8 }), { strum: 4, loose: 4 });
      const horns = '_:2.5 d5+f5+a5:.25 _:.25 d5+f5+a5!:.5 _:.5 | _:4 | _:1 a5:.5 g5:.25 f5:.75 d5:1.5 | _:3 b4+d5+f5!:.5 _:.5 | _:2.5 d5+f5+a5:.25 _:.25 d5+f5+a5!:.5 _:.5 | _:4 | d5+f5+bb5:1.5 _:.5 d5+f5+a5:1.5 _:.5 | c#5+g5+a5:2 _:2';
      const hook = 'bb5:1.5 a5:.5 g5:1 d5:1 | e5:1 g5:.5 a5:.5 bb5:1 g5:1 | a5:1.5 g5:.5 e5:1 c5:1 | d5:3 _:1 | bb5:1.5 a5:.5 g5:1 bb5:1 | c6:1 bb5:.5 a5:.5 g5:1 e5:1 | f5:1 a5:1 d6:2 | c#6:2 a5:2';
      s.bus({ level: -21.5, room: -12 }).play(BRASS, [...tune(horns, { at: 48, vel: 0.8 }), ...tune(horns.split('|').slice(0, 4).join('|'), { at: 112, vel: 0.85 }), ...tune('d5+f5+a5+c6:1 _:3', { at: 128, vel: 0.9 })], { loose: 5 }).play(STAB, tune(horns, { at: 48, vel: 0.5, up: 12 }), { loose: 5 });
      s.bus({ level: -21.5, room: -12, echo: -14 }).play(LEAD, tune(hook, { at: 80, vel: 0.72 }), { gate: 0.9, loose: 6 });
      s.bus({ level: -27, room: -10, low: 200 }).play(PAD, block(between(steps, 20, 28)[0], voicings(between(steps, 20, 28)[0], { low: 58, high: 74, count: 4, tune: tune(hook, { at: 80 }) }), { gate: 1 }));
      s.bus({ level: -19, room: -30, drive: 1.4 }).drum(KICKS.dusty, [...drums('X.X....x..X.....|X.X....x.xX.....', 2, 32), [128, 1]], { kick: true });
      s.bus({ level: -20.5, room: -20, drive: 1.3 }).drum(SNARES.acoustic, drums('....X..-.-..X..-|....X..-.-..X.-o', 4, 32), { late: 5 }).drum(clap(), drums('....x.......x...', 12, 32), { vel: 0.6, late: 5 });
      s.bus({ level: -28.5, room: -24 }).drum(HATS.closed, drums('x.o.x.o.x.o.x.oo', 4, 32), { pan: 0.25, loose: 4 }).drum(HATS.open, drums('..............x.', 4, 32), { pan: 0.25 }).drum(tambourine, drums('....x.......x...', 20, 32), { pan: -0.35 }).drum(snap, drums('....x.......x...', 0, 4));
      s.bus({ level: -28, room: -12 }).drum(CYMBALS.crash, [[16, 0.7], [48, 0.8], [80, 0.8], [112, 0.8], [128, 0.8]]);
    },
  },
  {
    id: 'music-concrete', name: 'Concrete', group: 'Hip-hop', bpm: 86, bars: 29, joints: [4, 12, 20],
    song: { swing: 0.58, room: { seconds: 1.4, damp: 0.5 }, echo: { beats: 0.75, again: 0.38, bright: 2600 }, tail: 3 }, finish: { loud: -14.5, glue: 0.7, tilt: -0.5 },
    write: (s) => {
      const a = 'Cm9 | Cm9 | Abmaj7 | G7 | Cm9 | Cm9 | Fm9 | G7';
      const steps = changes(`Cm9 | Cm9 | Abmaj7 | G7 | ${a} | ${a} | ${a} | Cm9`);
      const v = voicings(steps, { low: 55, high: 72, count: 4 });
      s.bus({ level: -21, room: -13, echo: -16, wow: 0.6, high: 6000 }).play(dark, arpeggio(steps.slice(0, -1), v.slice(0, -1), '0 1 2 3 . 2 1 . 0 1 2 3 2 . 1 .', { step: 0.25, vel: 0.55, gate: 2 }), { loose: 6 }).play(dark, block(steps.slice(-1), v.slice(-1), { vel: 0.6 }), { strum: 25 });
      const low = 'c2:1.5 c2:.5 _:.5 eb2:.5 g2:1 | c2:1.5 c2:.5 _:1 bb1:1 | ab1:1.5 ab1:.5 _:.5 c2:.5 eb2:1 | g1:1.5 g1:.5 _:1 b1:1';
      const low2 = 'c2:1.5 c2:.5 _:.5 eb2:.5 g2:1 | c2:1.5 c2:.5 _:1 eb2:1 | f1:1.5 f1:.5 _:.5 ab1:.5 c2:1 | g1:1.5 g1:.5 _:1 b1:1';
      s.bus({ level: -18.5, high: 3000 }).play(bass808({ ring: 0.9, drive: 1.8 }), [16, 48, 80].flatMap((at) => [...tune(low, { at, vel: 0.85 }), ...tune(low2, { at: at + 16, vel: 0.85 })]), { gate: 0.9, loose: 3 }).play(bass808({ ring: 1.8 }), tune('c2:4', { at: 112 }));
      const theme = 'g5:1 eb5:.5 d5:.5 c5:2 | _:1 d5:.5 eb5:.5 g5:1 bb5:1 | c6:1.5 bb5:.5 g5:1 eb5:1 | b4:1.5 d5:.5 bb5:2 | g5:1 eb5:.5 d5:.5 c5:2 | _:1 eb5:.5 g5:.5 bb5:1 d6:1 | c6:1 ab5:.5 g5:.5 f5:1 ab5:1 | g5:3 _:1';
      s.bus({ level: -26, room: -9, low: 200, ride: [[16, -4], [48, 0]] }).play(PAD, block(steps, voicings(steps, { low: 58, high: 75, count: 3, tune: [...tune(theme, { at: 48 }), ...tune(theme, { at: 80 }), ...block(steps, v)] }), { gate: 1 }));
      s.bus({ level: -22, room: -10, echo: -11 }).play(LEAD, tune(theme, { at: 80, vel: 0.66 }), { gate: 0.92, loose: 6 }).play(bell, [...tune(theme, { at: 48, vel: 0.66 }), ...tune(theme, { at: 80, vel: 0.3, up: 12 })], { loose: 6 });
      s.bus({ level: -19, room: -30, drive: 1.6 }).drum(KICKS.dusty, [...drums('X.....x...X..x..|X......x..X.....', 4, 28), [112, 1]], { kick: true });
      s.bus({ level: -20.5, room: -16, drive: 1.3 }).drum(SNARES.fat, drums('....X.......X...|....X..-....X..o', 4, 28), { late: 7 });
      s.bus({ level: -29.5, room: -24 }).drum(HATS.dusty, drums('x.xox.x.x.xox.oo', 4, 28), { pan: 0.2, loose: 4 }).drum(HATS.open, drums('......x.........', 12, 28), { pan: 0.2 }).drum(shaker(), drums('o.x.o.x.o.x.o.x.', 20, 28), { pan: -0.35 });
      s.bus({ level: -29, room: -12 }).drum(CYMBALS.crash, [[16, 0.7], [48, 0.7], [80, 0.8], [112, 0.8]]);
      s.dust(-41);
    },
  },
];
