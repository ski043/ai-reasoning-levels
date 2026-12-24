import type { AudioFx } from '../../types';
import { BLOCK, SAMPLE_RATE, clamp } from '../base';
import { DENOISE_DELAY, Denoise } from './denoise';
import { Compressor, VoiceFx, compressorSettings } from './dynamics';
import { Eq } from './eq';
import { createPreset, isPreset, type Preset } from './presets';
import { Echo, Reverb, echoTail, reverbTail } from './space';

/** AudioFx with every value present and in range. Pitch is not here: it belongs to the source. */
export interface FxPlan {
  voice: number; denoise: number; bass: number; mid: number; treble: number; compressor: number; preset: string | null;
  reverb: number; echo: number;
}

const inRange = (v: number | undefined, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : 0);

export const planFx = (fx: AudioFx | undefined): FxPlan => ({
  voice: inRange(fx?.voice, 0, 1), denoise: inRange(fx?.denoise, 0, 1),
  bass: inRange(fx?.bass, -12, 12), mid: inRange(fx?.mid, -12, 12), treble: inRange(fx?.treble, -12, 12),
  compressor: inRange(fx?.compressor, 0, 1), preset: isPreset(fx?.preset) ? fx.preset : null,
  reverb: inRange(fx?.reverb, 0, 1), echo: inRange(fx?.echo, 0, 1),
});
export const semitonesOf = (fx: AudioFx | undefined) => inRange(fx?.pitch, -12, 12);

const hasEq = (p: FxPlan) => p.bass !== 0 || p.mid !== 0 || p.treble !== 0;

/** Which effects are on. While this stays the same, sliders can move without starting afresh. */
export const structureOf = (p: FxPlan) =>
  `${p.denoise > 0 ? 'd' : ''}${p.voice > 0 ? 'v' : ''}${hasEq(p) ? 'q' : ''}${p.compressor > 0 ? 'c' : ''}${p.reverb > 0 ? 'r' : ''}${p.echo > 0 ? 'e' : ''}|${p.preset ?? ''}`;

/** Effects that act on the sound itself, before volume and fades. */
export class Inserts {
  private readonly denoise: Denoise | null;
  private readonly voice: VoiceFx | null;
  private readonly eq: Eq | null;
  private readonly compressor: Compressor | null;
  private readonly preset: Preset | null;
  /** Blocks by which the output lags behind the input. */
  readonly delay: number;
  /** Seconds after which it no longer matters where playback began. */
  readonly settle: number;
  readonly empty: boolean;

  constructor(plan: FxPlan) {
    this.denoise = plan.denoise > 0 ? new Denoise(plan.denoise) : null;
    this.voice = plan.voice > 0 ? new VoiceFx(plan.voice) : null;
    this.eq = hasEq(plan) ? new Eq(plan) : null;
    this.compressor = plan.compressor > 0 ? new Compressor(compressorSettings(plan.compressor)) : null;
    this.preset = createPreset(plan.preset ?? undefined);
    this.delay = ((this.denoise ? DENOISE_DELAY : 0) + (this.preset?.delay ?? 0)) / BLOCK;
    this.settle = Math.max(this.voice ? 1.5 : 0, this.denoise ? 0.4 : 0, this.compressor ? 0.6 : 0, this.preset ? 0.4 : 0, this.eq ? 0.06 : 0);
    this.empty = !this.denoise && !this.voice && !this.eq && !this.compressor && !this.preset;
  }

  set(plan: FxPlan): void {
    this.denoise?.set(plan.denoise);
    this.voice?.set(plan.voice);
    this.eq?.set(plan);
    this.compressor?.set(compressorSettings(plan.compressor));
  }

  /** The part that wants to hear some of the file before it starts, if any. */
  get listener(): Denoise | null { return this.denoise; }

  /** `block` is the timeline block of the input; the output belongs `delay` blocks earlier. */
  process(left: Float32Array, right: Float32Array, block: number): void {
    this.denoise?.process(left, right);
    this.voice?.process(left, right);
    this.eq?.process(left, right);
    this.compressor?.process(left, right);
    this.preset?.process(left, right, block - (this.denoise ? DENOISE_DELAY / BLOCK : 0));
  }
}

/** Effects that ring on after the item has ended. They come after volume and fades. */
export class Tails {
  private readonly reverb: Reverb | null;
  private readonly echo: Echo | null;
  constructor(plan: FxPlan) {
    this.reverb = plan.reverb > 0 ? new Reverb(plan.reverb) : null;
    this.echo = plan.echo > 0 ? new Echo(plan.echo) : null;
  }
  set(plan: FxPlan): void { this.reverb?.set(plan.reverb); this.echo?.set(plan.echo); }
  /** Echo first, so its repeats sound in the same room. */
  process(left: Float32Array, right: Float32Array): void { this.echo?.process(left, right); this.reverb?.process(left, right); }
}

/** Blocks for which a sound with these effects can be heard after its end. */
export const tailBlocks = (plan: FxPlan) =>
  Math.ceil((((plan.reverb > 0 ? reverbTail(plan.reverb) : 0) + (plan.echo > 0 ? echoTail(plan.echo) : 0)) * SAMPLE_RATE) / BLOCK);
