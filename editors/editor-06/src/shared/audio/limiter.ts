import { BLOCK, SAMPLE_RATE } from './base';

/** -0.3 dBFS. Below this the limiter does not touch a single bit. */
export const CEILING = 10 ** (-0.3 / 20);
const RELEASE = Math.exp(-1 / (0.08 * SAMPLE_RATE));
/** After this many blocks without a peak the limiter has forgotten the past. */
export const LIMITER_MEMORY = Math.ceil((0.25 * SAMPLE_RATE) / BLOCK);

/**
 * Stereo look-ahead limiter. It looks one block ahead: each call takes the next block and returns the one before.
 *
 * For every sample the gain that would be needed is known one block in advance. The lowest gain within that window is
 * held, released slowly, and averaged over the same window, so the gain glides down and arrives exactly at the peak.
 */
export class Limiter {
  private lastL = new Float32Array(BLOCK);
  private lastR = new Float32Array(BLOCK);
  /** Needed gain per sample of the last block, then turned into "lowest from here to the end of the block". */
  private lastNeed = new Float64Array(BLOCK).fill(1);
  private need = new Float64Array(BLOCK);
  private envelope = new Float64Array(BLOCK).fill(1);
  private held = 1;
  private lastQuiet = true;
  private envelopeFlat = true;

  process(inL: Float32Array, inR: Float32Array, outL: Float32Array, outR: Float32Array): void {
    const need = this.need;
    let quiet = true;
    for (let i = 0; i < BLOCK; i++) {
      const peak = Math.max(Math.abs(inL[i]), Math.abs(inR[i]));
      if (peak > CEILING) { need[i] = CEILING / peak; quiet = false; } else need[i] = 1;
    }
    if (quiet && this.lastQuiet && this.envelopeFlat && this.held === 1) {
      outL.set(this.lastL); outR.set(this.lastR);
    } else {
      this.reduce(outL, outR);
    }
    this.lastL.set(inL); this.lastR.set(inR);
    for (let i = BLOCK - 2; i >= 0; i--) if (need[i + 1] < need[i]) need[i] = need[i + 1];
    this.need = this.lastNeed; this.lastNeed = need;
    this.lastQuiet = quiet;
  }

  private reduce(outL: Float32Array, outR: Float32Array): void {
    const { need, lastNeed, envelope, lastL, lastR } = this;
    let held = this.held, ahead = 1, sum = 0, flat = true;
    for (let i = 0; i < BLOCK; i++) sum += envelope[i];
    for (let i = 0; i < BLOCK; i++) {
      if (need[i] < ahead) ahead = need[i];
      const target = Math.min(lastNeed[i], ahead);
      held = 1 - (1 - held) * RELEASE;
      if (held > 0.9999) held = 1;
      if (target < held) held = target;
      if (held !== 1) flat = false;
      // Average over the last BLOCK + 1 values, the current one included.
      const gain = Math.min(1, (sum + held) / (BLOCK + 1));
      sum += held - envelope[i];
      envelope[i] = held;
      outL[i] = clip(lastL[i] * gain);
      outR[i] = clip(lastR[i] * gain);
    }
    this.held = held;
    this.envelopeFlat = flat;
  }
}

const clip = (x: number) => (x > 1 ? 1 : x < -1 ? -1 : x);
