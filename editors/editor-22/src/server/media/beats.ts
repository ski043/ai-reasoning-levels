// Finds the beat of a piece of music: onset strength from the energy of the low
// and full band, the tempo from its autocorrelation, then a phase-aligned grid.
import fs from 'node:fs';
import { clamp } from '../../shared/time.ts';

const HOP = 512;
const RATE = 48000 / HOP;

async function onsetStrength(pcmFile: string): Promise<Float32Array> {
  const energies: number[] = [];
  const low: number[] = [];
  let lp = 0;
  const k = 1 - Math.exp((-2 * Math.PI * 160) / 48000);
  let n = 0;
  let sum = 0;
  let sumLow = 0;
  let rest = Buffer.alloc(0);
  for await (const chunk of fs.createReadStream(pcmFile, { highWaterMark: 1 << 20 })) {
    const data = rest.length ? Buffer.concat([rest, chunk as Buffer]) : (chunk as Buffer);
    const whole = data.length - (data.length % 4);
    for (let i = 0; i < whole; i += 4) {
      const x = (data.readInt16LE(i) + data.readInt16LE(i + 2)) / 65536;
      lp += (x - lp) * k;
      sum += x * x;
      sumLow += lp * lp;
      if (++n === HOP) {
        energies.push(Math.log(1e-6 + sum / HOP));
        low.push(Math.log(1e-6 + sumLow / HOP));
        n = 0;
        sum = sumLow = 0;
      }
    }
    rest = Buffer.from(data.subarray(whole));
  }
  const out = new Float32Array(energies.length);
  for (let i = 1; i < energies.length; i++) {
    out[i] = Math.max(0, low[i] - low[i - 1]) + 0.5 * Math.max(0, energies[i] - energies[i - 1]);
  }
  return out;
}

export async function findBeats(pcmFile: string): Promise<number[]> {
  const onset = await onsetStrength(pcmFile);
  if (onset.length < RATE * 2) return [];
  let mean = 0;
  for (const v of onset) mean += v;
  mean /= onset.length;
  const minLag = Math.round((60 / 185) * RATE);
  const maxLag = Math.round((60 / 70) * RATE);
  const window = Math.min(onset.length, Math.round(RATE * 120));
  const score = (lag: number) => {
    let s = 0;
    for (let i = lag; i < window; i++) s += (onset[i] - mean) * (onset[i - lag] - mean);
    // Gentle preference for tempos near 120 BPM.
    return s * Math.exp(-0.5 * (Math.log2((60 * RATE) / lag / 120) / 0.9) ** 2);
  };
  let bestLag = 0;
  let bestScore = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const s = score(lag);
    if (s > bestScore) {
      bestScore = s;
      bestLag = lag;
    }
  }
  if (!bestLag) return [];
  // The true period lies between two whole steps: fit a curve through the peak.
  const [left, right] = [score(bestLag - 1), score(bestLag + 1)];
  const bend = left - 2 * bestScore + right;
  const period = bestLag + (bend < 0 ? clamp((0.5 * (left - right)) / bend, -0.5, 0.5) : 0);
  let bestPhase = 0;
  let phaseScore = -1;
  for (let p = 0; p < bestLag; p++) {
    let s = 0;
    for (let i = 0; ; i++) {
      const at = Math.round(p + i * period);
      if (at >= onset.length) break;
      s += onset[at];
    }
    if (s > phaseScore) {
      phaseScore = s;
      bestPhase = p;
    }
  }
  const beats: number[] = [];
  const reach = Math.round(RATE * 0.05);
  // A phase just short of a whole period means there is a beat right at the start.
  let at = bestPhase > period - reach ? bestPhase - period : bestPhase;
  while (at < onset.length) {
    let peak = Math.max(0, Math.round(at));
    for (let i = Math.max(0, Math.round(at) - reach); i <= Math.min(onset.length - 1, Math.round(at) + reach); i++) {
      if (onset[i] > onset[peak]) peak = i;
    }
    // Follow small tempo drift, but only when there is a clear onset.
    if (onset[peak] > mean * 2) at = peak;
    beats.push(Math.round((Math.max(0, at) / RATE) * 1000) / 1000);
    at += period;
  }
  return beats;
}
