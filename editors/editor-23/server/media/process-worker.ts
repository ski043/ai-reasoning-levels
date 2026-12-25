// Worker thread: waveform peaks and loudness analysis of audio.pcm, off the event loop.
import { closeSync, fstatSync, openSync, readSync, writeFileSync } from 'node:fs';
import { workerData } from 'node:worker_threads';
import { analyzeAudio } from '../../shared/audio/analysis.ts';
import type { PcmSource } from '../../shared/audio/types.ts';
import { PEAKS_PER_SECOND, SAMPLE_RATE } from '../../shared/types.ts';

export interface AnalyseJob {
  pcm: string;
  peaks: string;
  analysis: string;
}

const job = workerData as AnalyseJob;
const fd = openSync(job.pcm, 'r');
const samples = Math.floor(fstatSync(fd).size / 4);

function readRaw(from: number, count: number, into: Buffer): number {
  let got = 0;
  while (got < count * 4) {
    const n = readSync(fd, into, got, count * 4 - got, from * 4 + got);
    if (!n) break;
    got += n;
  }
  return got >> 2;
}

const source: PcmSource = {
  length: samples,
  read(start, count, l, r) {
    l.fill(0, 0, count);
    r.fill(0, 0, count);
    const from = Math.max(0, start), to = Math.min(samples, start + count);
    if (to <= from) return;
    const raw = Buffer.allocUnsafeSlow((to - from) * 4);
    const n = readRaw(from, to - from, raw);
    const s = new Int16Array(raw.buffer, raw.byteOffset, n * 2);
    for (let i = 0, o = from - start; i < n; i++, o++) {
      l[o] = s[i * 2] / 32768;
      r[o] = s[i * 2 + 1] / 32768;
    }
  },
};

function peaks(): Uint8Array {
  const step = SAMPLE_RATE / PEAKS_PER_SECOND;
  const out = new Uint8Array(Math.ceil(samples / step));
  const perRead = step * 500;
  const raw = Buffer.allocUnsafeSlow(perRead * 4);
  for (let start = 0; start < samples; start += perRead) {
    const n = readRaw(start, Math.min(perRead, samples - start), raw);
    const s = new Int16Array(raw.buffer, raw.byteOffset, n * 2);
    for (let i = 0; i < n * 2; i++) {
      const at = Math.floor((start + (i >> 1)) / step);
      const v = Math.min(255, Math.round((Math.abs(s[i]) * 255) / 32768));
      if (v > out[at]) out[at] = v;
    }
  }
  return out;
}

writeFileSync(job.peaks, peaks());
writeFileSync(job.analysis, JSON.stringify(analyzeAudio(source)));
closeSync(fd);
