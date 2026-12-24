import { block as woodBlock, bongo, clap, conga, cowbell, CYMBALS, HATS, highConga, KICKS, lowBlock, rim, shaker, snap, SNARES, tambourine, triangleOpen } from '../drums.ts';
import { BODY, CELLO, NYLON, PIZZICATO, REED, STACCATO } from '../patches.ts';
import { arpeggio, bassline, block, changes, hits, tune, voicings } from '../score.ts';
import { electricBass, flute, kalimba, marimba, synth, uprightBass, vibraphone, xylophone, type Voice } from '../synth.ts';
import { between, drums, type Piece } from './piece.ts';

const pulse = (width: number, more: { r?: number; s?: number; d?: number; vibrato?: number } = {}): Voice => synth({ wave: 'square', width, a: 0.002, d: more.d ?? 0.25, s: more.s ?? 0.55, r: more.r ?? 0.03, cut: 9000, track: 0, vibrato: more.vibrato ?? 0, rate: 6 });
const whistle = flute({ air: 0.16, overtone: 0.05, vibrato: 20, a: 0.025 });

export const FUN: Piece[] = [
  {
    id: 'music-kalimba-walk', name: 'Kalimba Walk', group: 'Fun', bpm: 104, bars: 35, joints: [2, 10, 18, 26],
    song: { swing: 0.55, room: { seconds: 1.3, damp: 0.35 }, echo: { beats: 0.75, again: 0.3 }, tail: 2.5 }, finish: { loud: -15, glue: 0.4 },
    write: (s) => {
      const a = 'F | C/E | Dm7 | Bb | F | C/E | Bb | C';
      const b = 'Bb | F/A | Gm7 | C | Bb | F/A | Gm7 | C7sus4';
      const steps = changes(`F | F | ${a} | ${a} | ${b} | ${a} | F`);
      const v = voicings(steps, { low: 65, high: 81, count: 3 });
      const body = between(steps, 0, 34);
      s.bus({ level: -20.5, room: -12, echo: -16 }).play(kalimba, arpeggio(body[0], body[1](v), '0 . 2 1 . 2 0+ . 1 2 . 1 0+ . 2 1', { step: 0.25, vel: 0.62, gate: 3 }), { loose: 6 }).play(kalimba, block(steps.slice(-1), v.slice(-1), { vel: 0.7 }), { strum: 60 });
      const theme = 'a5:.5 c6:.5 f6:1 e6:.5 c6:.5 a5:1 | g5:.5 c6:.5 e6:1 d6:.5 c6:.5 g5:1 | f5:.5 a5:.5 d6:1 c6:.5 a5:.5 f5:1 | g5:1 f5:.5 d5:.5 f5:2 | a5:.5 c6:.5 f6:1 g6:.5 f6:.5 c6:1 | g5:.5 c6:.5 e6:1 g6:1 e6:1 | f6:.75 d6:.25 bb5:1 d6:.5 f6:.5 d6:1 | e6:1 d6:.5 c6:.5 g5:2';
      const other = 'd6!:1.5 c6:.5 bb5:1 f5:1 | c6:1.5 bb5:.5 a5:1 f5:1 | bb5:1 d6:.5 f6:.5 d6:1 bb5:1 | c6:3 _:1 | d6!:1.5 c6:.5 bb5:1 d6:1 | f6:1.5 e6:.5 c6:1 a5:1 | bb5:1 a5:.5 g5:.5 bb5:1 d6:1 | c6:3 _:1';
      s.bus({ level: -21, room: -12, echo: -18 }).play(marimba, [...tune(theme, { at: 40, vel: 0.75, up: -12 }), ...tune(theme, { at: 104, vel: 0.8, up: -12 })], { loose: 6 });
      s.bus({ level: -21.5, room: -10, echo: -17 }).play(whistle, [...tune(other, { at: 72, vel: 0.75 }), ...tune(theme, { at: 104, vel: 0.55 })], { gate: 0.85, loose: 8 });
      s.bus({ level: -24, room: -16, eq: BODY, pan: -0.3, low: 180 }).play(NYLON, block(between(steps, 10, 34)[0], voicings(between(steps, 10, 34)[0], { low: 55, high: 70, count: 3 }), { rhythm: '..x...x...x...x.', vel: 0.6, gate: 0.9 }), { strum: 7, loose: 5 });
      s.bus({ level: -20, high: 1500, room: -28 }).play(uprightBass, bassline(between(steps, 2, 34)[0], '1 . . 1 . . 5 . 1 . . 8 . . 5 .', { low: 29, step: 0.25, vel: 0.8, gate: 1.4 }), { loose: 5 }).play(uprightBass, [{ t: 136, d: 3, n: 29, v: 0.8 }]);
      s.bus({ level: -21.5, room: -24 }).drum(KICKS.soft, [...drums('X.....x.X.......', 10, 34), [136, 0.8]]);
      s.bus({ level: -24, room: -14 }).drum(conga, drums('x.....x...xx....', 2, 34), { pan: -0.35 }).drum(highConga, drums('..o.x..o.o....xo', 2, 34), { pan: -0.2 }).drum(bongo, drums('...o......o..o..', 18, 34), { pan: 0.4, vel: 0.7 });
      s.bus({ level: -27, room: -14 }).drum(woodBlock, drums('....x.......x...', 2, 18), { pan: 0.4 }).drum(lowBlock, drums('......x.......x.', 2, 18), { pan: 0.5 }).drum(snap, drums('....x.......x...', 18, 34), { pan: 0.1 });
      s.bus({ level: -31, room: -18 }).drum(shaker(), drums('x-oox-oox-oox-oo', 6, 34), { pan: 0.25, loose: 5 });
    },
  },
  {
    id: 'music-sneaky', name: 'On Tiptoe', group: 'Fun', bpm: 116, bars: 37, joints: [4, 12, 20, 28],
    song: { swing: 0.64, grid: 0.5, room: { seconds: 1.1, damp: 0.35 }, echo: { beats: 1, again: 0.2 }, tail: 2 }, finish: { loud: -15.5, glue: 0.4 },
    write: (s) => {
      const walk = 'c3:1 g3:1 eb3:1 g3:1 | c3:1 g3:1 f#3:1 g3:1 | f3:1 c4:1 ab3:1 c4:1 | g3:1 d3:1 g2:1 b2:1';
      const tail = 'ab2:1 eb3:1 c3:1 eb3:1 | g2:1 d3:1 b2:1 d3:1 | c3:1 g2:.5 g2:.5 a2:1 b2:1 | c3:1 _:3';
      const bassA = `${walk} | c3:1 g3:1 eb3:1 g3:1 | c3:1 bb2:1 a2:1 ab2:1 | g2:1 d3:1 f3:1 b2:1 | c3:1 g2:1 c3:1 _:1`;
      const bassB = `f3:1 c4:1 ab3:1 c4:1 | c3:1 g3:1 eb3:1 g3:1 | d3:1 a3:1 f#3:1 d3:1 | g3:1 d3:1 b2:1 g2:1 | ${tail}`;
      const pizz = s.bus({ level: -20, room: -13, eq: BODY });
      pizz.play(PIZZICATO, [...tune(walk, { vel: 0.7 }), ...tune(bassA, { at: 16 }), ...tune(bassA, { at: 48 }), ...tune(bassB, { at: 80 }), ...tune(bassA, { at: 112 }), ...tune('c3+c2:1 _:3', { at: 144 })], { loose: 6 });
      s.bus({ level: -22, high: 1300 }).play(uprightBass, [...tune(bassA, { at: 48, up: -12, vel: 0.7 }), ...tune(bassB, { at: 80, up: -12, vel: 0.7 }), ...tune(bassA, { at: 112, up: -12, vel: 0.7 })].filter((n) => n.n >= 28));
      const chords = changes('Cm | Cm | Fm | G7 | Cm | Cm | G7 | Cm | Fm | Cm | D7 | G7 | Ab | G7 | Cm | Cm');
      const cv = voicings(chords, { low: 60, high: 75, count: 3 });
      const off = block(chords, cv, { rhythm: '..x...x.', step: 0.5, vel: 0.5, gate: 0.4 });
      s.bus({ level: -24.5, room: -13, pan: 0.3 }).play(PIZZICATO, [12, 20, 28].flatMap((bar) => off.filter((n) => (bar === 20 ? n.t >= 32 : n.t < 32)).map((n) => ({ ...n, t: n.t - (bar === 20 ? 32 : 0) + bar * 4 }))), { strum: 6 });
      const theme = '_:1 c5:.5 d5:.5 eb5:1 c5:1 | f#5:.5 g5:1.5 _:2 | _:1 g5:.5 ab5:.5 g5:1 f5:1 | eb5:.5 d5:1.5 _:2 | _:1 c5:.5 d5:.5 eb5:1 g5:1 | c6:.5 b5:.5 bb5:1 a5:.5 ab5:.5 g5:1 | f5:.5 eb5:.5 d5:1 b4:1 d5:1 | c5:1 _:.5 c5:.5 c5:1 _:1';
      const other = 'ab5:1 g5:.5 f5:.5 c5:2 | g5:1 f5:.5 eb5:.5 c5:2 | f#5:1 a5:.5 c6:.5 a5:1 f#5:1 | g5:2 _:2 | eb6:.5 d6:.5 c6:1 ab5:1 c6:1 | d6:.5 c6:.5 b5:1 g5:1 b5:1 | c6:.5 b5:.5 c6:.5 d6:.5 eb6:1 b5:1 | c6:1 _:3';
      s.bus({ level: -22, room: -13 }).play(xylophone, [...tune(theme, { at: 16, vel: 0.72 }), ...tune(other, { at: 80, vel: 0.75 }), ...tune(theme, { at: 112, vel: 0.7, up: 12 }), ...tune('c6:1 _:3', { at: 144 })], { loose: 5 });
      s.bus({ level: -21.5, room: -13 }).play(REED, [...tune(theme, { at: 48, vel: 0.75, up: -12 }), ...tune(theme, { at: 112, vel: 0.75, up: -12 })], { gate: 0.62, loose: 6 });
      s.bus({ level: -24, room: -14, pan: -0.2 }).play(STACCATO, tune('_:4 | _:3 c5+eb5:.5 _:.5 | _:4 | _:3 b4+d5:.5 _:.5 | _:4 | _:3 c5+eb5:.5 _:.5 | _:2 b4+f5:.5 _:.5 b4+f5:1 | c5+eb5:1 _:3', { at: 112, vel: 0.7 }), { gate: 0.6 });
      s.bus({ level: -23, room: -13 }).drum(snap, [...hits('..x...x.', { at: 0, step: 0.5, times: 36 }).filter(([t]) => t >= 8), [144, 0.9]]);
      s.bus({ level: -29.5, room: -18 }).drum(HATS.pedal, hits('..o...o.', { at: 48, step: 0.5, times: 24 })).drum(HATS.closed, hits('x..xx..x', { at: 48, step: 0.5, times: 24 }), { vel: 0.6, pan: 0.2 });
      s.bus({ level: -24.5, room: -20 }).drum(KICKS.soft, hits('x...x...', { at: 48, step: 0.5, times: 24 }));
      s.bus({ level: -33, room: -10 }).drum(triangleOpen, [[16, 0.5], [48, 0.6], [80, 0.6], [112, 0.6]]).drum(lowBlock, [[46, 0.8], [46.5, 0.6], [47, 0.8], [110, 0.8], [110.5, 0.6], [111, 0.8]]);
    },
  },
  {
    id: 'music-arcade', name: 'Insert Coin', group: 'Fun', bpm: 148, bars: 49, joints: [8, 16, 24, 32, 40],
    song: { room: { seconds: 0.7, damp: 0.3 }, echo: { beats: 0.75, again: 0.3, bright: 6000 }, tail: 1.5 }, finish: { loud: -15, glue: 0.3, tilt: -1 },
    write: (s) => {
      const a = 'C | G | Am | F | C | G | F | G';
      const b = 'Am | F | C | G | Am | F | G | G';
      const steps = changes(`${a} | ${a} | ${b} | ${a} | ${b} | ${a} | C`);
      const v = voicings(steps, { low: 60, high: 76, count: 3 });
      const body = between(steps, 0, 48);
      s.bus({ level: -24, room: -20, pan: -0.25 }).play(pulse(0.25, { d: 0.09, s: 0 }), arpeggio(body[0], body[1](v), '0 1 2 0+ 2 1 0 1 2 0+ 2 1 0 1 2 1', { step: 0.25, vel: 0.6, gate: 0.8 }), { loose: 0 });
      s.bus({ level: -20 }).play(synth({ wave: 'triangle', a: 0.002, d: 0.3, s: 0.8, r: 0.02, cut: 8000, track: 0 }), bassline(body[0], '1 . 1 8 1 . 5 8', { low: 36, vel: 0.9, gate: 0.75 }), { loose: 0 }).play(synth({ wave: 'triangle', a: 0.002, d: 0.3, s: 0.8, r: 0.05, cut: 8000, track: 0 }), [{ t: 192, d: 2, n: 36, v: 0.9 }], { loose: 0 });
      const first = 'e5:.5 g5:.5 c6:1 b5:.5 c6:.5 g5:1 | d5:.5 g5:.5 b5:1 a5:.5 b5:.5 g5:1 | c5:.5 e5:.5 a5:1 g5:.5 a5:.5 e5:1 | f5:.5 a5:.5 c6:.5 a5:.5 g5:1 f5:1 | e5:.5 g5:.5 c6:1 b5:.5 c6:.5 e6:1 | d6:.5 b5:.5 g5:1 b5:.5 d6:.5 g6:1 | f6:.5 e6:.5 d6:.5 c6:.5 a5:1 c6:1 | b5:.5 c6:.5 d6:.5 b5:.5 g5:2';
      const second = 'a5:.75 a5:.25 c6:.5 a5:.5 e6:1 c6:1 | f5:.75 f5:.25 a5:.5 f5:.5 c6:1 a5:1 | g5:.75 g5:.25 c6:.5 g5:.5 e6:1 c6:1 | d6:.5 c6:.5 b5:.5 a5:.5 g5:2 | a5:.75 a5:.25 c6:.5 a5:.5 e6:1 a6:1 | g6:.5 f6:.5 e6:.5 c6:.5 a5:1 c6:1 | b5:.5 d6:.5 g6:.5 d6:.5 b5:.5 d6:.5 g5:1 | g5:.25 a5:.25 b5:.25 c6:.25 d6:.25 e6:.25 f6:.25 g6:.25 g6:2';
      const lead = [...tune(first, { at: 32 }), ...tune(second, { at: 64 }), ...tune(first, { at: 96 }), ...tune(second, { at: 128 }), ...tune(first, { at: 160 }), ...tune('c6:.25 e6:.25 g6:.25 c7:1.25 _:2', { at: 192 })];
      s.bus({ level: -21, room: -18, echo: -14 }).play(pulse(0.5, { vibrato: 14 }), lead, { gate: 0.86, loose: 0 });
      s.bus({ level: -25.5, room: -18, pan: 0.3 }).play(pulse(0.125, { vibrato: 10 }), lead.filter((n) => n.t >= 96).map((n) => ({ ...n, n: n.n - ([0, 5, 7].includes(n.n % 12) ? 5 : [2, 9].includes(n.n % 12) ? 5 : 4) })), { gate: 0.8, loose: 0 });
      s.bus({ level: -20 }).drum(KICKS.tight, [...drums('X.......X.x.....', 4, 48), [192, 1]], { loose: 0 });
      s.bus({ level: -23 }).drum(SNARES.trap, [...drums('....X.......X...', 8, 47), ...drums('....X...X.X.XXXX', 47, 48)], { loose: 0 });
      s.bus({ level: -30 }).drum(HATS.closed, drums('x.o.x.o.x.o.x.oo', 4, 48), { loose: 0 });
      s.bus({ level: -29, room: -14 }).drum(CYMBALS.splash, [[32, 0.8], [96, 0.8], [160, 0.8], [192, 1]], { loose: 0 });
    },
  },
  {
    id: 'music-tiny-parade', name: 'Tiny Parade', group: 'Fun', bpm: 126, bars: 41, joints: [4, 12, 20, 28, 36],
    song: { room: { seconds: 1, damp: 0.35 }, echo: { beats: 0.5, again: 0.2 }, tail: 2 }, finish: { loud: -15, glue: 0.4 },
    write: (s) => {
      const a = 'Bb | F/A | Gm | Eb | Bb | F/A | Eb F | Bb';
      const b = 'Eb | Bb/D | C7 | F | Eb | Bb/D | Cm7 F | Bb';
      const steps = changes(`Bb | F | Eb F | Bb | ${a} | ${a} | ${b} | ${a} | Eb | F | Eb F | Bb | Bb`);
      const v = voicings(steps, { low: 60, high: 75, count: 3 });
      const body = between(steps, 0, 40);
      s.bus({ level: -21.5, room: -15 }).play(uprightBass, bassline(body[0], '1 . 5 .', { low: 34, step: 1, vel: 0.85, gate: 0.6 }).map((n) => n), { loose: 6 }).play(electricBass, bassline(body[0], '1 . 5 .', { low: 34, step: 1, vel: 0.5, gate: 0.5 }), { loose: 6 }).play(uprightBass, [{ t: 160, d: 1, n: 34, v: 0.9 }]);
      s.bus({ level: -23, room: -13, eq: BODY, pan: -0.25 }).play(PIZZICATO, block(body[0], body[1](v), { rhythm: '..x...x...x...x.', vel: 0.65, gate: 0.6 }), { strum: 5, loose: 5 }).play(PIZZICATO, block(steps.slice(-1), v.slice(-1), { vel: 0.8, gate: 0.2 }), { strum: 5 });
      const theme = 'f5:.5 f5:.25 g5:.25 f5:.5 d5:.5 bb5:1 f5:1 | a5:.5 a5:.25 bb5:.25 a5:.5 f5:.5 c5:2 | g5:.5 g5:.25 a5:.25 g5:.5 d5:.5 bb5:1 g5:1 | bb5:.5 a5:.5 g5:.5 f5:.5 eb5:2 | f5:.5 f5:.25 g5:.25 f5:.5 d5:.5 bb5:1 d6:1 | c6:.5 c6:.25 d6:.25 c6:.5 a5:.5 f5:2 | g5:.5 bb5:.5 eb6:1 d6:.5 c6:.5 a5:1 | bb5:1 f5:.5 f5:.5 bb5:1 _:1';
      const other = 'eb6:1 d6:.5 c6:.5 bb5:1 g5:1 | f5:1 bb5:.5 c6:.5 d6:2 | e6:1 d6:.5 c6:.5 bb5:1 g5:1 | a5:.5 bb5:.5 c6:1 f5:2 | eb6:1 d6:.5 c6:.5 bb5:1 g5:1 | f5:1 bb5:.5 c6:.5 d6:1 f6:1 | eb6:.5 d6:.5 c6:.5 bb5:.5 a5:.5 bb5:.5 c6:1 | bb5:2 _:2';
      s.bus({ level: -21.5, room: -12 }).play(whistle, [...tune(theme, { at: 16, vel: 0.75 }), ...tune(other, { at: 80, vel: 0.78 }), ...tune(theme, { at: 112, vel: 0.7, up: 12 })], { gate: 0.75, loose: 7 });
      s.bus({ level: -22.5, room: -13 }).play(xylophone, [...tune(theme, { at: 48, vel: 0.75 }), ...tune(theme, { at: 112, vel: 0.65 }), ...tune('bb5:.5 g5:.5 eb5:.5 g5:.5 bb5:1 g5:1 | a5:.5 f5:.5 c5:.5 f5:.5 a5:1 c6:1 | bb5:.5 g5:.5 eb5:1 c6:.5 a5:.5 f5:1 | bb5:1 f5:.5 f5:.5 d5:1 _:1 | bb5:1 _:3', { at: 144, vel: 0.75 })], { loose: 5 });
      s.bus({ level: -24, room: -13, pan: 0.25 }).play(REED, [...tune('d5:1 _:1 f5:1 _:1 | c5:1 _:1 f5:1 _:1 | bb4:1 _:1 d5:1 _:1 | g4:1 _:1 bb4:1 _:1 | d5:1 _:1 f5:1 _:1 | c5:1 _:1 a4:1 _:1 | g4:1 bb4:1 a4:1 c5:1 | d5:1 _:3', { at: 48, vel: 0.7 }), ...tune('g4+bb4:1 _:1 g4+bb4:1 _:1 | f4+bb4:1 _:1 f4+bb4:1 _:1 | g4+bb4:1 _:1 g4+bb4:1 _:1 | f4+a4:1 _:1 f4+a4:1 _:1 | g4+bb4:1 _:1 g4+bb4:1 _:1 | f4+bb4:1 _:1 f4+bb4:1 _:1 | g4+c5:1 _:1 f4+a4:1 _:1 | f4+bb4:1 _:3', { at: 80, vel: 0.6 })], { gate: 0.55, loose: 6 });
      s.bus({ level: -27, room: -12 }).play(CELLO, block(between(steps, 28, 40)[0], between(steps, 28, 40)[0].map(({ chord: c }) => [48 + c.bass]), { gate: 0.98 })).play(vibraphone, tune('bb5:1 _:3', { at: 160 }));
      s.bus({ level: -21.5, room: -18 }).drum(KICKS.soft, [...drums('X.......x.......', 4, 40), [160, 1]]);
      s.bus({ level: -25.5, room: -14 }).drum(SNARES.acoustic, drums('....x.-.....x.--|....x.-.-.--x.oo', 12, 40), { vel: 0.7 }).drum(clap(), drums('....x.......x...', 28, 40), { vel: 0.7 });
      s.bus({ level: -28.5, room: -14 }).drum(tambourine, drums('..x...x...x...x.', 12, 40), { pan: 0.3 }).drum(woodBlock, drums('x.o.x.o.x.o.x.o.', 4, 12), { pan: -0.4 }).drum(cowbell, [[78, 0.4], [79, 0.4]], { pan: 0.3 }).drum(rim, drums('....x.......x...', 4, 12));
      s.bus({ level: -29, room: -10 }).drum(CYMBALS.splash, [[16, 0.6], [48, 0.7], [80, 0.8], [112, 0.8], [160, 0.9]]);
    },
  },
];
