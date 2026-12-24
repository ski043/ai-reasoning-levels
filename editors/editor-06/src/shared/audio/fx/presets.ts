import { BLOCK, SAMPLE_RATE } from '../base';
import { Biquad } from '../biquad';
import { Fft } from '../fft';
import { Compressor } from './dynamics';

/** One of the characters a voice can take on. */
export interface Preset {
  /** Samples by which the output lags behind, a whole number of blocks. */
  readonly delay: number;
  /** `block` is the position on the timeline grid, so slow movements do not depend on where playback began. */
  process(left: Float32Array, right: Float32Array, block: number): void;
}

const toMono = (left: Float32Array, right: Float32Array) => {
  for (let i = 0; i < left.length; i++) left[i] = right[i] = (left[i] + right[i]) * 0.5;
};

/** Filters around a soft clipper: small speakers and their amplifiers. */
class SmallSpeaker implements Preset {
  readonly delay = 0;
  private readonly even: Compressor;
  constructor(private readonly before: Biquad[], private readonly after: Biquad[], private readonly drive: number, private readonly bias: number, private readonly level: number) {
    this.even = new Compressor({ threshold: -26, ratio: 3.5, knee: 10, attack: 0.004, release: 0.09, makeUp: 9 });
  }
  process(left: Float32Array, right: Float32Array): void {
    toMono(left, right);
    for (const f of this.before) f.run(left, right);
    this.even.process(left, right);
    const { drive, bias, level } = this, rest = Math.tanh(bias);
    for (let i = 0; i < BLOCK; i++) left[i] = right[i] = (Math.tanh(left[i] * drive + bias) - rest) * level;
    for (const f of this.after) f.run(left, right);
  }
}

class Underwater implements Preset {
  readonly delay = 0;
  private readonly low1 = new Biquad();
  private readonly low2 = new Biquad();
  private readonly body = new Biquad('bell', 230, 0.9, 5);
  private readonly lineL = new Float32Array(256);
  private readonly lineR = new Float32Array(256);
  private at = 0;

  process(left: Float32Array, right: Float32Array, block: number): void {
    const t = (block * BLOCK) / SAMPLE_RATE;
    const corner = 520 * 2 ** (0.35 * Math.sin(2 * Math.PI * 0.31 * t) + 0.2 * Math.sin(2 * Math.PI * 0.83 * t + 1));
    this.low1.set('lowpass', corner, 0.6);
    this.low2.set('lowpass', corner * 1.15, 1.1);
    const { lineL, lineR } = this;
    // A gently wandering delay of 0.2 to 2.6 ms bends the pitch like moving water.
    const drift = (time: number, phase: number) => (0.0014 + 0.0012 * Math.sin(2 * Math.PI * 0.6 * time + phase)) * SAMPLE_RATE;
    const next = t + BLOCK / SAMPLE_RATE;
    const l0 = drift(t, 0), l1 = drift(next, 0), r0 = drift(t, 1.3), r1 = drift(next, 1.3);
    const read = (line: Float32Array, lag: number) => {
      const p = this.at - lag, i = Math.floor(p), f = p - i;
      return line[i & 255] * (1 - f) + line[(i + 1) & 255] * f;
    };
    for (let i = 0; i < BLOCK; i++) {
      lineL[this.at & 255] = left[i]; lineR[this.at & 255] = right[i];
      left[i] = read(lineL, l0 + ((l1 - l0) * i) / BLOCK) * 0.85;
      right[i] = read(lineR, r0 + ((r1 - r0) * i) / BLOCK) * 0.85;
      this.at++;
    }
    this.low1.run(left, right);
    this.low2.run(left, right);
    this.body.run(left, right);
  }
}

const SIZE = 1024;

/** Keeps the vowels but forces every pitch to one flat note by lining up all phases. The note is the frame rate: one frame every other block, 94 Hz. */
class Robot implements Preset {
  readonly delay = SIZE - BLOCK;
  private readonly fft = new Fft(SIZE);
  private readonly window = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / SIZE));
  private readonly history = new Float32Array(SIZE);
  private readonly sum = new Float64Array(SIZE + BLOCK);
  private readonly re = new Float64Array(SIZE);
  private readonly im = new Float64Array(SIZE);
  private readonly low = new Biquad('highpass', 110, 0.7);
  private readonly bright = new Biquad('highShelf', 2500, 0.7, 5);

  process(left: Float32Array, right: Float32Array, block: number): void {
    const { history, sum, re, im, window } = this;
    history.copyWithin(0, BLOCK);
    for (let i = 0; i < BLOCK; i++) history[SIZE - BLOCK + i] = (left[i] + right[i]) * 0.5;
    if (block & 1) {
      for (let i = 0; i < SIZE; i++) { re[i] = history[i] * window[i]; im[i] = 0; }
      this.fft.forward(re, im);
      // Alternating signs move the lined-up pulse from the edge to the middle of the frame.
      for (let i = 0; i < SIZE; i++) { const m = Math.sqrt(re[i] * re[i] + im[i] * im[i]); re[i] = i & 1 ? -m : m; im[i] = 0; }
      this.fft.inverse(re, im);
      for (let i = 0; i < SIZE; i++) sum[i] += re[i] * window[i];
    }
    for (let i = 0; i < BLOCK; i++) left[i] = right[i] = Math.tanh(sum[i] * 0.95);
    sum.copyWithin(0, BLOCK); sum.fill(0, SIZE);
    this.low.run(left, right);
    this.bright.run(left, right);
  }
}

const presets: Record<string, () => Preset> = {
  telephone: () => new SmallSpeaker(
    [new Biquad('highpass', 320, 0.6), new Biquad('highpass', 320, 1.1)],
    [new Biquad('bell', 1700, 0.9, 4), new Biquad('lowpass', 3300, 0.6), new Biquad('lowpass', 3300, 1.1)], 1.6, 0.1, 0.68),
  radio: () => new SmallSpeaker(
    [new Biquad('highpass', 170, 0.7), new Biquad('bell', 900, 0.7, 3)],
    [new Biquad('lowpass', 4600, 0.6), new Biquad('lowpass', 5200, 1)], 2.2, 0.18, 0.5),
  megaphone: () => new SmallSpeaker(
    [new Biquad('highpass', 520, 0.8), new Biquad('bell', 1500, 1.6, 9)],
    [new Biquad('highpass', 450, 0.7), new Biquad('bell', 2700, 2.2, 6), new Biquad('lowpass', 4300, 0.9)], 5, 0.3, 0.3),
  underwater: () => new Underwater(),
  robot: () => new Robot(),
};

export const AUDIO_PRESETS = ['none', 'telephone', 'radio', 'megaphone', 'underwater', 'robot'] as const;

export const createPreset = (id: string | undefined): Preset | null => (id && Object.hasOwn(presets, id) ? presets[id]() : null);
export const isPreset = (id: string | undefined): id is string => !!id && Object.hasOwn(presets, id);
