// Loudness and noise profile of a whole sound file. The server runs it once per upload;
// the mixer uses it for noise reduction and to know when somebody is speaking.
import type { AudioAnalysis } from '../types.ts';
import { RMS_WINDOW, SAMPLE_RATE } from '../types.ts';
import { FFT, hann } from './fft.ts';
import { NOISE_FRAME } from './fx.ts';
import type { PcmSource } from './types.ts';

const WINDOW = Math.round(RMS_WINDOW * SAMPLE_RATE);
const READ = WINDOW * 100;
/** how many quiet windows the noise profile is measured on, at most */
const NOISE_WINDOWS = 240;

export function analyzeAudio(source: PcmSource): AudioAnalysis {
  const length = source.length;
  const count = Math.ceil(length / WINDOW);
  const rms: number[] = new Array(count);
  const l = new Float32Array(READ);
  const r = new Float32Array(READ);
  let peak = 0;
  for (let start = 0, w = 0; start < length; start += READ) {
    const n = Math.min(READ, length - start);
    source.read(start, n, l, r);
    for (let at = 0; at < n; at += WINDOW, w++) {
      const end = Math.min(n, at + WINDOW);
      let sum = 0;
      for (let i = at; i < end; i++) {
        const a = l[i], b = r[i];
        sum += a * a + b * b;
        const m = Math.max(a < 0 ? -a : a, b < 0 ? -b : b);
        if (m > peak) peak = m;
      }
      rms[w] = Math.round(Math.min(1, Math.sqrt(sum / (2 * (end - at)))) * 1e5) / 1e5;
    }
  }
  return { rms, noise: noiseProfile(source, rms), peak: Math.min(1, Math.round(peak * 1e5) / 1e5) };
}

/**
 * Somebody who speaks only now and then, as on a second microphone: the file is silent for
 * much of the time, and what is heard rises and falls with every syllable.
 */
function talksNowAndThen(rms: number[]): boolean {
  const loud = [...rms].sort((a, b) => a - b)[Math.floor((rms.length - 1) * 0.99)];
  if (loud < 1e-3) return false;
  let silent = 0, sounding = 0, syllables = 0, gap = Infinity, between = true;
  for (const level of rms) {
    if (level < loud * 0.1) {
      silent++;
      gap++;
    } else {
      // a gap of up to half a second belongs to what is being said
      sounding += gap * RMS_WINDOW < 0.5 ? gap + 1 : 1;
      gap = 0;
    }
    if (level < loud * 0.2) between = true;
    else if (between && level > loud * 0.35) {
      syllables++;
      between = false;
    }
  }
  const heard = sounding * RMS_WINDOW;
  return silent >= rms.length * 0.4 && heard >= 1.5 && syllables >= heard * 2.3 && comesInPhrases(rms, loud * 0.1);
}

/**
 * Words and phrases last a while. Sound that comes in short blips only, as from claps, a
 * metronome, drums on their own or typing, is not somebody talking however often it stops.
 */
function comesInPhrases(rms: number[], floor: number): boolean {
  let sounding = 0, lasting = 0, from = -1, to = -1;
  for (let i = 0; i <= rms.length; i++) {
    if (i < rms.length && rms[i] >= floor) {
      if (from < 0) from = i;
      to = i;
    } else if (from >= 0 && (i === rms.length || (i - to) * RMS_WINDOW >= 0.1)) {
      const length = (to - from + 1) * RMS_WINDOW;
      sounding += length;
      if (length >= 0.3) lasting += length;
      from = -1;
    }
  }
  return lasting >= sounding * 0.75;
}

/** Whether a sound is mostly somebody talking: speech stops for breath many times a minute, music does not. */
export function soundsLikeSpeech(rms: number[]): boolean {
  const seconds = rms.length * RMS_WINDOW;
  if (seconds < 5) return false;
  if (talksNowAndThen(rms)) return true;
  const loud = [...rms].sort((a, b) => a - b)[Math.floor((rms.length - 1) * 0.95)];
  if (loud < 1e-3) return false;
  let pauses = 0, quiet = 0, run = 0;
  for (let i = 0; i < rms.length; i++) {
    if (rms[i] < loud * 0.1) run++;
    else {
      // a pause lasts 160 ms or more; the silence a file starts or ends with is not one
      if (run * RMS_WINDOW >= 0.16 && run < i) {
        pauses++;
        quiet += run;
      }
      run = 0;
    }
  }
  return quiet >= rms.length * 0.1 && pauses >= (seconds / 60) * 8 && comesInPhrases(rms, loud * 0.1);
}

/** median spectrum of the quietest parts that are not digital silence */
function noiseProfile(source: PcmSource, rms: number[]): number[] {
  const bins = NOISE_FRAME / 2 + 1;
  const audible: number[] = [];
  const whole = Math.floor(source.length / WINDOW);
  for (let w = 0; w < whole; w++) if (rms[w] > 1e-4) audible.push(w);
  if (!audible.length) return new Array(bins).fill(0);
  audible.sort((a, b) => rms[a] - rms[b] || a - b);
  const quiet = audible.slice(0, Math.max(Math.min(8, audible.length), Math.ceil(audible.length * 0.1)));
  quiet.sort((a, b) => a - b);
  const step = Math.max(1, quiet.length / NOISE_WINDOWS);
  const chosen: number[] = [];
  for (let i = 0; i < quiet.length && chosen.length < NOISE_WINDOWS; i += step) chosen.push(quiet[Math.floor(i)]);

  const fft = new FFT(NOISE_FRAME);
  const window = hann(NOISE_FRAME);
  const l = new Float32Array(NOISE_FRAME);
  const r = new Float32Array(NOISE_FRAME);
  const re = new Float64Array(NOISE_FRAME);
  const im = new Float64Array(NOISE_FRAME);
  const power = Array.from({ length: bins }, () => new Float64Array(chosen.length));
  chosen.forEach((w, c) => {
    const start = Math.max(0, Math.min(source.length - NOISE_FRAME, w * WINDOW - (NOISE_FRAME - WINDOW) / 2));
    source.read(start, NOISE_FRAME, l, r);
    for (let i = 0; i < NOISE_FRAME; i++) {
      re[i] = l[i] * window[i];
      im[i] = r[i] * window[i];
    }
    fft.transform(re, im);
    // mean power of the two channels, as the noise reduction measures it
    for (let k = 0; k < bins; k++) {
      const m = (NOISE_FRAME - k) % NOISE_FRAME;
      power[k][c] = (re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m]) * 0.25;
    }
  });
  // for noise, a bin's power is exponentially distributed: mean = median / ln 2
  let spectrum = power.map((p) => {
    p.sort();
    return Math.sqrt(p[p.length >> 1] / Math.LN2) * 1.1;
  });
  // Without real pauses the quiet windows still hold voice or music. Then only the smooth
  // floor under them counts, so that noise reduction cannot remove the content itself.
  // (`audible` is still sorted by level, quietest first)
  const loud = rms[audible[Math.floor((audible.length - 1) * 0.9)]];
  const typical = rms[audible[quiet.length >> 1]];
  if (typical > loud * 0.3) spectrum = medianFilter(spectrum, 8);
  return spectrum.map((v) => Math.round(v * 1e6) / 1e6);
}

function medianFilter(x: number[], radius: number): number[] {
  return x.map((_, i) => {
    const near = x.slice(Math.max(0, i - radius), i + radius + 1).sort((a, b) => a - b);
    return near[near.length >> 1];
  });
}
