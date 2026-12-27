// The big moment: something enormous touches the glass that the whole world is standing in.
import { curve, type Mode, type Rng } from "../dsp";
import { finish, finishLoop, Tape } from "../tape";

/** Vibrations of the glass shell (frequency, loudness, decay). Irregular on purpose: a sphere on a foot is no bell. */
const SHELL: readonly Mode[] = [
  [43.6, 0.7, 3.4],
  [58.9, 0.6, 3],
  [87.3, 0.8, 4.2],
  [109.4, 0.55, 3.2],
  [146.2, 0.62, 4],
  [174.6, 0.75, 4.8],
  [221.5, 0.55, 3.6],
  [261.9, 0.62, 4.4],
  [342.1, 0.42, 3.4],
  [439.8, 0.4, 3.6],
  [571.3, 0.3, 3],
  [742.6, 0.26, 2.6],
  [968.2, 0.19, 2.1],
  [1271, 0.15, 1.7],
  [1684, 0.1, 1.3],
  [2230, 0.07, 0.95],
  [2960, 0.04, 0.7],
  [3910, 0.02, 0.45],
];

const WINDOW_PANES: readonly Mode[] = [[540, 0.5, 0.05], [905, 0.9, 0.06], [1490, 1, 0.05], [2320, 0.6, 0.04], [3650, 0.35, 0.025]];
const CROCKERY: readonly Mode[] = [[1910, 0.6, 0.16], [2870, 1, 0.2], [4420, 0.6, 0.13], [6900, 0.25, 0.07]];

/** Left and right get slightly different modes, so the ringing slowly turns around the listener. */
const detuned = (modes: readonly Mode[], factor: number) => modes.map(([f, a, d]) => [f * factor, a, d] as Mode);

/** Giant paw pads hit the globe: a soft but immense blow, then the entire glass world hums. */
export function* pawThump(rate: number, rng: Rng) {
  const sides: Tape[] = [];
  for (const side of [1, -1]) {
    const tape = new Tape(rate, 6.2, rng);
    const hit = 0.012;
    // The paw is soft: flesh first, then the pads spread out against the glass.
    tape.shock(hit, 0.016, 1.1);
    tape.strike(hit, [[36, 1, 0.5], [51, 0.9, 0.42], [77, 0.8, 0.3], [112, 0.7, 0.2], [163, 0.5, 0.14]], { gain: 1.1, contact: 0.006 });
    tape.burst(hit, { band: [55, 260], decay: 0.24, gain: 2.4, attack: 0.003 });
    tape.burst(hit, { band: [220, 1100], decay: 0.1, gain: 1.7, attack: 0.0015 });
    tape.burst(hit, { band: [900, 4200], decay: 0.035, gain: 0.5, attack: 0.0008 });
    for (const [later, level] of [[0.021, 0.7], [0.037, 0.45], [0.058, 0.3]]) {
      tape.burst(hit + later, { band: [130, 900], decay: 0.09, gain: 1.3 * level, attack: 0.004 });
    }
    tape.strike(hit, detuned(SHELL, 1 + 0.0021 * side), { gain: 0.42, contact: 0.0011 });
    tape.strike(hit + 0.024, detuned(SHELL, 1 - 0.0016 * side), { gain: 0.16, contact: 0.0016 });
    // Every window and every glass in the hotel answers.
    let t = 0.05;
    while (t < 1.25) {
      const level = 0.16 * (1 - t / 1.35) ** 1.6;
      tape.strike(t + 0.004 * rng.next(), WINDOW_PANES, { gain: level * rng.range(0.4, 1), contact: 0.0004, spread: 0.08 });
      if (rng.next() < 0.5) tape.strike(t + 0.012 * rng.next(), CROCKERY, { gain: 0.45 * level * rng.range(0.3, 1), contact: 0.0002, spread: 0.12 });
      t += rng.range(0.022, 0.05) * (1 + t);
    }
    // The pads slide down a little: a rubbery squeak on glass.
    tape.creak(0.62, 1.22, {
      rate: curve([[0, 92], [0.25, 148], [0.58, 104]]),
      modes: [[296, 0.8, 0.03], [468, 1, 0.034], [910, 0.45, 0.02], [1430, 0.2, 0.014]],
      gain: curve([[0, 0], [0.12, 0.028], [0.38, 0.022], [0.58, 0]]),
      jitter: 0.07,
    });
    sides.push(tape.saturate(1.1));
    yield;
  }
  return finish(sides, 1.5);
}

/** The blizzard inside the globe: wind that circles the listener, with ice ticking against glass. Loops. */
export function* blizzardLoop(rate: number, rng: Rng) {
  const seconds = 8;
  const overlap = 1.2;
  const total = seconds + overlap;
  const sides: Tape[] = [];
  for (const shift of [0, 0.5]) {
    const tape = new Tape(rate, total, rng);
    // Whole numbers of turns per loop, so that the seam lands on the same phase.
    const turn = (t: number, times: number) => 0.5 + 0.5 * Math.sin(2 * Math.PI * ((times * t) / seconds + shift));
    const gust = (t: number) => 0.62 + 0.38 * Math.sin(2 * Math.PI * ((2 * t) / seconds + 0.1)) * Math.sin(2 * Math.PI * ((3 * t) / seconds + 0.4));
    tape.noise(0, total, { center: (t) => 300 + 420 * turn(t, 5) * gust(t), q: 3.6, gain: (t) => 0.62 * gust(t) * (0.16 + 0.84 * turn(t, 5)) });
    // The wind howls round the corners of the house: narrow, wandering whistles.
    tape.noise(0, total, { center: (t) => 640 + 760 * turn(t, 4) * gust(t), q: 11, gain: (t) => 0.42 * gust(t) * turn(t, 4) ** 1.5 });
    tape.noise(0, total, { center: (t) => 1150 + 900 * turn(t, 3), q: 14, gain: (t) => 0.13 * gust(t) * turn(t, 3) ** 2 });
    tape.noise(0, total, { center: 130, q: 0.8, gain: (t) => 0.6 * gust(t) * (0.5 + 0.5 * turn(t, 3)) });
    tape.noise(0, total, { center: 3600, q: 0.5, gain: (t) => 0.02 + 0.045 * gust(t) * turn(t, 5) });
    tape.grains(0, total, { rate: (t) => 40 + 190 * turn(t, 5), band: [2600, 9500], decay: [0.004, 0.03], gain: (t) => 0.1 + 0.16 * turn(t, 5), contrast: 2.5 });
    sides.push(tape);
    yield;
  }
  return finishLoop(sides, overlap);
}

/** Loose things in the room knock and clink while the globe is shaken. Loops. */
export function rattleLoop(rate: number, rng: Rng) {
  const seconds = 6;
  const tape = new Tape(rate, seconds + 0.6, rng);
  const wood: Mode[] = [[142, 0.9, 0.08], [236, 1, 0.07], [419, 0.6, 0.045], [820, 0.3, 0.025]];
  const rings: Mode[] = [[2280, 0.6, 0.09], [3570, 0.9, 0.08], [5630, 0.5, 0.05]];
  // Three swings per loop, like things rolling from one wall to the other.
  const swing = (t: number) => 0.18 + 0.82 * Math.abs(Math.sin((Math.PI * 3 * t) / seconds)) ** 1.4;
  const scatter = (perSecond: number, modes: readonly Mode[], gain: number, contact: number) => {
    let t = rng.wait(perSecond);
    while (t < seconds) {
      if (rng.next() < swing(t)) tape.strike(t, modes, { gain: gain * rng.next() ** 1.5, contact, spread: 0.13 });
      t += rng.wait(perSecond);
    }
  };
  scatter(15, WINDOW_PANES, 0.5, 0.0004);
  scatter(12, CROCKERY, 0.36, 0.0002);
  scatter(7, wood, 1, 0.0022);
  scatter(9, rings, 0.2, 0.0002);
  return finishLoop(tape, 0.6);
}

/** The storm lies down: a long breath out, glitter sinking on glass, and one last creak of the roof. */
export function settle(rate: number, rng: Rng) {
  const sides = [0, 1].map((side) => {
    const tape = new Tape(rate, 5.6, rng);
    tape.noise(0, 4.2, { center: curve([[0, 760], [1.6, 420], [4, 210]]), q: 1.3, gain: curve([[0, 0], [0.35, 0.16], [1.6, 0.07], [4.1, 0]]) });
    let t = 0.1;
    while (t < 4.4) {
      const fade = (1 - t / 4.6) ** 1.3;
      const f = (3400 - 380 * t) * rng.logRange(0.6, 1.8);
      tape.strike(t, [[f, 1, rng.range(0.06, 0.3)], [f * 2.76, 0.3, 0.07]], { gain: 0.085 * fade * rng.next() ** 2, contact: 0.00015 });
      t += rng.wait(4 + 60 * fade);
    }
    const creak = 2.3 + side * 0.012;
    tape.creak(creak, creak + 0.9, {
      rate: curve([[0, 34], [0.35, 58], [0.85, 27]]),
      modes: [[182, 0.7, 0.05], [334, 1, 0.045], [560, 0.7, 0.035], [980, 0.3, 0.02]],
      gain: curve([[0, 0], [0.25, 0.034], [0.5, 0.027], [0.88, 0]]),
      jitter: 0.14,
    });
    return tape;
  });
  return finish(sides, 0.8);
}

/** The bell was heard. Everything holds its breath, and the glass begins to sing very quietly. */
export function anticipation(rate: number, rng: Rng) {
  const sides = [1, -1].map((side) => {
    const tape = new Tape(rate, 3.6, rng);
    const swell = curve([[0, 0], [1.9, 1], [2.6, 0.8], [3.5, 0]]);
    for (const [f, level] of [[174.6, 0.3], [261.6, 0.34], [392, 0.3], [523.3, 0.2], [784, 0.14], [1174.7, 0.07]]) {
      const wobble = rng.range(0.7, 1.6);
      const pitch = f * (1 + 0.0014 * side);
      tape.tone(0, 3.6, pitch, (t) => level * swell(t) * (0.8 + 0.2 * Math.sin(2 * Math.PI * wobble * t + side)));
    }
    // A nose the size of a car sniffs, twice.
    for (const [when, level] of [[0.55, 0.3], [1.12, 0.42]]) {
      tape.noise(when, when + 0.42, { center: curve([[0, 380], [0.3, 900], [0.4, 700]]), q: 1.1, gain: curve([[0, 0], [0.22, level], [0.31, level * 0.8], [0.4, 0]]) });
    }
    return tape;
  });
  return finish(sides, 0.6);
}

/** The clock is wound back: a rattling ratchet, wheels that whirr, and a small sigh of the spring. */
export function clockRewind(rate: number, rng: Rng) {
  const tape = new Tape(rate, 3, rng);
  const pawl: Mode[] = [[720, 0.4, 0.024], [1650, 0.8, 0.02], [2940, 1, 0.017], [4600, 0.6, 0.012], [6900, 0.3, 0.008]];
  const speed = curve([[0, 7], [0.5, 26], [1.3, 38], [1.9, 24], [2.25, 6]]);
  let t = 0.01;
  let tooth = 0;
  while (t < 2.2) {
    const accent = tooth++ % 6 === 0 ? 1 : 0.6;
    tape.strike(t, pawl, { gain: 0.45 * accent * rng.range(0.8, 1), contact: 0.0002, spread: 0.02 });
    t += rng.range(0.96, 1.04) / speed(t);
  }
  tape.noise(0.1, 2.3, { center: (s) => 260 + 22 * speed(s), q: 3, gain: (s) => 0.0032 * speed(s) });
  // The strike spring sounds in the other direction: it swells up instead of dying away.
  for (const [f, level] of [[523.3, 0.12], [659.3, 0.07], [1046.5, 0.08], [1568, 0.04]]) {
    tape.tone(0.3, 2.26, (s) => f * (1.012 - 0.006 * s), (s) => level * 10 ** (1.7 * (s / 1.96 - 1)) * Math.min(1, (1.96 - s) / 0.02));
  }
  tape.strike(2.28, [[190, 0.8, 0.09], [430, 0.7, 0.05], [1240, 0.6, 0.03], [2700, 0.4, 0.02]], { gain: 0.9, contact: 0.0009 });
  return finish(tape, 0.3);
}

/** The first tick of the evening again: one warm chord on glass, like a slow blink. */
export function farewell(rate: number, rng: Rng) {
  const sides = [1, -1].map((side) => {
    const tape = new Tape(rate, 4.2, rng);
    for (const [i, f] of [174.6, 261.6, 349.2, 440, 698.5].entries()) {
      const glass: Mode[] = [[f * (1 + 0.0009 * side), 1, 3.2], [f * 2.76, 0.12, 0.7], [f * 5.4, 0.04, 0.25]];
      tape.strike(0.02 + i * 0.085, glass, { gain: 0.5 / (1 + i * 0.25), contact: 0.0016 });
    }
    return tape;
  });
  return finish(sides, 1.2);
}

