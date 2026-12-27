// Things that hands and feet do in the room. Each function paints one take; the random numbers
// make every take a little different.
import { curve, type Mode, type Rng } from "../dsp";
import { finish, Tape } from "../tape";

/** Vibrations of the plank floor on its joists. */
const FLOOR: readonly Mode[] = [
  [78, 0.4, 0.12],
  [126, 0.75, 0.11],
  [198, 1, 0.085],
  [305, 0.95, 0.065],
  [462, 0.8, 0.05],
  [735, 0.55, 0.035],
  [1180, 0.35, 0.022],
  [1870, 0.2, 0.014],
];

const OLD_WOOD: readonly Mode[] = [
  [310, 0.5, 0.03],
  [520, 1, 0.035],
  [845, 0.7, 0.026],
  [1290, 0.45, 0.02],
  [2150, 0.22, 0.012],
];

/** A heel lands, the sole rolls down, and now and then the plank complains. */
export function stepWood(rate: number, rng: Rng) {
  const tape = new Tape(rate, 0.62, rng);
  const roll = rng.range(0.085, 0.125);
  tape.strike(0.004, FLOOR, { gain: 1, contact: rng.range(0.0009, 0.0016), spread: 0.07 });
  tape.burst(0.003, { band: [900, 5200], decay: 0.02, gain: 0.7 });
  tape.burst(0.004, { band: [180, 900], decay: 0.05, gain: 0.9 });
  tape.strike(roll, FLOOR, { gain: rng.range(0.28, 0.42), contact: 0.0032, spread: 0.09 });
  tape.burst(roll - 0.004, { band: [500, 3400], decay: 0.06, gain: 0.3, attack: 0.006 });
  if (rng.next() < 0.45) {
    const pitch = rng.range(70, 120);
    tape.creak(roll + 0.02, roll + rng.range(0.14, 0.26), {
      rate: curve([[0, pitch], [0.12, pitch * 1.5], [0.25, pitch * 1.2]]),
      modes: OLD_WOOD,
      gain: curve([[0, 0], [0.05, 0.09], [0.12, 0.06], [0.24, 0]]),
    });
  }
  return finish(tape.saturate(2.2));
}

/** Carpet swallows the click; a dull thud and a brush of wool remain. */
export function stepRug(rate: number, rng: Rng) {
  const tape = new Tape(rate, 0.5, rng);
  const roll = rng.range(0.09, 0.13);
  tape.strike(0.004, FLOOR, { gain: 0.8, contact: 0.0058, spread: 0.08 });
  tape.burst(0.002, { band: [110, 620], decay: 0.085, gain: 1.1, attack: 0.005 });
  tape.strike(roll, FLOOR, { gain: 0.3, contact: 0.007, spread: 0.08 });
  tape.burst(roll, { band: [110, 700], decay: 0.08, gain: 0.35, attack: 0.008 });
  tape.noise(0.01, 0.3, {
    center: 1700 * rng.range(0.85, 1.2),
    q: 0.6,
    gain: curve([[0, 0], [0.03, 0.09], [0.08, 0.035], [0.14, 0.08], [0.28, 0]]),
  });
  return finish(tape.saturate(2));
}

/** Cold dry snow: thousands of ice crystals break, first under the heel, then under the ball of the foot. */
export function stepSnow(rate: number, rng: Rng) {
  const tape = new Tape(rate, 0.72, rng);
  const ball = rng.range(0.2, 0.25);
  const press = curve([[0, 0], [0.035, 1], [0.13, 0.3], [ball - 0.02, 0.12], [ball + 0.05, 0.85], [ball + 0.16, 0.25], [0.52, 0]]);
  // The crunch is grainy at two sizes: big cracks and a fine fizz of small ones.
  tape.grains(0.005, 0.56, { rate: (t) => 60 + 420 * press(t), band: [420, 1900], decay: [0.004, 0.017], gain: (t) => 0.75 * press(t), contrast: 2.4 });
  tape.grains(0.005, 0.58, { rate: (t) => 150 + 2300 * press(t), band: [1700, 7200], decay: [0.0012, 0.006], gain: (t) => 0.42 * press(t), contrast: 2 });
  tape.noise(0, 0.6, { center: 1150, q: 0.5, gain: (t) => 0.11 * press(t) });
  tape.noise(0, 0.6, { center: 210, q: 0.8, gain: (t) => 0.42 * press(t) });
  // Very cold snow squeaks: crystals slip in step, a few hundred times a second.
  const squeak = rng.range(230, 330);
  tape.creak(ball, ball + 0.17, {
    rate: curve([[0, squeak], [0.1, squeak * 1.35], [0.17, squeak * 1.2]]),
    modes: [[690, 0.6, 0.012], [1240, 1, 0.01], [2080, 0.5, 0.006]],
    gain: curve([[0, 0], [0.05, 0.1], [0.11, 0.08], [0.17, 0]]),
    jitter: 0.3,
  });
  return finish(tape);
}

/** Bakelite and brass wall switch of the 1930s: the spring loads, then the toggle snaps over. */
function toggle(rate: number, rng: Rng, brightness: number) {
  const tape = new Tape(rate, 0.34, rng);
  const bakelite: Mode[] = [
    [176, 0.26, 0.06],
    [424, 0.36, 0.045],
    [930 * brightness, 0.7, 0.032],
    [1710 * brightness, 1, 0.026],
    [2690 * brightness, 0.9, 0.02],
    [4180 * brightness, 0.75, 0.014],
    [6350 * brightness, 0.45, 0.009],
  ];
  const spring: Mode[] = [[2480, 0.3, 0.05], [3910, 0.22, 0.04], [5230, 0.12, 0.03]];
  const snap = 0.052 * rng.range(0.9, 1.15);
  tape.burst(0.003, { band: [1500, 6000], decay: 0.012, gain: 0.07 });
  tape.strike(0.004, bakelite, { gain: 0.13, contact: 0.0006, spread: 0.02 });
  tape.strike(snap, bakelite, { gain: 1, contact: 0.00013, spread: 0.015 });
  tape.burst(snap, { band: [900, 7500], decay: 0.011, gain: 0.5 });
  tape.strike(snap + 0.0006, spring, { gain: 0.5, spread: 0.02 });
  // The contact bounces once before it rests.
  tape.strike(snap + rng.range(0.0085, 0.0115), bakelite, { gain: 0.27, contact: 0.0003, spread: 0.02 });
  return finish(tape);
}

export const switchOn = (rate: number, rng: Rng) => toggle(rate, rng, 1.06);
export const switchOff = (rate: number, rng: Rng) => toggle(rate, rng, 0.84);

const DOOR_PANEL: readonly Mode[] = [
  [58, 0.4, 0.24],
  [87, 0.75, 0.22],
  [134, 1, 0.18],
  [205, 0.9, 0.14],
  [331, 0.7, 0.1],
  [540, 0.45, 0.07],
  [870, 0.25, 0.045],
];

/** The small panes in the door, loosely puttied, buzz a little when it is moved. */
const DOOR_PANES: readonly Mode[] = [
  [612, 0.6, 0.16],
  [1030, 0.8, 0.13],
  [1610, 0.7, 0.1],
  [2440, 0.5, 0.08],
  [3720, 0.3, 0.05],
];

const BRASS_LATCH: readonly Mode[] = [
  [860, 0.4, 0.05],
  [1740, 0.8, 0.07],
  [2930, 1, 0.055],
  [4370, 0.6, 0.045],
  [6120, 0.35, 0.03],
  [8300, 0.18, 0.02],
];

const HINGE: readonly Mode[] = [
  [388, 0.5, 0.04],
  [712, 1, 0.045],
  [1180, 0.75, 0.035],
  [1890, 0.5, 0.026],
  [2740, 0.3, 0.018],
];

/** Handle down, bolt back, the seal lets go, the hinge sings and the cold comes in. */
export function doorOpen(rate: number, rng: Rng) {
  const tape = new Tape(rate, 2.3, rng);
  tape.burst(0.01, { band: [1200, 5200], decay: 0.03, gain: 0.05, attack: 0.004 });
  tape.strike(0.05, BRASS_LATCH, { gain: 0.16, contact: 0.0007, spread: 0.01 });
  tape.strike(0.165, BRASS_LATCH, { gain: 0.42, contact: 0.0004, spread: 0.01 });
  tape.strike(0.166, DOOR_PANEL, { gain: 0.3, contact: 0.003 });
  // The frame lets go of the door with a soft suck of air.
  tape.burst(0.27, { band: [90, 520], decay: 0.16, gain: 0.55, attack: 0.012 });
  tape.strike(0.275, DOOR_PANEL, { gain: 0.35, contact: 0.005, spread: 0.02 });
  tape.strike(0.285, DOOR_PANES, { gain: 0.07, contact: 0.001 });
  tape.creak(0.42, 1.32, {
    rate: curve([[0, 48], [0.22, 92], [0.45, 126], [0.7, 98], [0.9, 60]]),
    modes: HINGE,
    gain: curve([[0, 0], [0.12, 0.07], [0.3, 0.13], [0.52, 0.1], [0.75, 0.05], [0.9, 0]]),
    jitter: 0.09,
  });
  tape.noise(0.28, 2.3, {
    center: curve([[0, 260], [0.5, 520], [1.1, 430], [2, 300]]),
    q: 0.6,
    gain: curve([[0, 0], [0.25, 0.09], [0.6, 0.13], [1.2, 0.07], [2, 0]]),
  });
  return finish(tape, 0.25);
}

/** A swish, a heavy wooden thump with a shiver of glass, then the bolt drops in. */
export function doorClose(rate: number, rng: Rng) {
  const tape = new Tape(rate, 1.35, rng);
  const shut = 0.4;
  tape.noise(0, shut + 0.02, {
    center: curve([[0, 240], [0.3, 620], [0.4, 300]]),
    q: 0.7,
    gain: curve([[0, 0], [0.25, 0.08], [0.37, 0.2], [0.42, 0]]),
  });
  tape.strike(shut, DOOR_PANEL, { gain: 0.85, contact: 0.002, spread: 0.02 });
  tape.burst(shut, { band: [110, 1300], decay: 0.085, gain: 1.3 });
  tape.strike(shut + 0.001, DOOR_PANES, { gain: 0.2, contact: 0.0007, spread: 0.01 });
  for (const [delay, level] of [[0.031, 0.075], [0.056, 0.045], [0.078, 0.025]]) {
    tape.strike(shut + delay, DOOR_PANES, { gain: level, contact: 0.0006, spread: 0.02 });
  }
  tape.strike(shut + 0.115, BRASS_LATCH, { gain: 0.42, contact: 0.0004, spread: 0.01 });
  tape.strike(shut + 0.117, DOOR_PANEL, { gain: 0.22, contact: 0.003 });
  tape.strike(shut + 0.3, BRASS_LATCH, { gain: 0.1, contact: 0.0007, spread: 0.02 });
  return finish(tape.saturate(2), 0.2);
}

/** The big red button: a long, satisfying travel, a deep clunk at the bottom, a lighter one on release. */
export function buttonPress(rate: number, rng: Rng) {
  const tape = new Tape(rate, 0.55, rng);
  const housing: Mode[] = [
    [142, 1, 0.11],
    [236, 0.7, 0.085],
    [505, 0.5, 0.05],
    [1120, 0.34, 0.034],
    [2210, 0.26, 0.026],
    [3640, 0.16, 0.018],
  ];
  const spring: Mode[] = [[1330, 0.35, 0.12], [2065, 0.3, 0.1], [2890, 0.22, 0.08]];
  tape.strike(0.004, housing, { gain: 0.16, contact: 0.0012, spread: 0.02 });
  tape.noise(0.004, 0.07, { center: 2300, q: 0.9, gain: curve([[0, 0], [0.03, 0.035], [0.064, 0.01]]) });
  tape.strike(0.066, housing, { gain: 1, contact: 0.0011, spread: 0.015 });
  tape.burst(0.066, { band: [250, 3200], decay: 0.022, gain: 0.42 });
  tape.strike(0.068, spring, { gain: 0.1, spread: 0.02 });
  const release = rng.range(0.24, 0.27);
  tape.strike(release, housing, { gain: 0.34, contact: 0.0006, spread: 0.03 });
  tape.burst(release, { band: [900, 5200], decay: 0.014, gain: 0.13 });
  tape.strike(release + 0.002, spring, { gain: 0.09, spread: 0.02 });
  return finish(tape.saturate(1.6));
}

/** The second hand strains forward, trembles, and falls back. Twice; the second time with less hope. */
export function clockStuck(rate: number, rng: Rng) {
  const tape = new Tape(rate, 1.15, rng);
  const movement: Mode[] = [
    [390, 0.45, 0.03],
    [980, 0.6, 0.026],
    [2130, 1, 0.02],
    [3420, 0.75, 0.015],
    [5150, 0.45, 0.01],
    [7400, 0.2, 0.007],
  ];
  const hairspring: Mode[] = [[1570, 0.5, 0.2], [2362, 0.35, 0.16], [3310, 0.2, 0.12]];
  const attempt = (start: number, hope: number) => {
    tape.strike(start, movement, { gain: 0.7 * hope, contact: 0.0002, spread: 0.02 });
    // It trembles against the obstacle, faster and weaker...
    let t = start + 0.055;
    for (let i = 0; i < 6; i++) {
      tape.strike(t, movement, { gain: 0.2 * hope * 0.8 ** i, contact: 0.0003, spread: 0.05 });
      t += 0.034 * 0.93 ** i * rng.range(0.92, 1.08);
    }
    // ...and the spring throws it back.
    tape.strike(t + 0.03, movement, { gain: hope, contact: 0.00035, spread: 0.02 });
    tape.strike(t + 0.031, hairspring, { gain: 0.16 * hope, spread: 0.01 });
  };
  attempt(0.004, 1);
  attempt(0.52 * rng.range(0.96, 1.05), 0.6);
  return finish(tape, 0.1);
}

/** Three brass tubes slide out and each one stops with a click. */
export function telescope(rate: number, rng: Rng) {
  const tape = new Tape(rate, 1.5, rng);
  const tube = (size: number): Mode[] => [
    [440 * size, 0.4, 0.09],
    [1130 * size, 0.7, 0.12],
    [2210 * size, 1, 0.11],
    [3590 * size, 0.7, 0.08],
    [5480 * size, 0.4, 0.05],
  ];
  let t = 0.01;
  for (const [index, travel] of [0.3, 0.25, 0.28].entries()) {
    const size = 1 + index * 0.17;
    const shape = curve([[0, 0], [travel * 0.35, 1], [travel * 0.8, 0.75], [travel, 0]]);
    // Felt-lined brass on brass; the air column inside gets longer, so the hiss gets lower.
    tape.noise(t, t + travel, { center: (s) => (2700 - 1300 * (s / travel)) * size, q: 2.2, gain: (s) => 0.24 * shape(s) });
    tape.noise(t, t + travel, { center: (s) => 620 - 260 * (s / travel), q: 1.4, gain: (s) => 0.18 * shape(s) });
    tape.grains(t, t + travel, { rate: 260, band: [1800, 6500], decay: [0.002, 0.009], gain: (s) => 0.2 * shape(s) });
    t += travel;
    tape.strike(t, tube(size), { gain: 0.6 + index * 0.2, contact: 0.0003, spread: 0.012 });
    tape.burst(t, { band: [300, 2600], decay: 0.02, gain: 0.3 });
    t += rng.range(0.055, 0.085);
  }
  return finish(tape, 0.1);
}

/** A fingernail on glass that is far too thick for a window. */
export function glassTap(rate: number, rng: Rng) {
  const tape = new Tape(rate, 0.8, rng);
  const pane: Mode[] = [
    [318, 0.45, 0.12],
    [507, 0.55, 0.16],
    [884, 0.7, 0.2],
    [1375, 0.8, 0.26],
    [2060, 0.6, 0.24],
    [2930, 0.42, 0.19],
    [4110, 0.26, 0.13],
    [5870, 0.12, 0.08],
  ];
  const tap = (when: number, level: number) => {
    tape.strike(when, pane, { gain: level, contact: 0.00045, spread: 0.006 });
    tape.burst(when, { band: [1400, 6500], decay: 0.006, gain: 0.35 * level });
    tape.burst(when, { band: [120, 600], decay: 0.03, gain: 0.35 * level });
  };
  tap(0.003, 0.85);
  tap(0.003 + rng.range(0.15, 0.18), 1);
  return finish(tape, 0.15);
}

/** Five steel keys and a heavy brass fob. */
export function keyJingle(rate: number, rng: Rng) {
  const tape = new Tape(rate, 1.4, rng);
  const keys = Array.from({ length: 5 }, (_, i): Mode[] => {
    const f = [2380, 2910, 3340, 4050, 4720][i] * rng.range(0.97, 1.03);
    return [
      [f, 1, rng.range(0.28, 0.5)],
      [f * 1.006, 0.5, rng.range(0.25, 0.4)],
      [f * 1.72, 0.65, rng.range(0.16, 0.3)],
      [f * 2.71, 0.35, rng.range(0.08, 0.16)],
      [f * 3.4, 0.16, 0.06],
    ];
  });
  const fob: Mode[] = [[742, 0.5, 0.25], [1610, 0.8, 0.32], [2790, 0.6, 0.22], [4460, 0.3, 0.12]];
  let t = 0.004;
  const shake = curve([[0, 1], [0.12, 0.5], [0.3, 0.9], [0.55, 0.45], [0.85, 0.2], [1, 0]]);
  while (t < 0.95) {
    const key = keys[Math.floor(rng.next() * keys.length)];
    tape.strike(t, key, { gain: shake(t) * rng.range(0.25, 0.8), contact: 0.00012 });
    if (rng.next() < 0.22) tape.strike(t + 0.002, fob, { gain: 0.45 * shake(t), contact: 0.0003 });
    t += rng.range(0.022, 0.085);
  }
  return finish(tape, 0.2);
}

/** A coin dropped on the desk: bounces that get faster, then it spins flat. */
export function coin(rate: number, rng: Rng) {
  const tape = new Tape(rate, 1.5, rng);
  const f = rng.range(0.97, 1.03);
  const metal: Mode[] = [
    [3180 * f, 0.6, 0.5],
    [5270 * f, 1, 0.62],
    [5310 * f, 0.6, 0.55],
    [7920 * f, 0.6, 0.4],
    [11050 * f, 0.35, 0.22],
    [14300 * f, 0.15, 0.1],
  ];
  const desk: Mode[] = [[215, 0.8, 0.06], [390, 0.6, 0.05], [760, 0.35, 0.03]];
  let t = 0.004;
  let gap = 0.21;
  let level = 1;
  while (gap > 0.012) {
    tape.strike(t, metal, { gain: 0.55 * level, contact: 0.00008, spread: 0.002 });
    tape.strike(t, desk, { gain: 0.5 * level, contact: 0.0009, spread: 0.05 });
    t += gap;
    gap *= rng.range(0.7, 0.8);
    level *= 0.74;
  }
  // The rim rolls round faster and faster until it lies still.
  const settle = 0.42;
  tape.creak(t, t + settle, {
    rate: (s) => 34 + 74 * (s / settle) ** 2,
    modes: metal.map(([a, b]) => [a * 0.94, b * 0.5, 0.05] as Mode).concat(desk.map(([a, b]) => [a, b * 0.5, 0.02] as Mode)),
    gain: (s) => 0.13 * (1 - s / settle) ** 0.6,
    jitter: 0.05,
  });
  return finish(tape, 0.2);
}

/** Two twists of the cork, then the pop: a hollow bottle neck, a slap of air, a sigh of gas. */
export function corkPop(rate: number, rng: Rng) {
  const tape = new Tape(rate, 1.25, rng);
  const cork: Mode[] = [[640, 0.7, 0.02], [1050, 1, 0.018], [1730, 0.6, 0.012], [2600, 0.3, 0.008]];
  tape.creak(0.01, 0.13, { rate: curve([[0, 120], [0.12, 210]]), modes: cork, gain: curve([[0, 0], [0.05, 0.06], [0.12, 0]]), jitter: 0.2 });
  tape.creak(0.2, 0.36, { rate: curve([[0, 140], [0.15, 330]]), modes: cork, gain: curve([[0, 0], [0.08, 0.075], [0.16, 0.02]]), jitter: 0.2 });
  const pop = 0.37;
  // As the cork leaves, the neck gets shorter and its note jumps up.
  const decay = (seconds: number) => (t: number) => 10 ** ((-3 * t) / seconds);
  const ring = decay(0.085);
  const second = decay(0.05);
  tape.tone(pop, pop + 0.16, (t) => 395 + 430 * (1 - Math.exp(-t / 0.011)), (t) => 1.15 * ring(t) * Math.min(1, t / 0.0006), 0.5);
  tape.tone(pop, pop + 0.1, (t) => 1210 + 700 * (1 - Math.exp(-t / 0.008)), (t) => 0.32 * second(t) * Math.min(1, t / 0.0005));
  tape.burst(pop, { band: [180, 5200], decay: 0.02, gain: 0.95, attack: 0.0002 });
  tape.burst(pop, { band: [70, 260], decay: 0.09, gain: 0.6 });
  tape.noise(pop + 0.012, 1.25, { center: curve([[0, 4600], [0.8, 6800]]), q: 0.6, gain: curve([[0, 0], [0.02, 0.09], [0.12, 0.055], [0.8, 0]]) });
  tape.grains(pop + 0.03, 1.2, { rate: 700, band: [3500, 12000], decay: [0.001, 0.004], gain: curve([[0, 0.12], [0.8, 0.02]]) });
  return finish(tape, 0.2);
}

/** Glug, glug, glug into a tall glass; the foam surges up and then whispers itself quiet. */
export function champagneFizz(rate: number, rng: Rng) {
  const tape = new Tape(rate, 4.6, rng);
  const pour = 1.55;
  // Every glug is an air bubble that rises in the bottle neck: a short note that slides upwards.
  let t = 0.05;
  while (t < pour) {
    const base = (300 + 170 * (t / pour)) * rng.range(0.88, 1.14);
    const length = rng.range(0.055, 0.095);
    const level = rng.range(0.16, 0.3);
    tape.tone(t, t + length, (s) => base * (1 + 0.55 * (s / length) ** 2), (s) => level * Math.max(0, Math.sin((Math.PI * s) / length)) ** 1.5);
    t += rng.range(0.085, 0.15);
  }
  // The glass fills up, so the hiss of the stream gets higher.
  tape.noise(0.02, pour + 0.2, { center: (s) => 900 + 1500 * (s / pour), q: 2.4, gain: curve([[0, 0], [0.12, 0.15], [1.3, 0.12], [1.7, 0]]) });
  const foam = curve([[0, 0], [0.3, 0.45], [1.45, 1], [2.1, 0.55], [3.2, 0.22], [4.55, 0]]);
  tape.noise(0.05, 4.6, { center: 6800, q: 0.55, gain: (s) => 0.075 * foam(s) });
  tape.grains(0.1, 4.5, { rate: (s) => 90 + 2300 * foam(s), band: [2600, 13500], decay: [0.0009, 0.0045], gain: (s) => 0.1 + 0.2 * foam(s), contrast: 3 });
  // A few last bubbles tick against the glass.
  tape.grains(1.6, 4.4, { rate: 9, band: [1900, 4600], decay: [0.008, 0.03], gain: 0.16, contrast: 1.5 });
  return finish(tape, 0.4);
}

/** A desk drawer: dry wood on wood, the things inside slide, then the stop. */
export function drawer(rate: number, rng: Rng) {
  const tape = new Tape(rate, 0.95, rng);
  const travel = rng.range(0.4, 0.48);
  const box: Mode[] = [[96, 0.9, 0.12], [163, 1, 0.1], [262, 0.7, 0.075], [430, 0.45, 0.05], [815, 0.25, 0.03], [1500, 0.12, 0.02]];
  const speed = curve([[0, 0], [0.08, 0.8], [travel * 0.6, 1], [travel, 0.25]]);
  tape.strike(0.004, box, { gain: 0.2, contact: 0.002, spread: 0.03 });
  tape.noise(0.01, travel, { center: (t) => 420 + 380 * speed(t), q: 1.1, gain: (t) => 0.42 * speed(t) });
  tape.noise(0.01, travel, { center: 150, q: 1.2, gain: (t) => 0.4 * speed(t) });
  tape.creak(0.03, travel, { rate: (t) => 60 + 70 * speed(t), modes: OLD_WOOD, gain: (t) => 0.13 * speed(t), jitter: 0.5 });
  tape.strike(travel, box, { gain: 0.9, contact: 0.0022, spread: 0.03 });
  tape.burst(travel, { band: [200, 1800], decay: 0.03, gain: 0.3 });
  // Pencils and a paper knife arrive a moment later.
  const pencil: Mode[] = [[1460, 0.6, 0.03], [2570, 0.8, 0.028], [3900, 0.4, 0.018]];
  for (let i = 0, t = travel + 0.02; i < 5; i++, t += rng.range(0.016, 0.05)) {
    tape.strike(t, pencil, { gain: 0.2 * 0.72 ** i, contact: 0.0003, spread: 0.12 });
  }
  return finish(tape.saturate(1.8), 0.1);
}
