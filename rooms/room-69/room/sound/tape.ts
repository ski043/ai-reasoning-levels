/** A strip of sound that is written sample by sample. */
export const RATE = 44_100;
const TAU = Math.PI * 2;

/** Random numbers that are the same every time. */
export function dice(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Pitch in hertz, how loud, and after how many seconds it has faded to a third. */
export type Partial = [pitch: number, loud: number, fade: number];
type Curve = number | ((share: number) => number);
const value = (curve: Curve, share: number) => (typeof curve === "number" ? curve : curve(share));

/** From one value to another; pitches glide evenly to the ear. */
export const glide = (from: number, to: number) => (share: number) => from * (to / from) ** share;
/** Quick start, long end. */
export const puff = (start: number, bend = 3) => (share: number) => Math.min(1, share / start) * Math.max(0, 1 - share) ** bend;
/** Comes and goes. */
export const swell = (share: number) => Math.sin(Math.PI * share) ** 2;

export class Tape {
  readonly data: Float32Array<ArrayBuffer>;
  readonly chance: () => number;

  constructor(seconds: number, seed = 1) {
    this.data = new Float32Array(Math.ceil(seconds * RATE));
    this.chance = dice(seed);
  }

  between(low: number, high: number) {
    return low + (high - low) * this.chance();
  }

  /** Something hard is struck and rings on in several pitches. */
  ring(at: number, partials: Partial[], loud = 1) {
    const { data } = this;
    const start = Math.floor(at * RATE);
    for (const [pitch, amount, fade] of partials) {
      if (pitch > RATE * 0.45) continue;
      const r = Math.exp(-1 / (fade * RATE)), c = 2 * Math.cos((TAU * pitch) / RATE) * r, r2 = r * r;
      let before = 0, now = Math.sin((TAU * pitch) / RATE) * amount * loud;
      const end = Math.min(data.length, start + Math.ceil(fade * RATE * 7));
      for (let k = start; k < end; k++) {
        data[k] += now;
        const next = c * now - r2 * before;
        before = now;
        now = next;
      }
    }
  }

  /** Air, cloth, snow, fire: noise through a filter whose pitch can move. `focus` is how narrow it is. */
  breath(at: number, seconds: number, pitch: Curve, focus: number, loud: Curve, kind: "band" | "low" | "high" = "band") {
    const { data, chance } = this;
    const start = Math.floor(at * RATE), count = Math.min(Math.floor(seconds * RATE), data.length - start);
    let one = 0, two = 0, a1 = 0, a2 = 0, a3 = 0, level = 0;
    const k = 1 / focus;
    for (let n = 0; n < count; n++) {
      if (n % 16 === 0) {
        const share = n / count, g = Math.tan((Math.PI * Math.min(value(pitch, share), RATE * 0.45)) / RATE);
        a1 = 1 / (1 + g * (g + k));
        a2 = g * a1;
        a3 = g * a2;
        level = value(loud, share);
      }
      const noise = chance() * 2 - 1, v3 = noise - two;
      const v1 = a1 * one + a2 * v3, v2 = two + a2 * one + a3 * v3;
      one = 2 * v1 - one;
      two = 2 * v2 - two;
      data[start + n] += level * (kind === "band" ? v1 * k : kind === "low" ? v2 : noise - k * v1 - v2);
    }
  }

  /** A voice whose pitch can move. `overtones` are the loudnesses of its multiples. */
  sing(at: number, seconds: number, pitch: Curve, loud: Curve, overtones: number[] = [1]) {
    const { data } = this;
    const start = Math.floor(at * RATE), count = Math.min(Math.floor(seconds * RATE), data.length - start);
    let phase = 0, step = 0, level = 0;
    for (let n = 0; n < count; n++) {
      if (n % 16 === 0) {
        step = (TAU * value(pitch, n / count)) / RATE;
        level = value(loud, n / count);
      }
      phase += step;
      let sum = 0;
      for (let k = 0; k < overtones.length; k++) sum += overtones[k] * Math.sin(phase * (k + 1));
      data[start + n] += sum * level;
    }
  }

  /** Copies another tape onto this one. */
  add(other: Tape, at: number, loud = 1) {
    const start = Math.floor(at * RATE);
    for (let k = 0; k < other.data.length && start + k < this.data.length; k++) this.data[start + k] += other.data[k] * loud;
  }

  /** Brings the loudest moment to 1 and lets the end run out softly. */
  finish() {
    const { data } = this;
    let most = 1e-6;
    for (const sample of data) most = Math.max(most, Math.abs(sample));
    const tail = Math.min(data.length, Math.floor(0.02 * RATE));
    for (let k = 0; k < data.length; k++) data[k] = (data[k] / most) * Math.min(1, (data.length - 1 - k) / tail);
    return data;
  }
}
