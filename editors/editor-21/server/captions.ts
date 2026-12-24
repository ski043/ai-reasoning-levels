// Automatic captions: mix the spoken audio of a project and run it through Whisper.

import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { mixAudio, planAudio } from '../shared/audio.ts';
import { AUDIO_RATE } from '../shared/model.ts';
import { captionsAvailable } from './captions-model.ts';
import { ROOT, TMP_DIR } from './config.ts';
import { HttpError, notFound, readJson, sendJson } from './http.ts';
import { getMediaRow, toMediaInfo } from './media-db.ts';
import { pcmReader } from './pcm.ts';
import { track } from './proc.ts';
import { requireProject } from './projects.ts';
import { ensureVariant } from './variants.ts';

interface CaptionJob {
  id: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  progress: number;
  error: string | null;
  words: { text: string; start: number; end: number }[] | null;
}

const jobs = new Map<string, CaptionJob>();
let chain: Promise<unknown> = Promise.resolve();

export async function create(req: IncomingMessage, res: ServerResponse, projectId: string): Promise<void> {
  requireProject(projectId);
  if (!captionsAvailable()) {
    throw new HttpError(503, 'Automatic captions are not installed. Run ./setup.sh with an internet connection once.');
  }
  const body = ((await readJson(req, 10_000)) ?? {}) as { language?: unknown };
  const language = typeof body.language === 'string' && /^[a-z]{2}$/.test(body.language) ? body.language : 'en';
  const project = requireProject(projectId);
  const job: CaptionJob = { id: randomUUID(), status: 'queued', progress: 0, error: null, words: null };
  jobs.set(job.id, job);
  if (jobs.size > 50) jobs.delete(jobs.keys().next().value!);

  // One transcription at a time: the model uses every core.
  chain = chain.then(async () => {
    const file = path.join(TMP_DIR, `speech-${job.id}.f32`);
    try {
      job.status = 'running';
      const media = new Map<string, ReturnType<typeof toMediaInfo>>();
      for (const c of [...project.clips, ...(project.overlays ?? []), ...project.audio]) {
        const row = getMediaRow(c.mediaId);
        if (row) media.set(row.id, toMediaInfo(row));
      }
      const plan = planAudio(project, media);
      plan.segments = plan.segments.filter((s) => s.speech && s.duck === 0);
      plan.master = 1;
      if (!plan.segments.length) throw new Error('There is no speech on the timeline to caption.');
      const paths = new Map<string, string>();
      for (const s of plan.segments) paths.set(s.key, await ensureVariant(s.variant));
      const reader = pcmReader((s) => paths.get(s.key));
      const fd = fs.openSync(file, 'w');
      // Whisper wants 16 kHz mono; average each group of three samples.
      for (let at = 0; at < plan.length; at += AUDIO_RATE * 5) {
        const count = Math.min(AUDIO_RATE * 5, plan.length - at);
        const mixed = mixAudio(plan, at, count, reader.read, null);
        const mono = new Float32Array(Math.floor(count / 3));
        for (let i = 0; i < mono.length; i++) {
          let sum = 0;
          for (let k = 0; k < 6; k++) sum += mixed[i * 6 + k]!;
          mono[i] = sum / 6;
        }
        fs.writeSync(fd, new Uint8Array(mono.buffer));
        await new Promise((r) => setImmediate(r));
      }
      fs.closeSync(fd);
      reader.close();

      await new Promise<void>((resolve, reject) => {
        const child = track(fork(path.join(ROOT, 'server', 'captions-worker.ts'), [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] }));
        child.on('message', (m: { type: string; value?: number; words?: CaptionJob['words']; message?: string }) => {
          if (m.type === 'progress') job.progress = m.value!;
          else if (m.type === 'done') {
            job.words = m.words!;
            resolve();
          } else if (m.type === 'error') reject(new Error(m.message));
        });
        child.once('exit', () => (job.words ? resolve() : reject(new Error('Speech recognition stopped unexpectedly.'))));
        child.send({ file, language });
      });
      job.status = 'done';
      job.progress = 1;
    } catch (e) {
      job.status = 'failed';
      job.error = (e as Error).message;
    } finally {
      fs.rmSync(file, { force: true });
    }
  });
  sendJson(res, 202, job);
}

export function get(res: ServerResponse, id: string): void {
  const job = jobs.get(id);
  if (!job) throw notFound('The caption job');
  sendJson(res, 200, job);
}
