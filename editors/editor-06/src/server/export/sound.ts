// The sound of an export, mixed by its own process.
import { Mixer } from '@shared/audio/index';
import { compileProject } from '@shared/timing';
import type { MediaStore } from '../context';
import { isDiskFull, logError } from '../errors';
import { Pool } from '../pool';
import { killHelper, startHelper } from './helpers';
import type { FromSoundWorker, SoundJob } from './protocol';
import { sampleRange, type Snapshot } from './snapshot';
import { cancelled, WorkerFailure } from './worker';

const TRIES = 2;
const mixing = new Pool(2);

export interface SoundOptions extends Pick<SoundJob, 'out' | 'format' | 'quality' | 'loudness' | 'info'> { signal: AbortSignal; onPart: (part: number) => void }

/** Writes the sound of the exported part to `out`: exactly as long as the picture, silent where nothing plays. */
export async function makeSound(media: MediaStore, { scenario, range }: Snapshot, opts: SoundOptions): Promise<void> {
  const { from, count } = sampleRange(range, scenario.project.fps), pcm: Record<string, string> = {};
  const needs = new Mixer(compileProject(scenario.project), (id) => scenario.media[id]?.item).needs(from, count);
  for (const id of new Set(needs.map((n) => n.mediaId))) {
    try { pcm[id] = await media.ensurePcm(id); } catch (e) {
      const code = isDiskFull(e) ? 'ENOSPC' : undefined;
      throw new WorkerFailure({ detail: `sound of ${id}: ${e}`, code, message: `The sound of ${scenario.media[id].item.name} cannot be read. Mute or replace it, then export again.` });
    }
    if (opts.signal.aborted) throw cancelled();
  }
  const { out, format, quality, loudness, info } = opts, job: SoundJob = { scenario, pcm, from, count, out, format, quality, loudness, info };
  await mixing.run(async () => {
    for (let tries = 1; ; tries++) {
      try { return await mix(job, opts); } catch (e) {
        if (opts.signal.aborted || tries >= TRIES || (e instanceof WorkerFailure && isDiskFull(e.error))) throw e;
        logError('mixing the sound of an export', e);
      }
    }
  }, { signal: opts.signal });
}

function mix(job: SoundJob, { signal, onPart }: SoundOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = startHelper('audio-worker');
    const stop = () => killHelper(child);
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
    let failure = new WorkerFailure({ detail: 'The sound process ended unexpectedly' }), done = false;
    child.on('message', (m: FromSoundWorker) => {
      if (m.type === 'progress') onPart(m.part);
      else if (m.type === 'done') done = true;
      else failure = new WorkerFailure(m.error);
    });
    child.once('error', (e) => { failure = new WorkerFailure({ detail: String(e) }); });
    child.once('close', () => {
      signal.removeEventListener('abort', stop);
      // Its encoder, in case it crashed.
      if (!done) killHelper(child);
      if (signal.aborted) reject(cancelled()); else if (done) resolve(); else reject(failure);
    });
    child.send(job, () => {});
  });
}
