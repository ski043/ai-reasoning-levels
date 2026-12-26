import { type Burst, type Player, type Tone, hiss, roomEcho } from "./instruments";
import { random } from "./random";

const FAINT = 0.0001;
const TURN = Math.PI * 2;

/** A second-order filter whose pitch may move. */
class Filter {
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private z1 = 0;
  private z2 = 0;

  constructor(private readonly kind: "bandpass" | "lowpass", private readonly q: number, private readonly rate: number, frequency: number) {
    this.tune(frequency);
  }

  tune(frequency: number): void {
    const w = (TURN * Math.min(frequency, this.rate * 0.49)) / this.rate;
    const cos = Math.cos(w);
    const low = this.kind === "lowpass";
    const alpha = Math.sin(w) / (2 * (low ? 10 ** (this.q / 20) : this.q));
    const a0 = 1 + alpha;
    this.b0 = (low ? (1 - cos) / 2 : alpha) / a0;
    this.b1 = (low ? 1 - cos : 0) / a0;
    this.b2 = (low ? (1 - cos) / 2 : -alpha) / a0;
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  run(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

/** A sawtooth with its corner rounded off, so that it does not whistle. */
class Saw {
  private phase = 0;

  constructor(private readonly rate: number) {}

  next(frequency: number): number {
    const step = frequency / this.rate;
    this.phase += step;
    if (this.phase >= 1) this.phase -= 1;
    const p = this.phase;
    let y = 2 * p - 1;
    if (p < step) {
      const x = p / step;
      y -= 2 * x - x * x - 1;
    } else if (p > 1 - step) {
      const x = (p - 1) / step;
      y -= x * x + 2 * x + 1;
    }
    return y;
  }
}

/** Straight lines between points in time, as [seconds, value]. */
function line(points: [number, number][]): (t: number) => number {
  let k = 0;
  return (t) => {
    while (k < points.length - 2 && t > points[k + 1][0]) k++;
    const [t0, v0] = points[k];
    const [t1, v1] = points[k + 1];
    return v0 + (v1 - v0) * Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  };
}

function sides(pan: number | undefined): [number, number] {
  if (pan === undefined) return [1, 1];
  const a = ((Math.min(1, Math.max(-1, pan)) + 1) * Math.PI) / 4;
  return [Math.cos(a), Math.sin(a)];
}

/** Fourier transform in place; the length must be a power of two. */
function fourier(re: Float64Array, im: Float64Array, back: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((TURN * i) / n);
    sin[i] = Math.sin((TURN * i) / n) * (back ? 1 : -1);
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    const stride = n / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0, w = 0; k < half; k++, w += stride) {
        const a = start + k;
        const b = a + half;
        const x = re[b] * cos[w] - im[b] * sin[w];
        const y = re[b] * sin[w] + im[b] * cos[w];
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
}

/**
 * Two dry tracks and two that go to the echo, filled by plain arithmetic. A
 * short click costs only as much as it is long, which makes this many times
 * faster than an audio graph, and it can run away from the page, in a worker.
 */
export class Tape implements Player {
  readonly length: number;
  private readonly left: Float32Array<ArrayBuffer>;
  private readonly right: Float32Array<ArrayBuffer>;
  private readonly wetLeft: Float32Array;
  private readonly wetRight: Float32Array;
  private readonly noise: Float32Array;

  constructor(seconds: number, readonly rate: number) {
    this.length = Math.ceil(seconds * rate);
    this.left = new Float32Array(this.length);
    this.right = new Float32Array(this.length);
    this.wetLeft = new Float32Array(this.length);
    this.wetRight = new Float32Array(this.length);
    this.noise = hiss(rate, 3.2, random(5));
  }

  private put(i: number, l: number, r: number, wet: number): void {
    this.left[i] += l;
    this.right[i] += r;
    this.wetLeft[i] += l * wet;
    this.wetRight[i] += r * wet;
  }

  tone(time: number, { frequency, to = frequency, glide = 1, level, attack, lasts, pan, wet }: Tone): void {
    const { rate } = this;
    const [l, r] = sides(pan);
    const from = Math.round(time * rate);
    const count = Math.min(Math.ceil(lasts * rate), this.length - from);
    const rise = Math.max(1, Math.round(attack * rate));
    const fade = (FAINT / level) ** (1 / Math.max(1, lasts * rate - rise));
    const bend = (to / frequency) ** (1 / (glide * rate));
    const bends = Math.round(glide * rate);
    let gain = level;
    let turn = (TURN * frequency) / rate;
    let cos = Math.cos(turn);
    let sin = Math.sin(turn);
    let x = 1;
    let y = 0;
    for (let i = 0; i < count; i++) {
      if (bend !== 1 && i < bends) {
        turn *= bend;
        cos = Math.cos(turn);
        sin = Math.sin(turn);
      }
      const nx = x * cos - y * sin;
      y = x * sin + y * cos;
      x = nx;
      const g = i < rise ? (level * i) / rise : (gain *= fade);
      this.put(from + i, y * g * l, y * g * r, wet);
    }
  }

  burst(time: number, { level, lasts, from: high, to: low, q = 0.7, pan = 0, kind = "bandpass", attack = 0.002, wet = 0 }: Burst): void {
    const { rate, noise } = this;
    const [l, r] = sides(pan);
    const from = Math.round(time * rate);
    const count = Math.min(Math.ceil(lasts * rate), this.length - from);
    const rise = Math.max(1, Math.round(attack * rate));
    const fade = (FAINT / level) ** (1 / Math.max(1, lasts * rate - rise));
    const filter = new Filter(kind, q, rate, high);
    let read = Math.floor(((time * 7.31 + high * 0.001) % 1.5) * rate);
    let gain = level;
    for (let i = 0; i < count; i++) {
      if (i % 24 === 0) filter.tune(high * (low / high) ** (i / (lasts * rate)));
      const y = filter.run(noise[read]);
      if (++read === noise.length) read = 0;
      const g = i < rise ? (level * i) / rise : (gain *= fade);
      this.put(from + i, y * g * l, y * g * r, wet);
    }
  }

  /** Strings: a few saws, slightly apart, behind a soft filter. */
  strings(time: number, pitches: number[], lasts: number, level: number, bright: number): void {
    const { rate } = this;
    const from = Math.round(time * rate);
    const count = Math.min(Math.ceil((lasts + 0.16) * rate), this.length - from);
    const gain = line([[0, 0], [Math.min(0.22, lasts * 0.4), level], [lasts * 0.75, level], [lasts + 0.16, 0]]);
    const near = sides(-0.5);
    const voices = pitches.flatMap((f) => [-1, 1].map((side) => ({ saw: new Saw(rate), f: f * 2 ** ((side * 6) / 1200), l: side < 0 ? near[0] : near[1], r: side < 0 ? near[1] : near[0] })));
    const left = new Filter("lowpass", 1, rate, bright);
    const right = new Filter("lowpass", 1, rate, bright);
    for (let i = 0; i < count; i++) {
      let l = 0;
      let r = 0;
      for (const v of voices) {
        const y = v.saw.next(v.f);
        l += y * v.l;
        r += y * v.r;
      }
      const g = gain(i / rate);
      this.put(from + i, left.run(l) * g, right.run(r) * g, 1);
    }
  }

  /** Voices that shout with joy: a gliding tone behind the shape of a mouth. */
  cheer(time: number, base: number, lasts: number, level: number, pan: number, up: number): void {
    const { rate } = this;
    const [l, r] = sides(pan);
    const from = Math.round(time * rate);
    const count = Math.min(Math.ceil(lasts * rate), this.length - from);
    const gain = line([[0, 0], [lasts * 0.22, level], [lasts * 0.6, level * 0.7], [lasts, 0]]);
    const glide = line([[0, base * 0.92], [lasts * 0.3, base * up], [lasts, base * 0.86]]);
    const small = base > 260 ? 1.14 : 1;
    const mouth = [[520, 6, 1], [980, 8, 0.55], [2500, 9, 0.16]].map(([f, q, share]) => ({ filter: new Filter("bandpass", q, rate, f * small), share }));
    const saw = new Saw(rate);
    for (let i = 0; i < count; i++) {
      const t = i / rate;
      const x = saw.next(glide(t) + base * 0.014 * Math.sin(TURN * 5.2 * t));
      let y = 0;
      for (const m of mouth) y += m.filter.run(x) * m.share;
      y *= gain(t);
      this.put(from + i, y * l, y * r, 1);
    }
  }

  /** Many people talking at once, some way off. */
  murmur(points: [number, number][]): void {
    const gain = line(points);
    const filter = new Filter("bandpass", 0.7, this.rate, 900);
    for (let i = 0; i < this.length; i++) {
      const y = filter.run(this.noise[i % this.noise.length]) * gain(i / this.rate);
      this.put(i, y, y, 1);
    }
  }

  /** Adds the echo and evens out the loud and the quiet. The tape is used up by this. */
  finish(echo: number): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
    this.reverberate(echo);
    this.compress();
    return [this.left, this.right];
  }

  private reverberate(level: number): void {
    const { rate } = this;
    const room = [11, 12].map((seed) => roomEcho(rate, 2.4, random(seed)));
    let power = 0;
    for (const channel of room) for (const v of channel) power += v * v;
    // The same scale that a browser gives its own echo.
    const scale = (level * 0.00125 * (44100 / rate)) / Math.sqrt(power / (2 * room[0].length));
    const size = 2 ** Math.ceil(Math.log2(this.length + room[0].length));
    // Left and right travel together, as the two halves of a complex number.
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    const hre = new Float64Array(size);
    const him = new Float64Array(size);
    re.set(this.wetLeft);
    im.set(this.wetRight);
    hre.set(room[0]);
    him.set(room[1]);
    fourier(re, im, false);
    fourier(hre, him, false);
    for (let i = 0; i <= size / 2; i++) {
      const j = (size - i) % size;
      // Take the two real signals apart, multiply each by its own echo, and put them back together.
      const lr = (re[i] + re[j]) / 2, li = (im[i] - im[j]) / 2, rr = (im[i] + im[j]) / 2, ri = (re[j] - re[i]) / 2;
      const ar = (hre[i] + hre[j]) / 2, ai = (him[i] - him[j]) / 2, br = (him[i] + him[j]) / 2, bi = (hre[j] - hre[i]) / 2;
      const xr = lr * ar - li * ai, xi = lr * ai + li * ar, yr = rr * br - ri * bi, yi = rr * bi + ri * br;
      re[i] = xr - yi;
      im[i] = xi + yr;
      re[j] = xr + yi;
      im[j] = yr - xi;
    }
    fourier(re, im, true);
    const k = scale / size;
    for (let i = 0; i < this.length; i++) {
      this.left[i] += re[i] * k;
      this.right[i] += im[i] * k;
    }
  }

  private compress(): void {
    const { left, right, rate } = this;
    const [threshold, knee, ratio] = [-14, 30, 3.5];
    const attack = 1 - Math.exp(-1 / (0.004 * rate));
    const release = 1 - Math.exp(-1 / (0.22 * rate));
    // Look a few milliseconds ahead, so that the first edge of a bang is caught too.
    const ahead = Math.round(0.006 * rate);
    let cut = 0;
    let peak = 0;
    for (let i = 0; i < this.length; i++) {
      const j = Math.min(this.length - 1, i + ahead);
      const over = 20 * Math.log10(Math.max(1e-6, Math.abs(left[j]), Math.abs(right[j]))) - threshold;
      const goal = over <= 0 ? 0 : (1 / ratio - 1) * (over < knee ? (over * over) / (2 * knee) : over - knee / 2);
      cut += (goal - cut) * (goal < cut ? attack : release);
      const gain = 10 ** (cut / 20);
      left[i] *= gain;
      right[i] *= gain;
      peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
    }
    const gain = Math.min(1.17, 0.97 / peak);
    for (let i = 0; i < this.length; i++) {
      left[i] *= gain;
      right[i] *= gain;
    }
  }
}
