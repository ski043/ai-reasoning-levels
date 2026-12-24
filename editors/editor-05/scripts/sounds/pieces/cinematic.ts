import { RATE } from '../../../shared/audio/dsp.ts';
import { CYMBALS, KICKS, taiko, tambourine, tom } from '../drums.ts';
import { BRASS, CELLO, CHOIR, fall, GLASS, PAD, reverse, rise, STACCATO, STRINGS, SUB_BASS, VOWEL } from '../patches.ts';
import { above, arpeggio, bassline, block, changes, tune, voicings } from '../score.ts';
import { Dice, piano, tubularBell } from '../synth.ts';
import { between, drums, type Piece } from './piece.ts';

const felt = piano({ felt: 0.7 });
const grand = piano({ felt: 0.15, release: 0.5 });
/** A cymbal played backwards leads into the next part. */
const swell = reverse(CYMBALS.crash(new Dice(5)));
const SWELL = swell.l.length / RATE;

export const CINEMATIC: Piece[] = [
  {
    id: 'music-open-sky', name: 'Open Sky', group: 'Cinematic', bpm: 76, bars: 29, joints: [4, 12, 20],
    song: { room: { seconds: 3.4, size: 1.25, damp: 0.38, before: 0.025 }, echo: { beats: 0.75, again: 0.4 }, tail: 5 }, finish: { loud: -15.5, glue: 0.4 },
    write: (s) => {
      const a = 'Bm7 | Gmaj7 | D | A | Bm7 | Gmaj7 | D/F# | A';
      const b = 'G | A | Bm7 | D/F# | G | A | D | D/F#';
      const steps = changes(`Bm7 | Gmaj7 | D | A | ${a} | ${b} | ${b} | Dadd9`);
      const v = voicings(steps, { low: 57, high: 74, count: 3 });
      const body = between(steps, 0, 28);
      s.bus({ level: -21, room: -9, echo: -13 }).play(felt, arpeggio(body[0], body[1](v), '0 2 1 2 0+ 2 1 2', { vel: 0.52, gate: 1.8 }), { loose: 7 }).play(felt, block(steps, steps.map(({ chord: c }) => [36 + c.bass - (c.bass > 9 ? 12 : 0), 48 + c.bass - (c.bass > 9 ? 12 : 0)]), { vel: 0.55 }), { loose: 7 }).play(felt, block(steps.slice(-1), v.slice(-1), { vel: 0.5 }), { strum: 50 });
      const first = 'f#5:3 d5:1 | b4:3 d5:1 | f#5:2 a5:2 | e5:4 | f#5:3 a5:1 | b5:3 a5:1 | a5:2 f#5:2 | e5:4';
      const second = 'b5:3 a5:1 | c#6:3 a5:1 | d6:3 c#6:1 | a5:4 | b5:2 d6:2 | e6:3 c#6:1 | d6:3 a5:1 | f#5:4';
      s.bus({ level: -21.5, room: -7 }).play(STRINGS, [...tune(first, { at: 16, vel: 0.6 }), ...tune(second, { at: 48, vel: 0.72 }), ...tune(second, { at: 80, vel: 0.85, up: 0 }), ...tune('d6:4', { at: 112, vel: 0.7 })], { gate: 1.05 });
      const [late, pick] = between(steps, 8, 29);
      s.bus({ level: -23, room: -8, ride: [[32, -9], [48, -2], [80, 0]] }).play(CELLO, late.map(({ t, d, chord: c }) => ({ t, d, n: 36 + c.bass, v: 0.8 }))).play(CELLO, block(late, pick(voicings(steps, { low: 50, high: 66, count: 3, tune: block(steps, v) })), { vel: 0.55, gate: 1 }));
      s.bus({ level: -25, room: -6, eq: VOWEL }).play(CHOIR, block(between(steps, 20, 29)[0], voicings(between(steps, 20, 29)[0], { low: 60, high: 76, count: 3 }), { vel: 0.7, gate: 1 }));
      s.bus({ level: -23.5, room: -10 }).play(BRASS, block(between(steps, 20, 28)[0], between(steps, 20, 28)[0].map(({ chord: c }) => [48 + c.bass, above(c.bass === c.root ? (c.root + 7) % 12 : c.root, 49 + c.bass)]), { vel: 0.6, gate: 0.95 }));
      s.bus({ level: -20, room: -9 }).drum(taiko(58), [...drums('X.........o.x...|X.....x...o.x.x.', 12, 20), ...drums('X.....x...x.x...|X.....x.o.x.x.xx', 20, 28), [112, 1]], { kick: true }).drum(tom, drums('....o.......o...', 20, 28), { pan: 0.3 });
      s.bus({ level: -28, room: -8 }).drum(tambourine, drums('....x.......x...', 20, 28)).drum(CYMBALS.crash, [[48, 0.7], [80, 1], [96, 0.7], [112, 0.9]]).sound(swell, 48 - SWELL * (76 / 60), 0.7).sound(swell, 80 - SWELL * (76 / 60), 0.9).sound(swell, 112 - SWELL * (76 / 60), 0.8);
      s.bus({ level: -27, room: -12, low: 120 }).play(PAD, block(steps, voicings(steps, { low: 52, high: 69, count: 4, tune: block(steps, v) }), { gate: 1 }));
    },
  },
  {
    id: 'music-the-long-climb', name: 'The Long Climb', group: 'Cinematic', bpm: 96, bars: 33, joints: [8, 16, 24],
    song: { room: { seconds: 2.8, size: 1.2, damp: 0.35, before: 0.02 }, tail: 4.5 }, finish: { loud: -14.5, glue: 0.6 },
    write: (s) => {
      const a = 'Cm | Ab | Eb | Bb | Cm | Ab | Fm | G';
      const steps = changes(`${a} | ${a} | ${a} | ${a} | Cm`);
      const v = voicings(steps, { low: 55, high: 72, count: 3 });
      const body = between(steps, 0, 32);
      s.bus({ level: -21, room: -12, ride: [[0, -6], [32, -1], [64, 0]] }).play(STACCATO, arpeggio(body[0], body[1](v), '0 1 2 1 0 1 2 1 0 1 2 0+ 2 1 2 1', { step: 0.25, vel: 0.62, accent: 0.2, gate: 0.7 }), { loose: 4 }).play(STACCATO, [48, 55, 60, 63, 67].map((n) => ({ t: 128, d: 0.4, n, v: 1 })));
      s.bus({ level: -21.5, room: -12, ride: [[32, -4], [64, 0]] }).play(STACCATO, bassline(between(steps, 8, 32)[0], '1! 1 1 1 1! 1 1 5', { low: 36, vel: 0.75, gate: 0.6 }), { loose: 4 });
      const theme = 'c5:3 d5:1 | eb5:3 c5:1 | g5:3 f5:1 | d5:4 | c5:2 g5:2 | ab5:3 g5:1 | f5:2 ab5:2 | g5:4';
      const top = 'g5:3 ab5:1 | c6:3 bb5:1 | g5:2 bb5:2 | f5:4 | eb6:3 d6:1 | c6:3 ab5:1 | c6:2 ab5:2 | b5:4';
      s.bus({ level: -21, room: -8 }).play(STRINGS, [...tune(theme, { at: 64, vel: 0.75 }), ...tune(top, { at: 96, vel: 0.85 }), ...tune('c6:4', { at: 128, vel: 0.6 })], { gate: 1.04 });
      s.bus({ level: -20.5, room: -9 }).play(BRASS, [...tune(theme, { at: 96, vel: 0.85, up: -12 }), ...block(between(steps, 16, 33)[0], between(steps, 16, 33)[0].map(({ chord: c }) => [36 + c.bass, 43 + c.bass]), { vel: 0.7, gate: 0.96 })]);
      s.bus({ level: -25, room: -7, eq: VOWEL, ride: [[64, -6], [96, 0]] }).play(CHOIR, block(between(steps, 16, 33)[0], voicings(between(steps, 16, 33)[0], { low: 60, high: 75, count: 3 }), { vel: 0.8, gate: 1 }));
      s.bus({ level: -23, high: 300 }).play(SUB_BASS, block(between(steps, 8, 33)[0], between(steps, 8, 33)[0].map(({ chord: c }) => [24 + c.bass + (c.bass < 5 ? 12 : 0)]), { vel: 0.8 }));
      s.bus({ level: -19, room: -9 }).drum(taiko(55), [[0, 0.9], [16, 0.9], ...drums('X.......x.......', 8, 16), ...drums('X..x..x.X..x..x.', 16, 24), ...drums('X.oxo.x.X.oxo.xx', 24, 32), [128, 1]], { kick: true });
      s.bus({ level: -23.5, room: -9 }).drum(taiko(92), [...drums('....x..o....x.oo', 16, 24), ...drums('..o.x.oo..o.x.xx', 24, 32)], { pan: 0.35 }).drum(tom, drums('......o.......o.', 16, 32), { pan: -0.4 });
      s.bus({ level: -27.5, room: -8 }).drum(CYMBALS.crash, [[64, 0.9], [96, 1], [112, 0.7], [128, 1]]).sound(swell, 64 - SWELL * 1.6, 0.8).sound(swell, 96 - SWELL * 1.6, 0.9).sound(swell, 128 - SWELL * 1.6, 0.9).sound(rise(4.8, s.dice, 200, 5000), 88.2, 0.6);
      s.bus({ level: -26, room: -8 }).play(tubularBell, [{ t: 0, d: 4, n: 60, v: 0.5 }, { t: 16, d: 4, n: 60, v: 0.5 }, { t: 32, d: 4, n: 60, v: 0.6 }, { t: 128, d: 4, n: 60, v: 0.7 }]);
    },
  },
  {
    id: 'music-slow-tide', name: 'Slow Tide', group: 'Cinematic', bpm: 66, bars: 25, joints: [8, 16, 24],
    song: { room: { seconds: 4.6, size: 1.4, damp: 0.42, before: 0.035 }, echo: { beats: 1.5, again: 0.4, bright: 2600 }, tail: 6 }, finish: { loud: -17, fade: 2 },
    write: (s) => {
      const a = 'Em | Em/D | Cmaj7 | G/B | Am7 | Em/G | Fmaj7 | B7sus4 B7';
      const steps = changes(`${a} | ${a} | Cmaj7 | D | G/B | Em | Cmaj7 | Am7 | B7sus4 | B7 | Em9`);
      const melody = [
        ...tune('b4:3 e5:1 | f#5:4 | g5:3 e5:1 | d5:4 | c5:2 e5:2 | b4:4 | a4:2 c5:2 | e5:2 d#5:2', { vel: 0.55 }),
        ...tune('b5:3 g5:1 | f#5:4 | e5:2 g5:2 | d5:4 | c5:2 e5:2 | g5:4 | a5:2 e5:2 | e5:2 d#5:2', { at: 32, vel: 0.6 }),
        ...tune('g5:4 | a5:4 | b5:3 g5:1 | e5:4 | g5:2 e5:2 | c6:4 | b5:4 | a5:2 f#5:2 | e5:4', { at: 64, vel: 0.62 }),
      ];
      const v = voicings(steps, { low: 52, high: 69, count: 3 });
      s.bus({ level: -20.5, room: -7, echo: -14 }).play(grand, arpeggio(steps.slice(0, -1), v.slice(0, -1), '. 0 1 2 . 1 2 1', { step: 0.5, vel: 0.36, gate: 2.5 }), { loose: 14 }).play(grand, block(steps, steps.map(({ chord: c }) => [36 + c.bass - (c.bass > 9 ? 12 : 0)]), { vel: 0.5 }), { loose: 10 }).play(grand, melody, { gate: 1.6, loose: 14 });
      s.bus({ level: -24, room: -7, ride: [[0, -9], [32, 0], [96, 0]] }).play(CELLO, steps.map(({ t, d, chord: c }) => ({ t, d, n: 36 + c.bass, v: 0.75 }))).play(CELLO, tune('e4:4 | d4:4 | e4:4 | d4:4 | c4:4 | b3:4 | c4:4 | f#4:4 | e4:4 | f#4:4 | g4:4 | g4:4 | e4:4 | e4:4 | e4:4 | d#4:4 | b3:4', { at: 32, vel: 0.65 }), { gate: 1.02 });
      s.bus({ level: -25.5, room: -6, ride: [[32, -8], [64, 0]] }).play(STRINGS, block(between(steps, 8, 25)[0], voicings(between(steps, 8, 25)[0], { low: 62, high: 79, count: 3, tune: melody }), { vel: 0.55, gate: 1.04 }));
      s.bus({ level: -29, room: -5, echo: -9 }).play(GLASS, block(steps, voicings(steps, { low: 67, high: 84, count: 3, tune: melody }), { vel: 0.5, gate: 0.9 }));
      s.bus({ level: -27, room: -8 }).drum(KICKS.deep, [[64, 0.6], [72, 0.5], [80, 0.6], [88, 0.6], [96, 0.5]]).drum(CYMBALS.soft, [[64, 0.5], [96, 0.4]]).sound(swell, 64 - SWELL * 1.1, 0.4).sound(fall(3.5, s.dice, 2500, 200), 64, 0.3);
    },
  },
];
