import { BLOCK, SAMPLE_RATE, clamp, dbToGain, smoothing } from '../base';
import { Biquad } from '../biquad';

/** Gains are worked out once per slice and glide in between. */
const SLICE = 16;
const SLICES = BLOCK / SLICE;

/** Multiplies both channels by a gain that moves linearly from `from` to `to` over one slice. */
function glide(left: Float32Array, right: Float32Array, at: number, from: number, to: number): void {
  const step = (to - from) / SLICE;
  for (let i = 0, g = from + step; i < SLICE; i++, g += step) { left[at + i] *= g; right[at + i] *= g; }
}

const peakOf = (left: Float32Array, right: Float32Array, at: number) => {
  let p = 0;
  for (let i = at; i < at + SLICE; i++) { const a = Math.abs(left[i]), b = Math.abs(right[i]); if (a > p) p = a; if (b > p) p = b; }
  return p;
};
const powerOf = (left: Float32Array, right: Float32Array, at: number) => {
  let e = 0;
  for (let i = at; i < at + SLICE; i++) e += left[i] * left[i] + right[i] * right[i];
  return e / (2 * SLICE);
};
const powerDb = (p: number) => (p > 1e-12 ? 10 * Math.log10(p) : -120);

export interface CompressorSettings { /** dB */ threshold: number; ratio: number; /** dB */ knee: number; /** seconds */ attack: number; release: number; /** dB */ makeUp: number }

export class Compressor {
  private reduction = 0;
  private gain: number;

  constructor(private settings: CompressorSettings) { this.gain = dbToGain(settings.makeUp); }

  set(settings: CompressorSettings): void { this.settings = settings; }

  process(left: Float32Array, right: Float32Array): void {
    const { threshold, ratio, knee, makeUp } = this.settings;
    const attack = smoothing(this.settings.attack, SLICE), release = smoothing(this.settings.release, SLICE);
    for (let s = 0; s < SLICES; s++) {
      const over = 20 * Math.log10(Math.max(1e-6, peakOf(left, right, s * SLICE))) - threshold;
      const wanted = (1 / ratio - 1) * (over <= -knee / 2 ? 0 : over >= knee / 2 ? over : (over + knee / 2) ** 2 / (2 * knee));
      this.reduction += (wanted - this.reduction) * (wanted < this.reduction ? attack : release);
      const gain = dbToGain(this.reduction + makeUp);
      glide(left, right, s * SLICE, this.gain, gain);
      this.gain = gain;
    }
  }
}

/** The `compressor` slider: from gentle evening-out to a dense, loud sound. */
export const compressorSettings = (amount: number): CompressorSettings => ({
  threshold: -12 - 16 * amount, ratio: 1.5 + 3.5 * amount, knee: 10, attack: 0.006, release: 0.14, makeUp: 0.5 + 12 * amount,
});

/** Brings quiet and loud passages of speech to about the same level, slowly, and leaves pauses alone. */
class Leveller {
  private power = 0;
  private loudest = -120;
  private boost = 0;
  private gain = 1;

  process(left: Float32Array, right: Float32Array, amount: number): void {
    const follow = smoothing(0.12, SLICE), up = smoothing(0.5, SLICE), down = smoothing(0.12, SLICE), rest = smoothing(1.2, SLICE);
    const forget = (8 * SLICE) / SAMPLE_RATE;
    for (let s = 0; s < SLICES; s++) {
      this.power += (powerOf(left, right, s * SLICE) - this.power) * follow;
      const level = powerDb(this.power);
      this.loudest = Math.max(level, this.loudest - forget);
      const talking = level > -50 && level > this.loudest - 14;
      const wanted = talking ? clamp((-18.5 - level) * 0.75, -10, 12) * amount : 0;
      this.boost += (wanted - this.boost) * (talking ? (wanted > this.boost ? up : down) : rest);
      const gain = dbToGain(this.boost);
      glide(left, right, s * SLICE, this.gain, gain);
      this.gain = gain;
    }
  }
}

/** Turns the band of sharp s sounds down for as long as they stick out. */
class DeEsser {
  private readonly band = new Biquad('highpass', 5600, 0.8);
  private readonly bandL = new Float32Array(BLOCK);
  private readonly bandR = new Float32Array(BLOCK);
  private sharp = 0;
  private whole = 0;
  private cut = 0;

  process(left: Float32Array, right: Float32Array, amount: number): void {
    const { band, bandL, bandR } = this;
    band.run(left, right, bandL, bandR);
    const fast = smoothing(0.002, SLICE), slow = smoothing(0.03, SLICE), attack = smoothing(0.0015, SLICE), release = smoothing(0.05, SLICE);
    for (let s = 0; s < SLICES; s++) {
      const at = s * SLICE;
      this.sharp += (powerOf(bandL, bandR, at) - this.sharp) * fast;
      this.whole += (powerOf(left, right, at) - this.whole) * slow;
      const sharp = powerDb(this.sharp);
      const over = sharp > -42 ? sharp - (powerDb(this.whole) - 7) : 0;
      const wanted = 1 - dbToGain(-clamp(over, 0, 12) * amount);
      const before = this.cut;
      this.cut += (wanted - before) * (wanted > before ? attack : release);
      const step = (this.cut - before) / SLICE;
      for (let i = 0, c = before + step; i < SLICE; i++, c += step) { left[at + i] -= bandL[at + i] * c; right[at + i] -= bandR[at + i] * c; }
    }
  }
}

/** The `voice` slider: takes away rumble and mud, adds clarity, tames s sounds and keeps the level even. */
export class VoiceFx {
  private readonly rumble1 = new Biquad();
  private readonly rumble2 = new Biquad();
  private readonly mud = new Biquad();
  private readonly presence = new Biquad();
  private readonly air = new Biquad();
  private readonly deEsser = new DeEsser();
  private readonly leveller = new Leveller();
  private readonly compressor: Compressor;
  private amount: number;
  private target: number;

  constructor(amount: number) {
    this.amount = this.target = amount;
    this.compressor = new Compressor(this.compression());
    this.tune();
  }

  set(amount: number): void { this.target = amount; }

  private compression(): CompressorSettings {
    const a = this.amount;
    return { threshold: -20, ratio: 1 + 1.8 * a, knee: 12, attack: 0.004, release: 0.11, makeUp: 4.5 * Math.sqrt(a) };
  }

  private tune(): void {
    const a = this.amount;
    const corner = 30 + 55 * a;
    this.rumble1.set('highpass', corner, 0.541);
    this.rumble2.set('highpass', corner, 1.307);
    this.mud.set('bell', 290, 1, -4 * a);
    this.presence.set('bell', 4000, 0.7, 4 * a);
    this.air.set('highShelf', 9500, 0.7, 2.5 * a);
  }

  process(left: Float32Array, right: Float32Array): void {
    if (this.amount !== this.target) {
      const d = this.target - this.amount;
      this.amount = Math.abs(d) < 0.01 ? this.target : this.amount + d * 0.4;
      this.tune();
      this.compressor.set(this.compression());
    }
    this.rumble1.run(left, right);
    this.rumble2.run(left, right);
    this.mud.run(left, right);
    this.leveller.process(left, right, this.amount);
    this.presence.run(left, right);
    this.air.run(left, right);
    this.deEsser.process(left, right, this.amount);
    this.compressor.process(left, right);
  }
}
