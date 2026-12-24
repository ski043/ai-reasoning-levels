/** Reads prepared sound files and runs the shared mixer over a whole project. */
import fs from 'node:fs';
import { mediaFile } from '../config.ts';
import { audioSegments, duckCurve, mixBlock, PEAKS_PER_SECOND, SAMPLE_RATE, variantKey, type AudioSegment } from '../../shared/audiomix.ts';
import type { MediaLookup } from '../../shared/scene.ts';
import type { Project } from '../../shared/types.ts';

export const pcmName = (seg: AudioSegment) => (variantKey(seg.variant) === 'base' ? 'audio.pcm' : `var-${variantKey(seg.variant)}.pcm`);

export function mixToFile(project: Project, lookup: MediaLookup, out: string, totalSamples: number, onProgress: (p: number) => void): void {
  const segments = audioSegments(project, lookup);
  const files = new Map<string, { fd: number; frames: number }>();
  const open = (file: string) => {
    let f = files.get(file);
    if (!f) {
      const fd = fs.openSync(file, 'r');
      f = { fd, frames: Math.floor(fs.fstatSync(fd).size / 4) };
      files.set(file, f);
    }
    return f;
  };
  const peaks = new Map<string, Buffer>();
  const duck = duckCurve(project, segments, (mediaId, t) => {
    let p = peaks.get(mediaId);
    if (!p) { p = fs.readFileSync(mediaFile(mediaId, 'peaks.bin')); peaks.set(mediaId, p); }
    return (p[Math.floor(t * PEAKS_PER_SECOND)] ?? 0) / 255;
  });
  const read = (seg: AudioSegment, first: number, count: number) => {
    const f = open(mediaFile(seg.mediaId, pcmName(seg)));
    const out = new Int16Array(count * 2);
    const from = Math.max(0, first);
    const to = Math.min(f.frames, first + count);
    if (to > from) fs.readSync(f.fd, new Uint8Array(out.buffer, (from - first) * 4, (to - from) * 4), 0, (to - from) * 4, from * 4);
    return out;
  };
  const fd = fs.openSync(out, 'w');
  try {
    for (let at = 0; at < totalSamples; at += SAMPLE_RATE) {
      const n = Math.min(SAMPLE_RATE, totalSamples - at);
      const block = mixBlock(segments, at, n, read, duck);
      const pcm = new Int16Array(n * 2);
      for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(block[i]! * 32767)));
      fs.writeSync(fd, new Uint8Array(pcm.buffer));
      onProgress((at + n) / totalSamples);
    }
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
    for (const f of files.values()) fs.closeSync(f.fd);
  }
}
