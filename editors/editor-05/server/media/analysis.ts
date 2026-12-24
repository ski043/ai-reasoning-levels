import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setImmediate as pause } from 'node:timers/promises';
import { SoundAnalyser, type SoundAnalysis } from '../../shared/audio/analysis.ts';
import { soundOf } from './derive.ts';
import { cacheDir, type StoredMedia } from './library.ts';

/** What the editor gets to see, and the tone of every moment for finding places that sound alike. */
export interface Analysis extends SoundAnalysis { tone: Uint8Array }

const running = new Map<string, Promise<Analysis>>();
const BLOCK = 24000;

export function analyse(media: StoredMedia): Promise<Analysis> {
  let job = running.get(media.id);
  if (!job) {
    job = work(media).finally(() => running.delete(media.id));
    running.set(media.id, job);
  }
  return job;
}

async function work(media: StoredMedia): Promise<Analysis> {
  const target = path.join(cacheDir(media.id), 'analysis.json');
  const tones = path.join(cacheDir(media.id), 'tone.bin');
  if (existsSync(target) && existsSync(tones)) return { ...JSON.parse(await readFile(target, 'utf8')) as SoundAnalysis, tone: new Uint8Array(await readFile(tones)) };
  const sound = soundOf(media, 'plain');
  await sound.finished;
  if (sound.error) throw sound.error;
  const analyser = new SoundAnalyser();
  const l = new Float32Array(BLOCK);
  const r = new Float32Array(BLOCK);
  const LOAD = BLOCK * 20;
  for (let from = 0; from < sound.samples; from += LOAD) {
    const bytes = await sound.read(from, Math.min(LOAD, sound.samples - from));
    const samples = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1);
    for (let at = 0; at < samples.length; at += BLOCK * 2) {
      const n = Math.min(BLOCK, (samples.length - at) >> 1);
      for (let i = 0; i < n; i++) {
        l[i] = samples[at + i * 2] / 32768;
        r[i] = samples[at + i * 2 + 1] / 32768;
      }
      analyser.add(l, r, n);
      // Other people are waiting for answers too.
      await pause();
    }
  }
  const result = analyser.result();
  await mkdir(path.dirname(target), { recursive: true });
  const { tone } = analyser;
  await writeFile(`${tones}.tmp`, tone);
  await rename(`${tones}.tmp`, tones);
  await writeFile(`${target}.tmp`, JSON.stringify(result));
  await rename(`${target}.tmp`, target);
  return { ...result, tone };
}
