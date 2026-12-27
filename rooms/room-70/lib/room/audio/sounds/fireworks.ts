// Small rockets that are fired from the village and burst close to the balcony, under a glass sky.
import { curve, type Rng } from "../dsp";
import { finish, Tape } from "../tape";

/** Explosions overload every ear and microphone; a little of that makes them sound big instead of thin. */
const LOUD = 2.6;

/** Exponential decay that starts softly enough not to click. */
const fall = (seconds: number, attack = 0.0015) => (t: number) => 10 ** ((-3 * t) / seconds) * Math.min(1, t / attack);

/** The mortar coughs, then the rocket climbs with a fluttering hiss (and sometimes a whistle). */
export function rocketLaunch(rate: number, rng: Rng) {
  const tape = new Tape(rate, 1.7, rng);
  const climb = rng.range(1.15, 1.45);
  const whistles = rng.next() < 0.5;
  // A cardboard tube coughs: a push of air and the short note of the tube.
  tape.shock(0.004, 0.0075, 0.5);
  tape.burst(0.004, { band: [90, 700], decay: 0.1, gain: 1.1, attack: 0.002 });
  tape.strike(0.004, [[118, 0.7, 0.09], [236, 0.5, 0.06], [361, 0.3, 0.04]], { gain: 0.45, contact: 0.003, spread: 0.08 });
  const flutter = rng.range(23, 31);
  const thrust = curve([[0, 0], [0.09, 1], [climb * 0.5, 0.55], [climb, 0]]);
  const rough = (t: number) => 0.72 + 0.28 * Math.sin(2 * Math.PI * flutter * t + 2 * Math.sin(17 * t));
  tape.noise(0.03, 0.03 + climb, { center: (t) => 1150 + 1500 * (t / climb), q: 1.5, gain: (t) => 0.34 * thrust(t) * rough(t) });
  tape.grains(0.05, climb, { rate: 160, band: [2200, 8000], decay: [0.001, 0.005], gain: (t) => 0.3 * thrust(t), contrast: 3 });
  if (whistles) {
    const base = rng.range(1500, 1900);
    const breath = curve([[0, 0], [0.2, 1], [climb * 0.7, 0.6], [climb, 0]]);
    tape.tone(0.05, climb, (t) => base * (1 + 0.3 * Math.sin((Math.PI * 0.62 * t) / climb)) * (1 + 0.006 * Math.sin(2 * Math.PI * flutter * t)), (t) => 0.085 * breath(t) * rough(t), 0.3);
  }
  return finish(tape, 0.1);
}

/** The bang that all bursts share: a crack, a chest-deep push, and then its echoes from roofs and snow. */
function bang(tape: Tape, when: number, { crack, push, roll }: { crack: number; push: number; roll: number }) {
  const { rng } = tape;
  tape.burst(when, { band: [900, 9000], decay: 0.022, gain: 0.8 * crack, attack: 0.0001 });
  tape.shock(when, 0.0052, 1.3 * push);
  tape.burst(when + 0.001, { band: [140, 1300], decay: 0.13, gain: 1.7 * push, attack: 0.0015 });
  tape.burst(when + 0.002, { band: [45, 170], decay: 0.34, gain: 2.6 * push, attack: 0.004 });
  // Every roof sends the wave back, later ones duller and weaker, until they melt into a rumble.
  let t = 0.012;
  while (t < 1.1) {
    const fade = 10 ** (-2.1 * t);
    tape.shock(when + t, rng.range(0.004, 0.009) * (1 + 1.6 * t), 0.5 * roll * fade * rng.range(-1, 1));
    t += rng.wait(95 / (1 + 2 * t));
  }
  tape.noise(when + 0.02, when + 1.5, {
    center: curve([[0, 560], [0.3, 280], [1.3, 150]]),
    q: 0.6,
    gain: (s) => 0.4 * roll * fall(1.15, 0.03)(s) * (0.7 + 0.3 * Math.sin(2 * Math.PI * 7.3 * s + 9 * s * s)),
  });
}

/** The classic round flower: one clean bang and a shower of sparks that is gone at once. */
export function burstPeony(rate: number, rng: Rng) {
  const tape = new Tape(rate, 1.7, rng);
  bang(tape, 0.003, { crack: 0.6, push: 1, roll: 1 });
  tape.grains(0.05, 1.1, { rate: (t) => 480 * fall(1.4)(t) + 8, band: [1800, 8500], decay: [0.001, 0.009], gain: (t) => 0.42 * fall(1.9)(t), contrast: 2.5 });
  return finish(tape.saturate(LOUD), 0.3);
}

/** Golden rain: a soft, low bang and then long threads of sparks that hiss as they sink. */
export function burstWillow(rate: number, rng: Rng) {
  const tape = new Tape(rate, 3.6, rng);
  bang(tape, 0.003, { crack: 0.28, push: 1, roll: 1.25 });
  const rain = curve([[0, 0], [0.35, 1], [1.2, 0.75], [3.4, 0]]);
  tape.noise(0.08, 3.55, { center: (t) => 5200 - 850 * t, q: 0.7, gain: (t) => 0.11 * rain(t) });
  tape.grains(0.1, 3.5, { rate: (t) => 60 + 480 * rain(t), band: [2400, 9800], decay: [0.002, 0.012], gain: (t) => 0.4 * rain(t), contrast: 2.6 });
  return finish(tape.saturate(LOUD), 0.4);
}

/** Dragon eggs: a bang, a moment of nothing, then a hundred tiny explosions. */
export function burstCrackle(rate: number, rng: Rng) {
  const tape = new Tape(rate, 2.7, rng);
  bang(tape, 0.003, { crack: 0.45, push: 0.85, roll: 0.9 });
  const swarm = curve([[0.28, 0], [0.62, 1], [1.1, 0.7], [2.2, 0]]);
  let t = 0.3;
  while (t < 2.25) {
    const level = swarm(t) * rng.range(0.2, 1.1);
    tape.burst(t, { band: [rng.logRange(900, 2200), rng.logRange(5000, 13000)], decay: rng.range(0.009, 0.026), gain: level, attack: 0.0001 });
    t += rng.wait(8 + 72 * swarm(t));
  }
  return finish(tape.saturate(LOUD), 0.3);
}

/** A ring: a tight, bright crack with a hint of metal, because the shell is made of copper stars. */
export function burstRing(rate: number, rng: Rng) {
  const tape = new Tape(rate, 1.9, rng);
  bang(tape, 0.003, { crack: 1, push: 0.8, roll: 0.75 });
  bang(tape, 0.058, { crack: 0.32, push: 0.25, roll: 0.2 });
  const f = rng.range(0.94, 1.06);
  tape.strike(0.004, [[1720 * f, 0.5, 0.55], [2610 * f, 0.7, 0.6], [3980 * f, 0.5, 0.42], [5870 * f, 0.3, 0.25]], { gain: 0.1, contact: 0.0002, spread: 0.01 });
  tape.noise(0.03, 0.9, { center: (t) => 6400 - 2600 * t, q: 1.8, gain: (t) => 0.13 * fall(1, 0.05)(t) });
  return finish(tape.saturate(LOUD), 0.4);
}
