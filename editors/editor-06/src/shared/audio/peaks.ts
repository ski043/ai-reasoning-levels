// Waveform data: 100 buckets per second, two bytes each: peak and rms of the mono mix, 0..255, linear.
import { PEAKS_PER_SECOND } from '../segments';
import { SAMPLE_RATE } from './base';

const BUCKET = SAMPLE_RATE / PEAKS_PER_SECOND;
const toByte = (x: number) => Math.min(255, Math.round(x * 255));

/** Takes interleaved s16 stereo in chunks of any size and returns the finished buckets of each. */
export class PeakBuilder {
  private filled = 0;
  private peak = 0;
  private power = 0;

  push(pcm: Int16Array): Uint8Array {
    const frames = pcm.length >> 1;
    const out = new Uint8Array(2 * Math.floor((this.filled + frames) / BUCKET));
    let { filled, peak, power } = this;
    for (let i = 0, at = 0; i < frames; i++) {
      const x = (pcm[2 * i] + pcm[2 * i + 1]) / 65536, a = x < 0 ? -x : x;
      if (a > peak) peak = a;
      power += x * x;
      if (++filled === BUCKET) {
        out[at++] = toByte(peak); out[at++] = toByte(Math.sqrt(power / BUCKET));
        filled = 0; peak = 0; power = 0;
      }
    }
    this.filled = filled; this.peak = peak; this.power = power;
    return out;
  }

  /** The last, partly filled bucket (empty if there is none). */
  finish(): Uint8Array {
    if (this.filled === 0) return new Uint8Array(0);
    const out = Uint8Array.of(toByte(this.peak), toByte(Math.sqrt(this.power / this.filled)));
    this.filled = 0; this.peak = 0; this.power = 0;
    return out;
  }
}

/** Waveform data of a whole piece of interleaved s16 stereo. */
export function buildPeaks(pcm: Int16Array): Uint8Array {
  const b = new PeakBuilder(), body = b.push(pcm), rest = b.finish();
  const out = new Uint8Array(body.length + rest.length);
  out.set(body); out.set(rest, body.length);
  return out;
}
