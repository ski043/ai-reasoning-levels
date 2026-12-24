import { HATS, KICKS, SNARES, rim } from '../drums.ts';
import { BODY, NYLON, SOFT_LEAD, SUB_BASS } from '../patches.ts';
import { arpeggio, bassline, block, changes, shift, tune, voicings } from '../score.ts';
import { electricPiano, musicBox, uprightBass, vibraphone } from '../synth.ts';
import { between, drums, type Piece } from './piece.ts';

const wurli = electricPiano({ bark: 0.9 });

export const LOFI: Piece[] = [
  {
    id: 'music-rooftop-evening', name: 'Rooftop Evening', group: 'Lo-fi', bpm: 82, bars: 28, joints: [4, 12, 20],
    song: { swing: 0.6, room: { seconds: 1.2, damp: 0.6 }, echo: { beats: 0.75, again: 0.35, bright: 2000 }, tail: 4 }, finish: { loud: -16, glue: 0.6, tilt: -1.5 },
    write: (s) => {
      const a = 'Fmaj9 | Em7b5 A7b9 | Dm9 | Cm9 F13 | Bbmaj9 | Am7 D7b9 | Gm9 | C13';
      const steps = changes(`Fmaj9 | Em7b5 A7b9 | Dm9 | Cm9 F13 | ${a} | ${a} | Bbmaj9 | Am7 D7b9 | Gm9 | C13 | Bbmaj9 | Am7 D7b9 | Gm9 C13 | Fmaj9`);
      const first = '_:1 c5:.5 e5:.5 g5:1.5 e5:.5 | d5:1 _:1 c#5:1 e5:.5 g5:.5 | f5:1.5 e5:.5 c5:2 | _:1 d5:.5 eb5:.5 d5:1 a4:1 | c5:1.5 d5:.5 f5:1 a5:1 | g5:1.5 e5:.5 f#5:1 eb5:1 | d5:1.5 bb4:.5 a4:2 | _:2 e5:.5 d5:.5 a4:1';
      const second = 'a5:1 g5:.5 e5:.5 c5:2 | bb4:.5 d5:.5 g5:1 e5:.5 c#5:.5 bb4:1 | a4:1.5 c5:.5 e5:1 f5:1 | g5:1 eb5:1 d5:.5 c5:.5 a4:1 | _:1 d5:.5 f5:.5 a5:1.5 f5:.5 | e5:1 c5:1 c5:.5 eb5:.5 f#5:1 | f5:1.5 d5:.5 bb4:2 | a4:1.5 bb4:.5 d5:1 e5:1';
      const v = voicings(steps, { low: 53, high: 70, count: 4, tune: [...tune(first, { at: 16 }), ...tune(second, { at: 48 })] });
      const keys = s.bus({ level: -20.5, room: -16, wow: 1, high: 5200, chorus: 0.25, ride: [[0, -3], [16, 0]] });
      keys.play(wurli, block(steps.slice(0, -1), v.slice(0, -1), { rhythm: 'x=====.o==..x=o=', vel: 0.55, gate: 1 }), { strum: 9, loose: 12 }).play(wurli, block(steps.slice(-1), v.slice(-1), { vel: 0.5 }), { strum: 45 });
      s.bus({ level: -23, room: -10, echo: -11, wow: 0.7, high: 6500 }).play(vibraphone, [...tune(first, { at: 16, vel: 0.62 }), ...tune('_:4 | _:4 | _:4 | _:2 e5:.5 d5:.5 a4:1 | c5:1.5 d5:.5 f5:1 a5:1 | g5:1.5 e5:.5 f#5:1 eb5:1 | d5:1 bb4:1 a4:1 bb4:1 | c5:4', { at: 80, vel: 0.6 })], { loose: 14 });
      s.bus({ level: -23.5, room: -12, echo: -12, wow: 0.7, high: 4200, eq: BODY }).play(NYLON, [...tune(second, { at: 48, vel: 0.66 }), ...tune('a5:1 g5:.5 f5:.5 d5:2 | g5:1 e5:1 f#5:.5 eb5:.5 c5:1 | bb4:1.5 d5:.5 f5:1 a5:1 | g5:2 _:2', { at: 80, vel: 0.6 })], { loose: 14 });
      s.bus({ level: -20.5, high: 900, room: -34 }).play(uprightBass, bassline(steps.slice(0, -1).filter(({ t }) => t >= 16), '1 = = 1 5 = 8 7', { low: 29, vel: 0.78 }), { loose: 8 }).play(uprightBass, [{ t: 108, d: 4, n: 29, v: 0.7 }]);
      s.bus({ level: -20.5, high: 5200, room: -28, drive: 1.6 }).drum(KICKS.dusty, drums('X......xo.x.....|X......x..x..o..', 4, 27), { kick: true });
      s.bus({ level: -22.5, high: 6000, room: -20, drive: 1.4 }).drum(SNARES.dusty, drums('....X..-.-..X...|....X..-.o..X..-', 4, 27), { late: 9 });
      s.bus({ level: -31.5, high: 8500, room: -26 }).drum(HATS.dusty, drums('x.o-x.ox-.o-x.o.', 4, 27), { loose: 5, pan: 0.2 });
      s.dust(-38);
    },
  },
  {
    id: 'music-last-train', name: 'Last Train', group: 'Lo-fi', bpm: 74, bars: 25, joints: [4, 12, 20],
    song: { swing: 0.58, room: { seconds: 1.8, damp: 0.55 }, echo: { beats: 0.75, again: 0.42, bright: 1900 }, tail: 4 }, finish: { loud: -16.5, glue: 0.5, tilt: -1 },
    write: (s) => {
      const a = 'Am9 | Fmaj9 | Cmaj9 | Em7 | Am9 | Fmaj9 | Dm9 | E7#9';
      const steps = changes(`Am9 | Fmaj9 | Cmaj9 | Em7 | ${a} | ${a} | Am9 | Fmaj9 | Cmaj9 | Em7 | Am9`);
      const v = voicings(steps, { low: 52, high: 69, count: 4 });
      s.bus({ level: -21, room: -14, wow: 0.9, high: 4800, eq: BODY, width: 1.2 }).play(NYLON, arpeggio(steps.slice(0, -1), v.slice(0, -1), '0 . 2 1 . 3 2 . 1 . 3 2 . 1 2 .', { step: 0.25, vel: 0.62, gate: 5 }), { loose: 11 }).play(NYLON, block(steps.slice(-1), v.slice(-1), { vel: 0.5 }), { strum: 60 });
      const lead = '_:1 e5:.5 g5:.5 b5:1 a5:1 | g5:1.5 e5:.5 c5:2 | _:1 d5:.5 e5:.5 g5:1 e5:1 | d5:1.5 b4:.5 g4:2 | _:1 c5:.5 e5:.5 b5:1.5 g5:.5 | a5:1 g5:.5 e5:.5 c5:2 | f5:1.5 e5:.5 c5:1 a4:1 | g#4:1 b4:1 d5:1 g5:1';
      s.bus({ level: -26, room: -8, wow: 0.8, high: 3000, chorus: 0.4 }).play(wurli, block(steps, voicings(steps, { low: 57, high: 74, count: 4, tune: [...tune(lead, { at: 48 }), ...block(steps, v)] }), { vel: 0.4 }), { strum: 25, loose: 15 });
      s.bus({ level: -22, room: -9, echo: -9, wow: 1 }).play(SOFT_LEAD, [...tune(lead, { at: 48, vel: 0.68 }), ...tune('_:1 e5:.5 g5:.5 b5:1 a5:1 | g5:1.5 e5:.5 c5:2 | _:1 d5:.5 e5:.5 g5:1 e5:1 | d5:4', { at: 80, vel: 0.6 })], { gate: 0.96, loose: 14 });
      s.bus({ level: -28, room: -6, echo: -8 }).play(musicBox, shift(tune('b5:1 _:3 | _:2 g5:1 _:1 | e6:1 _:3 | _:2 d6:.5 b5:.5 _:1 | b5:1 _:3 | _:2 g5:1 _:1 | f5:1 _:3 | _:4', { vel: 0.5 }), 16), { loose: 16 });
      s.bus({ level: -20.5, high: 500 }).play(SUB_BASS, bassline(between(steps, 4, 24)[0], '1 = = = 1 = 5 =', { low: 28, vel: 0.8 }), { loose: 6 }).play(SUB_BASS, [{ t: 96, d: 3.6, n: 33, v: 0.6 }]);
      s.bus({ level: -20.5, high: 4200, room: -30, drive: 1.5 }).drum(KICKS.dusty, drums('X.....x...x.....|X.....x....x..o.', 4, 24), { kick: true });
      s.bus({ level: -24, high: 5200, room: -14 }).drum(rim, drums('....X.......X...|....X.......X..o', 4, 12), { late: 10, vel: 0.9 }).drum(SNARES.dusty, drums('....X..-....X...|....X..-.-..X..-', 12, 24), { late: 10 });
      s.bus({ level: -32.5, high: 8000, room: -26 }).drum(HATS.dusty, drums('o.x.o.x-o.x.o-x.', 4, 24), { loose: 6, pan: -0.2 });
      s.dust(-36);
    },
  },
];
