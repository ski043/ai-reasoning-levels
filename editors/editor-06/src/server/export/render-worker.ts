// Child process that renders chunks and single frames. It lives as long as the server keeps the connection open.
import { setPriority } from 'node:os';
import { join } from 'node:path';
import { killAll } from '../ffmpeg';
import { appRoot } from '../static';
import { registerFonts } from './canvas-env';
import { HardwareError, SourceError } from './decoder';
import { load, type Loaded } from './loaded';
import type { FromWorker, ToWorker, WorkerError } from './protocol';
import { Renderer } from './renderer';

const TELL_EVERY = 150;

const leave = () => { killAll(); process.exit(0); };
process.once('disconnect', leave);
// The ffmpegs started from here inherit this.
try { setPriority(Number(process.argv[2])); } catch { /* not allowed here */ }

// Without the callback a server that has just died would crash this process before it can tidy up.
const send = (m: FromWorker) => { if (process.connected) process.send!(m, (e: Error | null) => { if (e) leave(); }); };
const open = new Map<string, Loaded>();
let frames = 0, told = 0, stopping = false;

const tell = () => {
  // One that was just being started when the order to stop came.
  if (stopping) { killAll(); return; }
  const now = Date.now();
  if (now - told < TELL_EVERY) return;
  told = now;
  send({ type: 'progress', frames });
};
const renderer = new Renderer(tell);

async function work(job: () => Promise<Uint8Array | void>): Promise<void> {
  frames = 0;
  stopping = false;
  try {
    const png = await job();
    send(stopping ? { type: 'stopped' } : { type: 'done', ...(png && { png }) });
  } catch (e) {
    send(stopping ? { type: 'stopped' } : { type: 'failed', error: describe(e) });
  }
}

function describe(e: unknown): WorkerError {
  const { code, detail, stack } = e as { code?: string; detail?: string; stack?: string };
  if (e instanceof SourceError) return { detail: detail ?? e.message, message: e.message };
  if (e instanceof HardwareError) return { detail: `hardware decoder: ${e.message}`, code: 'HARDWARE' };
  return { detail: stack ?? String(e), code };
}

function known(id: string): Loaded {
  const p = open.get(id);
  if (!p) throw new Error(`Export ${id} was not opened`);
  return p;
}

process.on('message', (m: ToWorker) => {
  switch (m.type) {
    case 'open':
      // Takes more than half a second, which plain cuts need not wait for.
      if (m.scenario.project.titles.length) registerFonts(join(appRoot, 'assets/fonts'));
      open.set(m.id, load(m.scenario));
      break;
    case 'close': open.delete(m.id); break;
    case 'chunk': void work(() => renderer.chunk(known(m.id), m.task, (done) => { frames = done; tell(); })); break;
    case 'frame': void work(() => renderer.png(known(m.id), m.n)); break;
    // Without its ffmpegs the current job cannot go on and ends by itself.
    case 'stop': stopping = true; killAll();
  }
});

send({ type: 'ready' });
