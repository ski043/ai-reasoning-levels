import { fork } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MODELS, ROOT } from './config.ts';
import { ensurePcm, mediaDir, type MediaRecord } from './media.ts';
import { commit, Pool, track } from './util.ts';

export interface Transcript {
  status: 'none' | 'running' | 'done' | 'failed';
  language?: string;
  words?: { s: number; e: number; t: string }[];
  error?: string;
}

const jobs = new Map<string, Transcript>();
const pool = new Pool(1);

export const speechAvailable = () => existsSync(MODELS) && readdirSync(MODELS).length > 0;

export function getTranscript(m: MediaRecord): Transcript {
  const job = jobs.get(m.id);
  if (job) return job;
  const file = join(mediaDir(m.id), 'transcript.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  return { status: 'none' };
}

export function startTranscript(m: MediaRecord, language: string): Transcript {
  const current = getTranscript(m);
  if (current.status === 'running') return current;
  if (current.status === 'done' && current.language === language) return current;
  const state: Transcript = { status: 'running', language };
  jobs.set(m.id, state);
  pool.run(async () => {
    const pcm = await ensurePcm(m);
    const words = await new Promise<any[]>((resolve, reject) => {
      const child = track(fork(join(ROOT, 'server/transcribe-worker.ts'), [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }));
      child.on('message', (msg: any) => (msg.words ? resolve(msg.words) : reject(new Error(msg.error))));
      child.on('error', reject);
      child.on('close', () => reject(new Error('Speech recognition stopped')));
      child.send({ pcm, language });
    });
    const file = join(mediaDir(m.id), 'transcript.json');
    await writeFile(file + '.part', JSON.stringify({ status: 'done', language, words }));
    await commit(file + '.part', file);
    jobs.delete(m.id);
  }).catch((e) => {
    console.error('Transcription failed:', e.message);
    jobs.set(m.id, { status: 'failed', language, error: 'Speech could not be recognised' });
  });
  return state;
}
