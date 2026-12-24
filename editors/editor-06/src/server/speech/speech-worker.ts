// Child process that recognises speech. It keeps its models in memory and hears one file after the other.
import { availableParallelism } from 'node:os';
import { listen } from './listen';
import type { Model } from './model';
import type { FromSpeechWorker, SpeechJob } from './protocol';
import { Sound } from './sound';
import { VoiceFinder } from './voice';
import { Whisper } from './whisper';

process.once('disconnect', () => process.exit(0));

const THREADS = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 3)));
const tell = (m: FromSpeechWorker) => { if (process.connected) process.send!(m); };
const round = (seconds: number) => Math.round(seconds * 1000) / 1000;

let models: Promise<{ voice: VoiceFinder; whisper: Whisper }> | undefined;
const load = async (model: Model) => {
  const [voice, whisper] = await Promise.all([VoiceFinder.load(model.voice), Whisper.load(model.whisper, THREADS)]);
  return { voice, whisper };
};

process.on('message', async (job: SpeechJob) => {
  try {
    const sound = await Sound.open(job.pcm);
    try {
      await listen(sound, await (models ??= load(job.model)), job.from, job.language, {
        language: (language) => tell({ type: 'language', language }),
        heard: (until, words) => tell({ type: 'heard', until: round(until), words: words.map((w) => ({ text: w.text, start: round(w.start), end: round(w.end) })) }),
      });
    } finally { await sound.close(); }
    tell({ type: 'done' });
  } catch (e) {
    tell({ type: 'failed', detail: e instanceof Error ? e.stack ?? e.message : String(e) });
  }
});
