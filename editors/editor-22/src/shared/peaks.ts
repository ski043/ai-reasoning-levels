// Waveform data: for every 10 ms of sound the highest and lowest sample and the
// RMS level, square-root companded into bytes.

export const PEAKS_RATE = 100;
export const PEAKS_HEADER = 8;

export function compand(v: number): number {
  return Math.min(255, Math.round(Math.sqrt(Math.min(1, Math.abs(v))) * 255));
}

export function expand(b: number): number {
  const x = b / 255;
  return x * x;
}

export interface Peaks {
  rate: number;
  count: number;
  data: Uint8Array;
}

export function parsePeaks(buf: ArrayBuffer | Uint8Array): Peaks {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const rate = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
  const data = bytes.subarray(PEAKS_HEADER);
  return { rate, count: Math.floor(data.length / 3), data };
}

/**
 * The quietest moment of a file that is not digital silence: where only the
 * background noise is. `level` is its RMS level in dBFS.
 */
export function quietestStretch(peaks: Peaks, seconds = 0.4): { start: number; seconds: number; level: number } | null {
  const size = Math.round(seconds * peaks.rate);
  const power = (i: number) => expand(peaks.data[i * 3 + 2]) ** 2;
  const empty = 3e-4 ** 2; // about -70 dBFS: nothing was recorded there
  let sum = 0;
  let gaps = 0;
  let best = Infinity;
  let at = -1;
  for (let i = 0; i < peaks.count; i++) {
    sum += power(i);
    if (power(i) < empty) gaps++;
    if (i >= size) {
      sum -= power(i - size);
      if (power(i - size) < empty) gaps--;
    }
    if (i >= size - 1 && !gaps && sum < best) {
      best = sum;
      at = i - size + 1;
    }
  }
  return at < 0 ? null : { start: at / peaks.rate, seconds, level: 10 * Math.log10(best / size) };
}

/**
 * Stretches of a file that are loud enough to count as speech or other
 * foreground sound. Used for auto-ducking and silence removal.
 */
export function activeRanges(peaks: Peaks, thresholdDb = -38, minSound = 0.12, minGap = 0.35): [number, number][] {
  const threshold = Math.pow(10, thresholdDb / 20);
  const out: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= peaks.count; i++) {
    const loud = i < peaks.count && expand(peaks.data[i * 3 + 2]) > threshold;
    if (loud && start < 0) start = i;
    else if (!loud && start >= 0) {
      const a = start / peaks.rate;
      const b = i / peaks.rate;
      const prev = out[out.length - 1];
      if (prev && a - prev[1] < minGap) prev[1] = b;
      else out.push([a, b]);
      start = -1;
    }
  }
  return out.filter(([a, b]) => b - a >= minSound);
}
