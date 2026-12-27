// Loops that are always there and should never be noticed.
import { curve, type Mode, type Rng } from "../dsp";
import { finish, finishLoop, Tape } from "../tape";

/** Slow random swelling: smooth steps between random levels. The last value equals the first, so it loops. */
function drifting(rng: Rng, seconds: number, step: number, lo: number, hi: number) {
  const count = Math.max(2, Math.round(seconds / step));
  const levels = Array.from({ length: count }, () => rng.range(lo, hi));
  return (t: number) => {
    const x = (((t / seconds) % 1) + 1) % 1 * count;
    const i = Math.floor(x);
    const f = x - i;
    const s = f * f * (3 - 2 * f);
    return levels[i % count] * (1 - s) + levels[(i + 1) % count] * s;
  };
}

/** The sound of an insulated wooden room: almost nothing, but warm. */
export function* roomTone(rate: number, rng: Rng) {
  const seconds = 14;
  const overlap = 2;
  const tape = new Tape(rate, seconds + overlap, rng);
  const breathe = drifting(rng, seconds, 2.3, 0.75, 1.1);
  tape.noise(0, seconds + overlap, { center: 95, q: 0.7, low: true, gain: (t) => 1.6 * breathe(t) });
  yield;
  tape.noise(0, seconds + overlap, { center: 240, q: 0.5, gain: (t) => 0.5 * breathe(t + 5) });
  yield;
  tape.noise(0, seconds + overlap, { center: 900, q: 0.6, gain: 0.03 });
  tape.highpass(65).lowpass(2200);
  return finishLoop(tape, overlap);
}

/** Mains hum of old light bulbs. Exactly one second long, so it repeats perfectly. */
export function lampHum(rate: number, rng: Rng) {
  const tape = new Tape(rate, 1, rng);
  for (const [f, level] of [[100, 1], [200, 0.42], [300, 0.3], [400, 0.12], [500, 0.14], [700, 0.06], [900, 0.03]]) tape.tone(0, 1, f, level);
  return [tape.samples.map((s) => s * 0.45)];
}

interface Fire {
  /** 1 = a stove; 4 = a fire four times as big and four times as slow. */
  size: number;
  popsPerSecond: number;
}

/** Fire: flames that flutter, a bed of fine crackle, and logs that snap in little volleys. */
function* burn(tape: Tape, period: number, { size, popsPerSecond }: Fire) {
  const { rng, seconds } = tape;
  const flames = drifting(rng, period, 0.17 * size, 0.35, 1);
  const draught = drifting(rng, period, 1.9 * size, 0.5, 1);
  tape.noise(0, seconds, { center: 210 / size ** 0.7, q: 0.7, low: true, gain: (t) => 0.27 * flames(t) ** 2 * draught(t) });
  yield;
  tape.noise(0, seconds, { center: 620 / size, q: 0.6, gain: (t) => 0.028 * draught(t) });
  yield;
  tape.grains(0, seconds, { rate: (t) => 26 * draught(t), band: [1100 / size, 7000 / size], decay: [0.0012 * size, 0.006 * size], gain: 0.4, contrast: 5 });
  yield;
  let t = rng.wait(popsPerSecond);
  while (t < seconds) {
    // One pop is often followed by a few more from the same crack in the wood.
    const volley = rng.next() < 0.3 ? 2 + Math.floor(rng.next() * 5) : 1;
    for (let i = 0; i < volley; i++) {
      const loud = rng.next() ** 2.2;
      const tone = rng.logRange(700, 3600) / size;
      tape.burst(t, { band: [tone * 0.5, tone * 3], decay: rng.range(0.006, 0.03) * size, gain: 0.2 + 0.8 * loud, attack: 0.0001 * size });
      tape.strike(t, [[tone, 0.7, 0.012 * size], [tone * 0.31, 0.6, 0.03 * size]], { gain: 0.15 + 0.6 * loud, contact: 0.0002 * size });
      t += rng.range(0.018, 0.12) * size;
    }
    t += rng.wait(popsPerSecond);
    yield;
  }
}

/** The small iron stove in the corner; its door ticks when the metal gets warm. */
export function* stoveLoop(rate: number, rng: Rng) {
  const seconds = 26;
  const overlap = 1.5;
  const tape = new Tape(rate, seconds + overlap, rng);
  yield* burn(tape, seconds, { size: 1, popsPerSecond: 2.1 });
  for (const when of [5.3, 13.9, 14.25, 22.1]) {
    tape.strike(when, [[1240, 0.8, 0.09], [2870, 1, 0.07], [4650, 0.5, 0.04]], { gain: rng.range(0.1, 0.2), contact: 0.0002, spread: 0.03 });
  }
  // An iron box around the fire takes the edge off.
  tape.peak(380, 1.2, 4).lowpass(6200, 0.6);
  return finishLoop(tape, overlap);
}

/** A log fire as large as a house, heard through glass that is as thick as a wall. */
export function* giantFire(rate: number, rng: Rng) {
  const seconds = 34;
  const overlap = 3;
  const tape = new Tape(rate, seconds + overlap, rng);
  yield* burn(tape, seconds, { size: 4.2, popsPerSecond: 1.05 });
  tape.lowpass(640);
  return finishLoop(tape, overlap);
}

/** The grandfather clock in the giant living room: 2.4 seconds from tick to tock. */
export function giantClock(rate: number, rng: Rng) {
  const tape = new Tape(rate, 4.8, rng);
  const body: Mode[] = [
    [52, 0.8, 0.5],
    [79, 1, 0.42],
    [124, 0.8, 0.34],
    [203, 0.55, 0.25],
    [318, 0.32, 0.18],
    [507, 0.16, 0.12],
    [790, 0.06, 0.07],
  ];
  const beat = (when: number, pitch: number, level: number) => {
    const modes = body.map(([f, a, d]) => [f * pitch, a, d] as Mode);
    tape.strike(when, modes, { gain: level, contact: 0.004 });
    tape.strike(when + 0.075, modes, { gain: level * 0.35, contact: 0.006 });
    tape.burst(when, { band: [60, 480], decay: 0.12, gain: 0.45 * level, attack: 0.003 });
    // The living room is enormous and answers for two seconds.
    tape.noise(when + 0.04, when + 2.3, { center: (t) => 230 - 45 * t, q: 0.6, gain: (t) => 0.16 * level * Math.min(1, t / 0.09) * 10 ** ((-3 * t) / 2.6) });
  };
  beat(0.02, 1, 1);
  beat(2.42, 0.87, 0.85);
  return finish(tape);
}

/**
 * Inside the globe: snow swallows everything, a far wind strokes the glass, and the glass answers with
 * a few very soft notes that swell and vanish. The notes belong to F major, like the music.
 */
export function* stillness(rate: number, rng: Rng) {
  const seconds = 32;
  const overlap = 3;
  const total = seconds + overlap;
  const tape = new Tape(rate, total, rng);
  const gust = drifting(rng, seconds, 3.1, 0.12, 1);
  tape.noise(0, total, { center: 70, q: 0.7, low: true, gain: 0.75 });
  yield;
  tape.noise(0, total, { center: (t) => 230 + 260 * gust(t), q: 2.2, gain: (t) => 0.2 * gust(t) ** 1.5 });
  yield;
  tape.noise(0, total, { center: (t) => 640 + 420 * gust(t + 0.8), q: 5, gain: (t) => 0.05 * gust(t + 0.8) ** 2 });
  yield;
  tape.noise(0, total, { center: 2600, q: 0.6, gain: 0.004 });
  yield;
  for (const [f, level] of [[174.6, 0.008], [261.6, 0.01], [392, 0.009], [587.3, 0.006], [880, 0.004], [1318.5, 0.0022]]) {
    const swell = drifting(rng, seconds, rng.range(3.4, 5.5), -0.5, 1);
    // Whole numbers of cycles per loop, so the notes run through the seam.
    const whole = Math.round(f * seconds) / seconds;
    const partner = whole + Math.round(rng.range(8, 20)) / seconds;
    const loudness = (t: number) => level * Math.max(0, swell(t)) ** 1.4;
    tape.tone(0, total, whole, loudness);
    tape.tone(0, total, partner, (t) => 0.7 * loudness(t));
    yield;
  }
  return finishLoop(tape, overlap);
}

/** Soft tick and tock of the wall clock (two sounds, a little different, like a real escapement). */
function clockBeat(rate: number, rng: Rng, pitch: number) {
  const tape = new Tape(rate, 0.3, rng);
  const works: Mode[] = [
    [410 * pitch, 0.5, 0.045],
    [905 * pitch, 0.7, 0.034],
    [1980 * pitch, 0.9, 0.022],
    [3150 * pitch, 0.6, 0.016],
    [4900 * pitch, 0.3, 0.01],
  ];
  const wall: Mode[] = [[172, 0.35, 0.06], [266, 0.4, 0.05]];
  // The pallet lands, slides, and the wheel drops on the next tooth: three tiny sounds within 20 ms.
  tape.strike(0.003, works, { gain: 0.45, contact: 0.0004, spread: 0.01 });
  tape.strike(0.012, works, { gain: 1, contact: 0.0003, spread: 0.01 });
  tape.strike(0.012, wall, { gain: 0.8, contact: 0.002 });
  tape.strike(0.021, works, { gain: 0.3, contact: 0.0004, spread: 0.02 });
  return finish(tape);
}

export const tick = (rate: number, rng: Rng) => clockBeat(rate, rng, 1.05);
export const tock = (rate: number, rng: Rng) => clockBeat(rate, rng, 0.86);

/** Surface noise of an old record: hiss, dust, and one scratch that comes round every turn at 78 rpm. */
export function recordNoise(rate: number, rng: Rng) {
  const turn = 60 / 78;
  const turns = 13;
  const tape = new Tape(rate, turn * (turns + 1), rng);
  tape.noise(0, tape.seconds, { center: 2600, q: 0.45, gain: (t) => 0.05 * (1 + 0.18 * Math.sin((2 * Math.PI * t) / turn)) });
  tape.grains(0, tape.seconds, { rate: 34, band: [900, 5200], decay: [0.0006, 0.003], gain: 0.6, contrast: 5 });
  for (let i = 0; i <= turns; i++) {
    tape.strike(i * turn + 0.21, [[1350, 1, 0.003], [3100, 0.6, 0.002]], { gain: rng.range(0.16, 0.34), contact: 0.0002 });
  }
  return finishLoop(tape, turn);
}

/** The needle finds the groove: a bump, a scrape. */
export function needleDrop(rate: number, rng: Rng) {
  const tape = new Tape(rate, 0.7, rng);
  tape.strike(0.004, [[88, 1, 0.12], [172, 0.7, 0.08], [640, 0.3, 0.03]], { gain: 0.9, contact: 0.003 });
  tape.burst(0.006, { band: [500, 4200], decay: 0.03, gain: 0.5 });
  tape.noise(0.02, 0.6, { center: 1700, q: 0.8, gain: curve([[0, 0.2], [0.1, 0.07], [0.5, 0]]) });
  tape.strike(0.17, [[96, 1, 0.09], [210, 0.6, 0.06]], { gain: 0.3, contact: 0.003 });
  return finish(tape);
}

/** The needle is knocked out of its groove. */
export function needleScratch(rate: number, rng: Rng) {
  const tape = new Tape(rate, 0.6, rng);
  const sweep = curve([[0, 0], [0.05, 1], [0.11, 0.25], [0.19, 0.9], [0.34, 0]]);
  tape.noise(0.004, 0.4, { center: (t) => 700 + 2300 * sweep(t), q: 2.4, gain: (t) => 0.55 * sweep(t) });
  tape.strike(0.01, [[92, 1, 0.1], [240, 0.7, 0.06], [1100, 0.4, 0.02]], { gain: 0.8, contact: 0.002 });
  tape.strike(0.37, [[101, 1, 0.08], [260, 0.6, 0.05]], { gain: 0.5, contact: 0.003 });
  return finish(tape);
}
