// Shared constants and small helpers of the audio engine.

/** Everything in the engine runs at this rate. */
export const SAMPLE_RATE = 48000;

/**
 * The mixer works in blocks of this many samples on a fixed grid of the timeline (block k = samples k*BLOCK ..).
 * That makes the result independent of how a caller slices its render() calls.
 */
export const BLOCK = 256;

export interface PcmReader {
  /** Interleaved s16 stereo. Samples outside the file are silence. null = not loaded. */
  get(mediaId: string, start: number, count: number): Int16Array | null;
}

export interface Range { start: number; end: number }

export const dbToGain = (db: number) => 10 ** (db / 20);
export const gainToDb = (gain: number) => (gain > 1e-9 ? 20 * Math.log10(gain) : -180);
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** How much of the remaining way a smoothed value goes per step, so that its time constant is `seconds`. */
export const smoothing = (seconds: number, samplesPerStep = 1) => 1 - Math.exp(-samplesPerStep / (Math.max(1e-5, seconds) * SAMPLE_RATE));
