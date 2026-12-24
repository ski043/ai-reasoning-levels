// Effects that go on sounding after the item has ended.
import { BLOCK, SAMPLE_RATE, dbToGain } from '../base';
import { Biquad, flush } from '../biquad';

class Delay {
  private readonly buffer: Float32Array;
  private readonly mask: number;
  private at = 0;
  constructor(private readonly length: number) {
    const size = 2 ** Math.ceil(Math.log2(length + 1));
    this.buffer = new Float32Array(size);
    this.mask = size - 1;
  }
  read(): number { return this.buffer[(this.at - this.length) & this.mask]; }
  write(x: number): void { this.buffer[this.at] = x; this.at = (this.at + 1) & this.mask; }
  /** Smears a sound in time without changing its colour. */
  diffuse(x: number, k: number): number {
    const d = this.read(), v = x - k * d;
    this.write(v);
    return d + k * v;
  }
}

const LINES = [1433, 1601, 1867, 2053, 2251, 2399, 2617, 2797];
const DIFFUSERS_L = [142, 379, 107, 277].map((n) => Math.round(n * 1.6));
const DIFFUSERS_R = [151, 353, 113, 293].map((n) => Math.round(n * 1.6));
const PRE_DELAY = Math.round(0.012 * SAMPLE_RATE);

/** Seconds until the last sound has died away. */
export const reverbTail = (amount: number) => reverbTime(amount) * 1.05 + 0.1;
export const echoTail = (amount: number) => ECHO_TIME * Math.ceil(Math.log(dbToGain(-52)) / Math.log(echoFeedback(amount)));

const reverbTime = (amount: number) => 0.55 + 1.35 * amount;
const ECHO_TIME = 0.3;
const echoFeedback = (amount: number) => 0.25 + 0.33 * amount;

/** A warm room to small hall: eight delay lines that feed each other, darker the longer they ring. */
export class Reverb {
  private readonly preL = new Delay(PRE_DELAY);
  private readonly preR = new Delay(PRE_DELAY);
  private readonly diffL = DIFFUSERS_L.map((n) => new Delay(n));
  private readonly diffR = DIFFUSERS_R.map((n) => new Delay(n));
  private readonly lines = LINES.map((n) => new Delay(n));
  private readonly damp = new Float64Array(8);
  private readonly decay = new Float64Array(8);
  private readonly low = new Biquad('highpass', 170, 0.6);
  private readonly inL = new Float32Array(BLOCK);
  private readonly inR = new Float32Array(BLOCK);
  private wet = 0;
  private wetTarget = 0;

  constructor(amount: number) { this.set(amount); this.wet = this.wetTarget; }

  set(amount: number): void {
    LINES.forEach((n, i) => { this.decay[i] = 10 ** ((-3 * n) / (reverbTime(amount) * SAMPLE_RATE)); });
    this.wetTarget = 0.42 * amount ** 0.8;
  }

  process(left: Float32Array, right: Float32Array): void {
    const { inL, inR, lines, damp, decay, diffL, diffR } = this;
    this.low.run(left, right, inL, inR);
    const step = (this.wetTarget - this.wet) / BLOCK;
    let wet = this.wet;
    for (let i = 0; i < BLOCK; i++) {
      let l = this.preL.read(), r = this.preR.read();
      this.preL.write(inL[i]); this.preR.write(inR[i]);
      for (let d = 0; d < 4; d++) { l = diffL[d].diffuse(l, 0.62); r = diffR[d].diffuse(r, 0.62); }
      let sum = 0, outL = 0, outR = 0;
      for (let k = 0; k < 8; k++) {
        const y = lines[k].read();
        damp[k] += (y - damp[k]) * 0.42;
        sum += damp[k] * decay[k];
        const s = k & 4 ? -y : y;
        if (k & 1) outR += s; else outL += s;
      }
      // Householder mix: every line hears all others, no energy is lost or gained.
      sum *= 0.25;
      for (let k = 0; k < 8; k++) lines[k].write(damp[k] * decay[k] - sum + (k & 1 ? r : l) * (k & 2 ? -0.5 : 0.5));
      wet += step;
      left[i] += outL * wet;
      right[i] += outR * wet;
    }
    this.wet = this.wetTarget;
    for (let k = 0; k < 8; k++) damp[k] = flush(damp[k]);
  }
}

/** Clear repeats that wander between the sides and get softer and darker. */
export class Echo {
  private readonly lineL = new Delay(Math.round(ECHO_TIME * SAMPLE_RATE));
  private readonly lineR = new Delay(Math.round(ECHO_TIME * SAMPLE_RATE));
  private readonly low = new Biquad('highpass', 180, 0.6);
  private readonly high = new Biquad('lowpass', 6000, 0.6);
  private readonly backL = new Float32Array(BLOCK);
  private readonly backR = new Float32Array(BLOCK);
  private darkL = 0;
  private darkR = 0;
  private feedback = 0;
  private wet = 0;
  private wetTarget = 0;

  constructor(amount: number) { this.set(amount); this.wet = this.wetTarget; }

  set(amount: number): void {
    this.feedback = echoFeedback(amount);
    this.wetTarget = 0.6 * amount ** 0.8;
  }

  process(left: Float32Array, right: Float32Array): void {
    const { backL, backR, lineL, lineR, feedback } = this;
    let l = this.darkL, r = this.darkR;
    for (let i = 0; i < BLOCK; i++) {
      l += (lineL.read() - l) * 0.55; r += (lineR.read() - r) * 0.55;
      backL[i] = l; backR[i] = r;
      lineL.write(0.72 * left[i] + 0.28 * right[i] + feedback * (0.35 * l + 0.65 * r));
      lineR.write(0.28 * left[i] + 0.72 * right[i] + feedback * (0.65 * l + 0.35 * r));
    }
    this.darkL = flush(l); this.darkR = flush(r);
    this.low.run(backL, backR);
    this.high.run(backL, backR);
    const step = (this.wetTarget - this.wet) / BLOCK;
    let wet = this.wet;
    for (let i = 0; i < BLOCK; i++) { wet += step; left[i] += backL[i] * wet; right[i] += backR[i] * wet; }
    this.wet = this.wetTarget;
  }
}
