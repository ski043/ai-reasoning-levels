// Worker thread that runs the speech model, so the server stays responsive.
// It handles one job at a time and keeps the model loaded between jobs.
import { registerHooks } from 'node:module';
import { parentPort, workerData } from 'node:worker_threads';
import { loadSpeechModel } from './model.ts';
import type { SpeechModel } from './model.ts';
import { ABORT, BUSY } from './protocol.ts';
import type { FromWorker, ToWorker, WorkerData } from './protocol.ts';
import { recognize } from './recognize.ts';

// The model library imports `sharp` (libvips) for pictures, which speech never needs.
// Keeping that second big native library out of this thread saves memory and avoids
// crashes when the process exits after the thread has used both.
const NO_SHARP = 'reelsmith:no-sharp';
registerHooks({
  resolve: (specifier, context, next) => (specifier === 'sharp' ? { url: NO_SHARP, shortCircuit: true } : next(specifier, context)),
  load: (url, context, next) =>
    url === NO_SHARP
      ? { format: 'module', source: 'export default function sharp() { throw new Error("pictures are not supported here"); }', shortCircuit: true }
      : next(url, context),
});

const data = workerData as WorkerData;
const port = parentPort!;
const flags = new Int32Array(data.flags);
const stopping = () => Atomics.load(flags, ABORT) === 1;
let model: Promise<SpeechModel> | null = null;
let current: Promise<void> = Promise.resolve();

function load(): Promise<SpeechModel> {
  model ??= loadSpeechModel(data.modelDir, { threads: data.threads }).catch((error) => {
    model = null;
    throw new Error(`The speech model could not be loaded: ${error.message}`);
  });
  return model;
}

const send = (message: FromWorker) => port.postMessage(message);

/** one thing less to do, see BUSY */
function settle(): void {
  Atomics.sub(flags, BUSY, 1);
  Atomics.notify(flags, BUSY);
}

async function run(id: string, pcmPath: string, language: string | null): Promise<void> {
  try {
    const result = await recognize(load, pcmPath, language, {
      onProgress: (progress, spoken) => send({ type: 'progress', id, progress, language: spoken }),
      shouldStop: stopping,
    });
    send({ type: 'done', id, language: result.language, words: result.words });
  } catch (error) {
    const gone = (error as NodeJS.ErrnoException).code === 'ENOENT';
    send({ type: 'error', id, message: gone ? 'The sound of this file is no longer there' : (error as Error).message || 'Transcription failed' });
  } finally {
    settle();
  }
}

port.on('message', async (message: ToWorker) => {
  if (message.type === 'job') {
    current = run(message.id, message.pcmPath, message.language);
    return;
  }
  // never free the model while it is being used
  await current;
  try {
    if (model) await (await model).dispose();
  } catch {
    /* going away anyway */
  }
  settle();
  send({ type: 'closed' });
  port.close();
});
