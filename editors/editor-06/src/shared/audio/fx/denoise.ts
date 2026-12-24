import { BLOCK, SAMPLE_RATE, dbToGain } from '../base';
import { Fft } from '../fft';

const SIZE = 1024;
const BINS = SIZE / 2 + 1;
/** Output comes this many samples later than input. */
export const DENOISE_DELAY = SIZE - BLOCK;

const WINDOW = Float64Array.from({ length: SIZE }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / SIZE));
/** Four overlapping sin^2 windows add up to 2. */
const OVERLAP = 0.5;

// Noise floor: the lowest smoothed power within about the last two seconds, kept as minima of eight parts.
const PARTS = 8;
const PART_FRAMES = 48;
const SMOOTH = 0.86;
/** The minimum of a fluctuating power lies below its mean by this factor (measured with white noise). */
const MINIMUM_BIAS = 1.75;
/** How much is shown to the estimator before the first sound is played. */
export const DENOISE_LISTEN = Math.round(1.5 * SAMPLE_RATE / BLOCK) * BLOCK;

/**
 * Removes steady background noise (fans, hiss, room). Each frequency band is turned down when it does not rise above
 * the noise floor. The gain follows the decision-directed rule of Ephraim and Malah and is smoothed across bands,
 * which avoids the watery "musical noise" of simple gates.
 */
export class Denoise {
  private readonly fft = new Fft(SIZE);
  private readonly re = new Float64Array(SIZE);
  private readonly im = new Float64Array(SIZE);
  private readonly historyL = new Float32Array(SIZE);
  private readonly historyR = new Float32Array(SIZE);
  private readonly sumL = new Float64Array(SIZE);
  private readonly sumR = new Float64Array(SIZE);

  private readonly power = new Float64Array(BINS);
  private readonly smooth = new Float64Array(BINS);
  private readonly minima = Array.from({ length: PARTS }, () => new Float64Array(BINS).fill(Infinity));
  private readonly lowest = new Float64Array(BINS).fill(Infinity);
  private part = 0;
  private frames = 0;
  private heard = 0;

  /** What passed through in the last frame, relative to the noise. */
  private readonly clean = new Float64Array(BINS);
  private readonly raw = new Float64Array(BINS);
  private readonly gain = new Float64Array(BINS).fill(1);

  constructor(private amount: number) {}

  set(amount: number): void { this.amount = amount; }

  /** Learns the noise from sound that is not played. */
  listen(left: Float32Array, right: Float32Array): void {
    this.analyse(left, right);
    this.trackNoise(left, right);
  }

  /** Forgets the sound heard by `listen`, but not the noise floor. */
  start(): void { this.historyL.fill(0); this.historyR.fill(0); this.heard = 0; }

  process(left: Float32Array, right: Float32Array): void {
    const { re, im, fft, gain, sumL, sumR } = this;
    this.analyse(left, right);
    this.trackNoise(left, right);
    this.findGains();
    // Both channels sit in one complex spectrum. A real, symmetric gain keeps them apart.
    re[0] *= gain[0]; im[0] *= gain[0];
    for (let k = 1; k < SIZE / 2; k++) {
      const g = gain[k];
      re[k] *= g; im[k] *= g; re[SIZE - k] *= g; im[SIZE - k] *= g;
    }
    re[SIZE / 2] *= gain[SIZE / 2]; im[SIZE / 2] *= gain[SIZE / 2];
    fft.inverse(re, im);
    for (let i = 0; i < SIZE; i++) { const w = WINDOW[i] * OVERLAP; sumL[i] += re[i] * w; sumR[i] += im[i] * w; }
    for (let i = 0; i < BLOCK; i++) { left[i] = sumL[i]; right[i] = sumR[i]; }
    sumL.copyWithin(0, BLOCK); sumL.fill(0, SIZE - BLOCK);
    sumR.copyWithin(0, BLOCK); sumR.fill(0, SIZE - BLOCK);
  }

  private analyse(left: Float32Array, right: Float32Array): void {
    const { historyL, historyR, re, im, power } = this;
    historyL.copyWithin(0, BLOCK); historyL.set(left, SIZE - BLOCK);
    historyR.copyWithin(0, BLOCK); historyR.set(right, SIZE - BLOCK);
    for (let i = 0; i < SIZE; i++) { re[i] = historyL[i] * WINDOW[i]; im[i] = historyR[i] * WINDOW[i]; }
    this.fft.forward(re, im);
    power[0] = re[0] ** 2 + im[0] ** 2;
    power[BINS - 1] = re[BINS - 1] ** 2 + im[BINS - 1] ** 2;
    for (let k = 1; k < BINS - 1; k++) {
      const a = re[k], b = im[k], c = re[SIZE - k], d = im[SIZE - k];
      power[k] = (a * a + b * b + c * c + d * d) / 2;
    }
  }

  private trackNoise(left: Float32Array, right: Float32Array): void {
    const { power, smooth, minima, lowest } = this;
    // Digital silence, as before the start of a file, is not background noise. Neither are frames it still reaches into.
    if (isEmpty(left) && isEmpty(right)) this.heard = 0; else this.heard++;
    if (this.heard < SIZE / BLOCK) return;
    if (this.heard === SIZE / BLOCK) { smooth.set(power); return; }
    const current = minima[this.part];
    for (let k = 0; k < BINS; k++) {
      const s = SMOOTH * smooth[k] + (1 - SMOOTH) * power[k];
      smooth[k] = s;
      if (s < current[k]) { current[k] = s; if (s < lowest[k]) lowest[k] = s; }
    }
    if (++this.frames === PART_FRAMES) {
      this.frames = 0;
      this.part = (this.part + 1) % PARTS;
      minima[this.part].fill(Infinity);
      lowest.fill(Infinity);
      for (const m of minima) for (let k = 0; k < BINS; k++) if (m[k] < lowest[k]) lowest[k] = m[k];
    }
  }

  private findGains(): void {
    const { power, lowest, clean, raw, gain } = this;
    const floor = dbToGain(-32 * Math.sqrt(this.amount));
    const strength = MINIMUM_BIAS * (1 + 0.6 * this.amount);
    for (let k = 0; k < BINS; k++) {
      const noise = (lowest[k] === Infinity ? 0 : lowest[k]) * strength + 1e-9;
      const now = power[k] / noise;
      const snr = 0.97 * clean[k] + 0.03 * Math.max(0, now - 1);
      const g = snr / (1 + snr);
      clean[k] = g * g * now;
      raw[k] = g;
    }
    for (let k = 0; k < BINS; k++) {
      const a = raw[k > 1 ? k - 2 : 0], b = raw[k > 0 ? k - 1 : 0], c = raw[k], d = raw[k < BINS - 1 ? k + 1 : k], e = raw[k < BINS - 2 ? k + 2 : BINS - 1];
      const wanted = floor + (1 - floor) * (0.1 * (a + e) + 0.2 * (b + d) + 0.4 * c);
      // Open at once for the start of a word, close gently after it.
      gain[k] = wanted > gain[k] ? wanted : gain[k] + (wanted - gain[k]) * 0.35;
    }
  }
}

const isEmpty = (x: Float32Array) => {
  for (let i = 0; i < x.length; i++) if (x[i] > 2e-6 || x[i] < -2e-6) return false;
  return true;
};
