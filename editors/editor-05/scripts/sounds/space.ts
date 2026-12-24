import { Biquad, RATE, stereo, type Stereo } from '../../shared/audio/dsp.ts';
import { clamp, Dice, Svf, TAU } from './synth.ts';

/** Rooms, echoes, and everything else that happens to a finished track. */

const LINES = [1433, 1601, 1867, 2053, 2251, 2399, 2617, 2797];

/** Eight delays that feed each other, which sounds like a room. Returns only the room, without the sound itself. */
export function reverb(input: Stereo, o: { seconds: number; size?: number; damp?: number; before?: number; low?: number }): Stereo {
  const n = input.l.length;
  const out = stereo(n);
  const size = o.size ?? 1;
  const lengths = LINES.map((l) => Math.round(l * size));
  const lines = lengths.map((l) => new Float32Array(l + 40));
  const at = new Int32Array(8);
  const keep = lengths.map((l) => 10 ** ((-3 * l) / (RATE * o.seconds)));
  const damp = o.damp ?? 0.35;
  const dull = new Float64Array(8);
  const blur = [229, 173, 613, 443].map((l) => ({ buf: new Float32Array(Math.round(l * size)), at: 0 }));
  const wait = Math.round((o.before ?? 0.012) * RATE);
  const hp = new Svf(o.low ?? 180, 0.7);
  const taps = new Float64Array(8);
  for (let i = 0; i < n; i++) {
    const k = i - wait;
    let x = k >= 0 ? (input.l[k] + input.r[k]) * 0.5 : 0;
    const side = k >= 0 ? (input.l[k] - input.r[k]) * 0.5 : 0;
    hp.low(x);
    x = hp.high;
    for (const b of blur) {
      const old = b.buf[b.at];
      const y = x + old * -0.62;
      b.buf[b.at] = y;
      x = old + y * 0.62;
      if (++b.at === b.buf.length) b.at = 0;
    }
    let sum = 0;
    for (let j = 0; j < 8; j++) {
      const line = lines[j];
      // Two of the delays breathe a little, so the room does not ring like a tube.
      let read = at[j] - lengths[j] - (j === 2 || j === 5 ? 8 + 7 * Math.sin((TAU * (j === 2 ? 0.7 : 1.1) * i) / RATE) : 0);
      while (read < 0) read += line.length;
      const a = Math.floor(read);
      const part = read - a;
      const v = part ? line[a] * (1 - part) + line[a + 1 === line.length ? 0 : a + 1] * part : line[a];
      dull[j] += (v - dull[j]) * (1 - damp);
      taps[j] = dull[j];
      sum += dull[j] * keep[j];
    }
    for (let j = 0; j < 8; j++) {
      lines[j][at[j]] = taps[j] * keep[j] - sum * 0.25 + x + (j & 1 ? side : -side) * 0.5;
      if (++at[j] === lines[j].length) at[j] = 0;
    }
    out.l[i] = (taps[0] - taps[2] + taps[4] - taps[6]) * 0.42;
    out.r[i] = (taps[1] - taps[3] + taps[5] - taps[7]) * 0.42;
  }
  return out;
}

/** Repeats that jump from one side to the other and get duller. */
export function echo(input: Stereo, o: { seconds: number; again: number; bright?: number }): Stereo {
  const n = input.l.length;
  const out = stereo(n);
  const d = Math.max(1, Math.round(o.seconds * RATE));
  const [fl, fr, hl, hr] = [new Svf(o.bright ?? 3400, 0.6), new Svf(o.bright ?? 3400, 0.6), new Svf(260, 0.6), new Svf(260, 0.6)];
  for (let i = d; i < n; i++) {
    const l = fl.low((input.l[i - d] + input.r[i - d]) * 0.5 + out.r[i - d] * o.again);
    const r = fr.low(out.l[i - d] * o.again + (i >= 2 * d ? 0 : 0));
    hl.low(l);
    hr.low(r);
    out.l[i] = hl.high;
    out.r[i] = hr.high;
  }
  return out;
}

export function chorus(b: Stereo, amount: number): void {
  const n = b.l.length;
  const size = 2048;
  const lines = [new Float32Array(size), new Float32Array(size)];
  for (let i = 0; i < n; i++) {
    const w = i & (size - 1);
    lines[0][w] = b.l[i];
    lines[1][w] = b.r[i];
    for (let c = 0; c < 2; c++) {
      let wet = 0;
      for (let v = 0; v < 2; v++) {
        const delay = 620 + 260 * Math.sin((TAU * (0.31 + 0.23 * v) * i) / RATE + c * 1.7 + v * 2.4);
        const read = i - delay;
        const a = Math.floor(read);
        const part = read - a;
        wet += lines[c][a & (size - 1)] * (1 - part) + lines[c][(a + 1) & (size - 1)] * part;
      }
      const x = c ? b.r : b.l;
      x[i] = i < size ? x[i] : x[i] * (1 - amount * 0.35) + wet * 0.5 * amount;
    }
  }
}

/** Uneven tape: the pitch wanders a little. */
export function wow(b: Stereo, depth: number, dice: Dice): void {
  const n = b.l.length;
  const [l, r] = [b.l.slice(), b.r.slice()];
  const [p, q] = [dice.next() * TAU, dice.next() * TAU];
  let drift = 0;
  let goal = 0;
  for (let i = 0; i < n; i++) {
    if (i % 24000 === 0) goal = dice.both();
    drift += (goal - drift) * 0.00003;
    const t = i / RATE;
    const delay = 400 + depth * (60 * Math.sin(p + TAU * 0.55 * t) + 5 * Math.sin(q + TAU * 6.3 * t) + 110 * drift);
    const read = i - delay;
    if (read < 0) { b.l[i] = 0; b.r[i] = 0; continue; }
    const a = Math.floor(read);
    const part = read - a;
    b.l[i] = l[a] * (1 - part) + l[a + 1] * part;
    b.r[i] = r[a] * (1 - part) + r[a + 1] * part;
  }
}

export function drive(b: Stereo, amount: number): void {
  const k = 1 / Math.tanh(amount);
  for (const x of [b.l, b.r]) for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * amount) * k;
}

/** Holds loud moments back, so quiet ones can be louder. */
export function compress(b: Stereo, o: { over: number; ratio: number; attack?: number; release?: number }): void {
  const n = b.l.length;
  const up = 1 - Math.exp(-1 / ((o.attack ?? 0.008) * RATE));
  const down = 1 - Math.exp(-1 / ((o.release ?? 0.12) * RATE));
  let env = 0;
  let gain = 1;
  for (let i = 0; i < n; i++) {
    const p = Math.max(Math.abs(b.l[i]), Math.abs(b.r[i]));
    env += (p - env) * (p > env ? up : down);
    if ((i & 7) === 0) gain = env > o.over ? (env / o.over) ** (1 / o.ratio - 1) : 1;
    b.l[i] *= gain;
    b.r[i] *= gain;
  }
}

/** Pushes a track down at every beat of the kick. */
export function duck(b: Stereo, moments: readonly number[], depth: number, seconds: number): void {
  const n = b.l.length;
  const length = Math.round(seconds * RATE);
  for (const at of moments) {
    for (let i = 0; i < length && at + i < n; i++) {
      if (at + i < 0) continue;
      const x = i / length;
      const g = 1 - depth * (1 - x * x * (3 - 2 * x)) * Math.min(1, i / 160);
      b.l[at + i] *= g;
      b.r[at + i] *= g;
    }
  }
}

export function widen(b: Stereo, width: number): void {
  for (let i = 0; i < b.l.length; i++) {
    const m = (b.l[i] + b.r[i]) * 0.5;
    const s = (b.l[i] - b.r[i]) * 0.5 * width;
    b.l[i] = m + s;
    b.r[i] = m - s;
  }
}

export const filter = (b: Stereo, kind: ConstructorParameters<typeof Biquad>[0], freq: number, q?: number, gain?: number): void => new Biquad(kind, freq, q, gain).process(b, b.l.length);

/** Moves the low-pass filter of a whole track from one frequency to another. */
export function sweep(b: Stereo, points: readonly (readonly [seconds: number, freq: number])[], q = 0.8): void {
  const [l, r] = [new Svf(), new Svf()];
  let k = 0;
  for (let i = 0; i < b.l.length; i++) {
    if ((i & 31) === 0) {
      const t = i / RATE;
      while (k + 1 < points.length && points[k + 1][0] <= t) k++;
      const [a, b2] = [points[k], points[Math.min(k + 1, points.length - 1)]];
      const x = b2[0] > a[0] ? clamp((t - a[0]) / (b2[0] - a[0]), 0, 1) : 0;
      const f = a[1] * (b2[1] / a[1]) ** x;
      l.set(f, q);
      r.set(f, q);
    }
    b.l[i] = l.low(b.l[i]);
    b.r[i] = r.low(b.r[i]);
  }
}

/** Dust on a record. */
export function crackle(n: number, dice: Dice): Stereo {
  const out = stereo(n);
  const [l, r] = [new Svf(2600, 0.9), new Svf(2900, 0.9)];
  const [hl, hr] = [new Svf(900, 0.5), new Svf(900, 0.5)];
  let [a, b] = [0, 0];
  for (let i = 0; i < n; i++) {
    if (dice.next() < 9 / RATE) a = dice.both() * (0.25 + dice.next() ** 4 * 1.6);
    if (dice.next() < 9 / RATE) b = dice.both() * (0.25 + dice.next() ** 4 * 1.6);
    l.low(a);
    r.low(b);
    a *= 0.6;
    b *= 0.6;
    hl.low(dice.both());
    hr.low(dice.both());
    out.l[i] = l.band + hl.band * 0.012;
    out.r[i] = r.band + hr.band * 0.012;
  }
  return out;
}
