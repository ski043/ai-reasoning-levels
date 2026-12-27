// The writing desk: guest book, pen, stamp and letters.
import { curve, type Mode, type Rng } from "../dsp";
import { finish, Tape } from "../tape";

/** Paper is a noise of many tiny creases. `effort` says how hard it is bent at each moment. */
function crumple(tape: Tape, from: number, to: number, effort: (t: number) => number, level: number) {
  tape.noise(from, to, { center: (t) => 2600 + 2400 * effort(t), q: 0.55, gain: (t) => 0.11 * level * effort(t) });
  tape.grains(from, to, {
    rate: (t) => 60 + 1100 * effort(t),
    band: [1300, 9000],
    decay: [0.001, 0.007],
    gain: (t) => 0.42 * level * effort(t),
    contrast: 3,
  });
}

/** The corner is lifted, the sheet swings over, and it settles on the others. */
export function pageTurn(rate: number, rng: Rng) {
  const tape = new Tape(rate, 0.85, rng);
  const swing = rng.range(0.26, 0.34);
  crumple(tape, 0.005, 0.16, curve([[0, 0], [0.03, 0.6], [0.09, 0.3], [0.15, 0]]), 0.6);
  crumple(tape, 0.13, 0.13 + swing, curve([[0, 0], [swing * 0.55, 1], [swing, 0.15]]), 1);
  const land = 0.12 + swing;
  tape.burst(land, { band: [260, 2200], decay: 0.075, gain: 0.32, attack: 0.012 });
  tape.burst(land + 0.02, { band: [90, 320], decay: 0.08, gain: 0.2, attack: 0.008 });
  crumple(tape, land + 0.02, land + 0.24, curve([[0, 0.5], [0.06, 0.25], [0.22, 0]]), 0.5);
  return finish(tape, 0.08);
}

/** A steel nib: the hiss follows the speed of the hand, and the hand writes letters. */
export function penScratch(rate: number, rng: Rng) {
  const tape = new Tape(rate, 1.15, rng);
  const nib: Mode[] = [[2900, 0.5, 0.01], [4700, 0.7, 0.008], [7100, 0.4, 0.005]];
  let t = 0.01;
  while (t < 0.98) {
    const length = rng.range(0.07, 0.17);
    const loops = Math.max(1, Math.round(length / 0.062));
    const pressure = rng.range(0.6, 1);
    const tone = rng.range(3300, 4700);
    // Within a stroke the pen slows down at every turn of a letter.
    const speed = (s: number) => Math.max(0, Math.sin((Math.PI * s) / length)) ** 0.4 * (0.3 + 0.7 * Math.abs(Math.sin((Math.PI * loops * s) / length)));
    tape.strike(t, nib, { gain: 0.16 * pressure, contact: 0.0003, spread: 0.05 });
    tape.noise(t, t + length, { center: (s) => tone * (0.75 + 0.5 * speed(s)), q: 1.3, gain: (s) => 0.4 * pressure * speed(s) });
    tape.grains(t, t + length, { rate: (s) => 200 + 900 * speed(s), band: [2200, 8500], decay: [0.0008, 0.003], gain: (s) => 0.4 * pressure * speed(s), contrast: 2 });
    tape.noise(t, t + length, { center: 480, q: 1, gain: (s) => 0.05 * pressure * speed(s) });
    t += length + rng.range(0.02, 0.07);
  }
  return finish(tape, 0.05);
}

/** The rubber stamp comes down on the desk and peels off the paper again. */
export function stamp(rate: number, rng: Rng) {
  const tape = new Tape(rate, 0.75, rng);
  const desk: Mode[] = [
    [84, 0.45, 0.14],
    [131, 0.9, 0.13],
    [213, 1, 0.095],
    [342, 0.85, 0.07],
    [590, 0.6, 0.048],
    [1080, 0.35, 0.03],
  ];
  tape.strike(0.004, desk, { gain: 0.9, contact: 0.0021, spread: 0.02 });
  tape.burst(0.003, { band: [200, 2200], decay: 0.036, gain: 1.2 });
  tape.burst(0.004, { band: [1500, 6000], decay: 0.014, gain: 0.4 });
  tape.strike(0.02, desk, { gain: 0.16, contact: 0.003, spread: 0.05 });
  const lift = rng.range(0.2, 0.25);
  tape.noise(lift, lift + 0.06, { center: curve([[0, 1100], [0.05, 2600]]), q: 1.6, gain: curve([[0, 0], [0.035, 0.07], [0.055, 0.02]]) });
  tape.burst(lift + 0.055, { band: [900, 4800], decay: 0.012, gain: 0.14 });
  return finish(tape.saturate(2), 0.1);
}

/** A sheet torn in two: fibres snap faster and faster until the last one gives way. */
export function cancelTear(rate: number, rng: Rng) {
  const tape = new Tape(rate, 0.95, rng);
  const length = rng.range(0.52, 0.62);
  const pull = curve([[0, 0.15], [0.07, 0.8], [length * 0.35, 0.5], [length * 0.6, 0.85], [length, 1]]);
  tape.grains(0.01, length, { rate: (t) => 280 + 900 * pull(t), band: [900, 5200], decay: [0.0015, 0.007], gain: (t) => 0.8 * pull(t), contrast: 1.8 });
  tape.grains(0.01, length, { rate: (t) => 900 + 2200 * pull(t), band: [2800, 11000], decay: [0.0007, 0.003], gain: (t) => 0.5 * pull(t), contrast: 2 });
  // The sheet itself is a membrane that sounds higher as the pieces get narrower.
  tape.noise(0.01, length, { center: (t) => 1300 + 2100 * (t / length), q: 0.9, gain: (t) => 0.15 * pull(t) });
  tape.burst(length, { band: [700, 7000], decay: 0.03, gain: 0.6 });
  crumple(tape, length + 0.01, 0.9, curve([[0, 0.5], [0.1, 0.35], [0.28, 0]]), 0.5);
  return finish(tape, 0.08);
}

export function paperRustle(rate: number, rng: Rng) {
  const tape = new Tape(rate, 0.8, rng);
  const second = rng.range(0.26, 0.38);
  crumple(tape, 0.005, 0.75, curve([[0, 0], [0.06, 0.9], [0.17, 0.25], [second, 0.7], [second + 0.12, 0.3], [0.72, 0]]), 1);
  tape.noise(0.01, 0.7, { center: 620, q: 0.8, gain: curve([[0, 0], [0.07, 0.07], [0.3, 0.03], [0.65, 0]]) });
  return finish(tape, 0.06);
}
