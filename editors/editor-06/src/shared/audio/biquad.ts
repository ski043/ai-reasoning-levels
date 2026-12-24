import { SAMPLE_RATE } from './base';

export type FilterKind = 'lowpass' | 'highpass' | 'bandpass' | 'bell' | 'lowShelf' | 'highShelf';

/** Stereo second-order filter (Audio EQ Cookbook designs, transposed direct form II). */
export class Biquad {
  private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  private l1 = 0; private l2 = 0; private r1 = 0; private r2 = 0;

  constructor(kind?: FilterKind, freq = 1000, q = Math.SQRT1_2, db = 0) {
    if (kind) this.set(kind, freq, q, db);
  }

  /** Changes the filter but keeps what it has heard so far. */
  set(kind: FilterKind, freq: number, q = Math.SQRT1_2, db = 0): this {
    const w = (2 * Math.PI * Math.min(freq, SAMPLE_RATE * 0.49)) / SAMPLE_RATE;
    const cos = Math.cos(w), alpha = Math.sin(w) / (2 * q);
    const A = 10 ** (db / 40);
    let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
    switch (kind) {
      case 'lowpass':
        b1 = 1 - cos; b0 = b2 = b1 / 2; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha; break;
      case 'highpass':
        b1 = -(1 + cos); b0 = b2 = -b1 / 2; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha; break;
      case 'bandpass':
        b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha; break;
      case 'bell':
        b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A; break;
      case 'lowShelf': {
        const k = 2 * Math.sqrt(A) * alpha;
        b0 = A * (A + 1 - (A - 1) * cos + k); b1 = 2 * A * (A - 1 - (A + 1) * cos); b2 = A * (A + 1 - (A - 1) * cos - k);
        a0 = A + 1 + (A - 1) * cos + k; a1 = -2 * (A - 1 + (A + 1) * cos); a2 = A + 1 + (A - 1) * cos - k; break;
      }
      case 'highShelf': {
        const k = 2 * Math.sqrt(A) * alpha;
        b0 = A * (A + 1 + (A - 1) * cos + k); b1 = -2 * A * (A - 1 + (A + 1) * cos); b2 = A * (A + 1 + (A - 1) * cos - k);
        a0 = A + 1 - (A - 1) * cos + k; a1 = 2 * (A - 1 - (A + 1) * cos); a2 = A + 1 - (A - 1) * cos - k; break;
      }
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }

  /** Filters both channels from `srcL/R` into `outL/R` (may be the same arrays). */
  run(srcL: Float32Array, srcR: Float32Array, outL = srcL, outR = srcR): void {
    const { b0, b1, b2, a1, a2 } = this;
    let z1 = this.l1, z2 = this.l2;
    for (let i = 0; i < srcL.length; i++) {
      const x = srcL[i], y = b0 * x + z1;
      z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y;
      outL[i] = y;
    }
    this.l1 = flush(z1); this.l2 = flush(z2);
    z1 = this.r1; z2 = this.r2;
    for (let i = 0; i < srcR.length; i++) {
      const x = srcR[i], y = b0 * x + z1;
      z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y;
      outR[i] = y;
    }
    this.r1 = flush(z1); this.r2 = flush(z2);
  }
}

/** Denormal numbers make filters very slow once their input goes silent. */
export const flush = (z: number) => (z < 1e-18 && z > -1e-18 ? 0 : z);
