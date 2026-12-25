// The sound of the export: the shared mixer over file backed PCM (inside a worker thread).
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, writeSync } from 'node:fs';
import path from 'node:path';
import { filesOf } from '../../shared/audio/items.ts';
import type { AudioProvider, PcmSource } from '../../shared/audio/types.ts';
import { SAMPLE_RATE } from '../../shared/types.ts';
import type { AudioAnalysis } from '../../shared/types.ts';
import { pcmArgs } from '../media/conform.ts';
import { ffmpeg } from '../ffmpeg.ts';
import { mediaMap, paths } from './job.ts';
import type { Job } from './job.ts';
import type { SpawnHooks } from './pipes.ts';

/** s16le stereo 48 kHz file read on demand */
class FilePcm implements PcmSource {
  readonly length: number;
  private fd: number;
  private buffer = new Int16Array(SAMPLE_RATE * 2);

  constructor(file: string) {
    this.fd = openSync(file, 'r');
    this.length = Math.floor(fstatSync(this.fd).size / 4);
  }

  read(start: number, count: number, l: Float32Array, r: Float32Array): void {
    l.fill(0, 0, count);
    r.fill(0, 0, count);
    start = Math.round(start);
    let at = Math.max(0, start);
    const end = Math.min(this.length, start + count);
    while (at < end) {
      const n = Math.min(end - at, this.buffer.length / 2);
      const bytes = new Uint8Array(this.buffer.buffer, 0, n * 4);
      let got = 0;
      while (got < bytes.length) {
        const read = readSync(this.fd, bytes, got, bytes.length - got, at * 4 + got);
        if (read <= 0) break;
        got += read;
      }
      for (let i = 0, k = at - start; i < got >> 2; i++, k++) {
        l[k] = this.buffer[i * 2] / 32768;
        r[k] = this.buffer[i * 2 + 1] / 32768;
      }
      at += n;
    }
  }

  close(): void {
    closeSync(this.fd);
  }
}

export interface AudioTask {
  dir: string;
  job: Job;
}

/** total samples of the soundtrack: exactly as long as the picture */
export function soundLength(job: Job): number {
  return Math.round((job.frames / job.project.fps) * SAMPLE_RATE);
}

/** writes the finished mix as raw stereo float32 */
export async function mixAudio(task: AudioTask, hooks: SpawnHooks, onProgress: (p: number) => void): Promise<void> {
  const { job, dir } = task;
  const project = job.project;
  const used = new Set([...project.clips, ...(project.overlays ?? []), ...project.audio].flatMap(filesOf));
  const sources = new Map<string, FilePcm>();
  const work = paths.work(dir);
  mkdirSync(work, { recursive: true });
  let index = 0;
  try {
    for (const id of used) {
      const m = job.media[id];
      index++;
      if (!m || !m.meta.audio) continue;
      let file = m.pcm ? path.join(dir, m.pcm) : path.join(work, `sound-${index}.pcm`);
      if (!existsSync(file)) {
        file = path.join(work, `sound-${index}.pcm`);
        const tmp = `${file}.${Math.random().toString(36).slice(2, 8)}.tmp`;
        try {
          await ffmpeg(pcmArgs(path.join(dir, m.file), m.meta, tmp), { signal: hooks.signal });
        } catch (e) {
          throw new Error(`Could not read the sound of "${m.item.name}": ${(e as Error).message}`);
        }
        renameSync(tmp, file);
      }
      sources.set(id, new FilePcm(file));
    }

    const { createMixer } = await import('../../shared/audio/mixer.ts');
    const { analyzeAudio } = await import('../../shared/audio/analysis.ts');
    const analyses = new Map<string, AudioAnalysis | null>();
    const provider: AudioProvider = {
      pcm: (id) => sources.get(id) ?? null,
      analysis: (id) => {
        let a = analyses.get(id);
        if (a === undefined) {
          const m = job.media[id];
          const source = sources.get(id);
          const stored = m?.analysis ? path.join(dir, m.analysis) : null;
          if (stored && existsSync(stored)) a = JSON.parse(readFileSync(stored, 'utf8')) as AudioAnalysis;
          else a = source ? analyzeAudio(source) : null;
          analyses.set(id, a);
        }
        return a;
      },
    };
    const mixer = createMixer(project, mediaMap(job), provider);

    const total = soundLength(job);
    // an export of a range hears the same span of the timeline as it sees
    const offset = Math.round(((job.first ?? 0) / project.fps) * SAMPLE_RATE);
    const out = paths.audio(dir);
    const tmp = `${out}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    const fd = openSync(tmp, 'w');
    try {
      const block = SAMPLE_RATE;
      const l = new Float32Array(block);
      const r = new Float32Array(block);
      const mixed = new Float32Array(block * 2);
      const bytes = new Uint8Array(mixed.buffer);
      for (let at = 0; at < total; at += block) {
        if (hooks.signal.aborted) throw new Error('aborted');
        const n = Math.min(block, total - at);
        const audible = Math.max(0, Math.min(n, mixer.length - offset - at));
        mixed.fill(0);
        if (audible > 0) {
          mixer.render(offset + at, audible, l, r);
          for (let i = 0; i < audible; i++) {
            const a = l[i];
            const b = r[i];
            mixed[i * 2] = a > 1 ? 1 : a >= -1 ? a : a < -1 ? -1 : 0;
            mixed[i * 2 + 1] = b > 1 ? 1 : b >= -1 ? b : b < -1 ? -1 : 0;
          }
        }
        let written = 0;
        while (written < n * 8) written += writeSync(fd, bytes, written, n * 8 - written);
        onProgress((at + n) / total);
        await new Promise((resolve) => setImmediate(resolve));
      }
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, out);
  } finally {
    for (const s of sources.values()) s.close();
  }
}
