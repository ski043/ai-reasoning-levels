// Impulse responses: the echo that a hand clap would leave behind in each of the two spaces.
import { Biquad, curve, type Rng, type Samples } from "../dsp";
import { finish, Tape } from "../tape";

const SPEED_OF_SOUND = 343;

/** Noise that dies away at a different speed in each frequency band. */
function* diffuseTail(tape: Tape, from: number, build: number, bands: readonly { low: number; high: number; decay: number; gain: number }[]) {
  const { samples, rate, rng } = tape;
  for (const { low, high, decay, gain } of bands) {
    const highpass = Biquad.highpass(rate, low);
    const lowpass = Biquad.lowpass(rate, high);
    const fall = 10 ** (-3 / (decay * rate));
    let level = gain;
    for (let i = Math.round(from * rate); i < samples.length; i++) {
      const t = i / rate - from;
      samples[i] += lowpass.tick(highpass.tick(rng.bipolar())) * level * Math.min(1, t / build);
      level *= fall;
    }
    yield;
  }
}

/** A single reflection, blurred a little because no wall is a perfect mirror. */
function reflection(samples: Samples, rate: number, rng: Rng, seconds: number, level: number, blur: number) {
  const start = seconds * rate;
  const spread = Math.max(1, Math.round(blur * rate));
  for (let k = 0; k < 6; k++) {
    const i = Math.round(start + rng.next() * spread);
    if (i < samples.length) samples[i] += level * (k === 0 ? 1 : rng.bipolar() * 0.5);
  }
}

/** Small panelled room with carpet, curtains and a bed: early echoes from mirrored walls and a short warm tail. */
export function* roomEcho(rate: number, rng: Rng) {
  const size = [7.2, 3.3, 6.8];
  const source = [2.1, 1.3, 2.4];
  const ears = [
    [3.95, 1.62, 5.1],
    [4.15, 1.62, 5.1],
  ];
  const sides: Tape[] = [];
  for (const ear of ears) {
    const tape = new Tape(rate, 0.6, rng);
    const mirror = (axis: number, n: number) => (n % 2 === 0 ? n * size[axis] + source[axis] : (n + 1) * size[axis] - source[axis]);
    for (let x = -3; x <= 3; x++)
      for (let y = -3; y <= 3; y++)
        for (let z = -3; z <= 3; z++) {
          const bounces = Math.abs(x) + Math.abs(y) + Math.abs(z);
          if (bounces === 0 || bounces > 5) continue;
          const distance = Math.hypot(mirror(0, x) - ear[0], mirror(1, y) - ear[1], mirror(2, z) - ear[2]);
          reflection(tape.samples, rate, rng, distance / SPEED_OF_SOUND, (0.68 ** bounces * 2.2) / distance, 0.0004 * bounces);
        }
    tape.lowpass(6500, 0.6);
    yield* diffuseTail(tape, 0.014, 0.02, [
      { low: 60, high: 320, decay: 0.52, gain: 0.05 },
      { low: 320, high: 1800, decay: 0.42, gain: 0.05 },
      { low: 1800, high: 7000, decay: 0.26, gain: 0.03 },
    ]);
    sides.push(tape);
  }
  return finish(sides, 0.1);
}

/**
 * Inside a glass sphere 72 metres wide. From near its centre every direction is equally far away, so the first echo
 * comes back focused after 0.2 seconds, and again and again, ever softer. Snow swallows the treble; the glass
 * itself hums on for a while.
 */
export function* globeEcho(rate: number, rng: Rng) {
  const seconds = 2.6; // the longer the echo, the more work for the browser
  const roundTrip = (2 * 36) / SPEED_OF_SOUND;
  const sides: Tape[] = [];
  const hum = Array.from({ length: 40 }, () => [rng.logRange(240, 2400), rng.range(0.0006, 0.0018), rng.range(1.6, 3)] as const);
  for (const side of [1, -1]) {
    const tape = new Tape(rate, seconds, rng);
    // The hotel front just behind the guest.
    for (const metres of [3.1, 4.7, 6.2, 9.5]) reflection(tape.samples, rate, rng, (metres + 0.05 * side) / SPEED_OF_SOUND, 0.5 / metres, 0.0015);
    for (let bounce = 1; bounce <= 7; bounce++) {
      const cluster = 0.02 + 0.03 * bounce;
      const shape = curve([[0, 0], [cluster * 0.35, 1], [cluster, 0]]);
      tape.noise(bounce * roundTrip - cluster / 2, bounce * roundTrip + cluster / 2, {
        center: 1500 / bounce ** 0.5,
        q: 0.5,
        gain: (t) => 0.13 * 0.66 ** (bounce - 1) * shape(t),
      });
    }
    yield* diffuseTail(tape, 0.03, 0.16, [
      { low: 45, high: 260, decay: 2.9, gain: 0.085 },
      { low: 260, high: 1100, decay: 2.6, gain: 0.085 },
      { low: 1100, high: 3600, decay: 1.7, gain: 0.05 },
      { low: 3600, high: 9000, decay: 0.8, gain: 0.02 },
    ]);
    tape.strike(0.02, hum, { contact: 0.0005, spread: 0.002 });
    yield;
    sides.push(tape);
  }
  return finish(sides, 0.6);
}
