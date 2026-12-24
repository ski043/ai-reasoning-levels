import { RATE, type Stereo } from './dsp.ts';

/** Random access to the samples of one file. Outside the file there is silence. */
export interface SampleSource {
  /** Fills `out` with samples starting at `from`. */
  read(from: number, count: number, out: Stereo): void;
}

/** Keeps a piece of the file in memory, so single samples can be read quickly. */
class Window {
  private source: SampleSource;
  private size = 16384;
  private start = NaN;
  private data: Stereo = { l: new Float32Array(this.size), r: new Float32Array(this.size) };

  constructor(source: SampleSource) {
    this.source = source;
  }

  /** Makes sure from..to can be read, and returns the arrays and their offset. */
  cover(from: number, to: number): { l: Float32Array; r: Float32Array; base: number } {
    const a = Math.floor(from) - 2;
    const b = Math.ceil(to) + 3;
    if (!(a >= this.start && b <= this.start + this.size)) {
      if (b - a > this.size) {
        this.size = (b - a) * 2;
        this.data = { l: new Float32Array(this.size), r: new Float32Array(this.size) };
      }
      // Leaves room on both sides, so reading backwards works as well.
      const room = this.size - (b - a);
      this.start = Number.isFinite(this.start) && a < this.start ? a - Math.floor(room * 0.75) : a - Math.floor(room * 0.25);
      this.source.read(this.start, this.size, this.data);
    }
    return { l: this.data.l, r: this.data.r, base: this.start };
  }
}

const GRAIN = 2048;
const HOP = GRAIN / 2;
const SEARCH = 420;
const HANN = Float32Array.from({ length: GRAIN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / GRAIN));

const cubic = (x: Float32Array, i: number, f: number): number => {
  const a = x[i - 1];
  const b = x[i];
  const c = x[i + 1];
  const d = x[i + 2];
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
};

export interface Travel {
  /** Position in the file, in samples, for an output sample of the clip. */
  at(local: number): number;
  /** +1 or -1. */
  direction: 1 | -1;
  /** True if the position simply moves one sample per sample. */
  plain: boolean;
  keepPitch: boolean;
  /** Frequency ratio of the pitch shift. */
  pitch: number;
}

/**
 * Plays a file along any path through time. Constant speed 1 is a plain copy.
 * Otherwise short overlapping grains follow the path while keeping the pitch;
 * each grain is moved a little so its waveform continues the one before.
 */
export class Player {
  private window: Window;
  private travel: Travel;
  private grains = false;
  private rate = 1;
  private next = 0;
  private lastStart = NaN;
  private tail: Stereo = { l: new Float32Array(HOP), r: new Float32Array(HOP) };
  private ready: Stereo = { l: new Float32Array(HOP), r: new Float32Array(HOP) };
  private readyFrom = NaN;

  constructor(source: SampleSource, travel: Travel) {
    this.window = new Window(source);
    this.travel = travel;
    this.grains = (!travel.plain && travel.keepPitch) || Math.abs(travel.pitch - 1) > 1e-4;
    this.rate = travel.direction * (travel.keepPitch || travel.plain ? travel.pitch : 1);
  }

  /** Writes `count` samples of the clip, starting at its sample `local`. */
  render(local: number, count: number, out: Stereo, at: number): void {
    const { travel } = this;
    if (!this.grains && travel.plain && travel.direction === 1) {
      const from = Math.round(travel.at(local));
      const w = this.window.cover(from, from + count);
      out.l.set(w.l.subarray(from - w.base, from - w.base + count), at);
      out.r.set(w.r.subarray(from - w.base, from - w.base + count), at);
      return;
    }
    if (!this.grains) {
      this.resample(local, count, out, at);
      return;
    }
    let done = 0;
    while (done < count) {
      const sample = local + done;
      if (!(sample >= this.readyFrom && sample < this.readyFrom + HOP)) this.produce(sample);
      const offset = sample - this.readyFrom;
      const n = Math.min(count - done, HOP - offset);
      out.l.set(this.ready.l.subarray(offset, offset + n), at + done);
      out.r.set(this.ready.r.subarray(offset, offset + n), at + done);
      done += n;
    }
  }

  private resample(local: number, count: number, out: Stereo, at: number): void {
    const { travel } = this;
    const STEP = 32;
    for (let i = 0; i < count; i += STEP) {
      const n = Math.min(STEP, count - i);
      const p0 = travel.at(local + i);
      const p1 = travel.at(local + i + n);
      const w = this.window.cover(Math.min(p0, p1), Math.max(p0, p1));
      const speed = Math.abs(p1 - p0) / n;
      // Playing fast folds high tones back; averaging a few reads prevents the worst.
      const taps = Math.min(8, Math.max(1, Math.round(speed)));
      for (let k = 0; k < n; k++) {
        let l = 0;
        let r = 0;
        for (let t = 0; t < taps; t++) {
          const p = p0 + ((p1 - p0) * (k + t / taps)) / n - w.base;
          const j = Math.floor(p);
          l += cubic(w.l, j, p - j);
          r += cubic(w.r, j, p - j);
        }
        out.l[at + i + k] = l / taps;
        out.r[at + i + k] = r / taps;
      }
    }
  }

  /** Makes the HOP samples that contain `sample`. */
  private produce(sample: number): void {
    const index = Math.floor(sample / HOP);
    if (index !== this.next || !Number.isFinite(this.lastStart)) {
      // Jumped here: the grain before this one is needed for the overlap.
      this.lastStart = NaN;
      this.grain(index - 1);
    }
    this.grain(index);
    this.next = index + 1;
    this.readyFrom = index * HOP;
  }

  private grain(index: number): void {
    const { travel, rate, tail, ready } = this;
    const centre = travel.at(index * HOP + HOP);
    let start = centre - HOP * rate;
    if (Number.isFinite(this.lastStart)) start = this.align(this.lastStart + HOP * rate, start);
    const end = start + GRAIN * rate;
    const w = this.window.cover(Math.min(start, end), Math.max(start, end));
    const taps = Math.max(1, Math.min(4, Math.round(Math.abs(rate))));
    for (let i = 0; i < GRAIN; i++) {
      let l = 0;
      let r = 0;
      for (let t = 0; t < taps; t++) {
        const p = start + (i + t / taps) * rate - w.base;
        const j = Math.floor(p);
        l += cubic(w.l, j, p - j);
        r += cubic(w.r, j, p - j);
      }
      const gain = HANN[i] / taps;
      if (i < HOP) {
        ready.l[i] = tail.l[i] + l * gain;
        ready.r[i] = tail.r[i] + r * gain;
      } else {
        tail.l[i - HOP] = l * gain;
        tail.r[i - HOP] = r * gain;
      }
    }
    this.lastStart = start;
  }

  /** Finds the place near `wanted` that looks most like the natural continuation. */
  private align(natural: number, wanted: number): number {
    if (Math.abs(natural - wanted) < 1) return natural;
    const { rate } = this;
    const span = HOP * rate;
    const lo = Math.min(natural, natural + span, wanted - SEARCH, wanted - SEARCH + span, wanted + SEARCH + span);
    const hi = Math.max(natural, natural + span, wanted + SEARCH, wanted + SEARCH + span, wanted - SEARCH + span);
    const w = this.window.cover(lo, hi);
    const score = (offset: number, step: number): number => {
      let dot = 0;
      let energy = 1e-9;
      for (let i = 0; i < HOP; i += step) {
        const a = Math.floor(natural + i * rate) - w.base;
        const b = Math.floor(wanted + offset + i * rate) - w.base;
        const x = w.l[a] + w.r[a];
        const y = w.l[b] + w.r[b];
        dot += x * y;
        energy += y * y;
      }
      return dot / Math.sqrt(energy);
    };
    let best = 0;
    let top = -Infinity;
    for (let offset = -SEARCH; offset <= SEARCH; offset += 6) {
      const s = score(offset, 8);
      if (s > top) { top = s; best = offset; }
    }
    const coarse = best;
    top = -Infinity;
    for (let offset = coarse - 5; offset <= coarse + 5; offset++) {
      const s = score(offset, 3);
      if (s > top) { top = s; best = offset; }
    }
    return wanted + best;
  }
}

export const samplesOf = (seconds: number): number => Math.round(seconds * RATE);
