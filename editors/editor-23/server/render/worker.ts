// Entry point of an export worker thread: runs one task at a time.
import { parentPort } from 'node:worker_threads';
import type { ChildProcess } from 'node:child_process';
import { mixAudio } from './audio.ts';
import { renderSegment } from './segment.ts';
import type { FromWorker, ToWorker } from './pool.ts';

const port = parentPort!;
const post = (message: FromWorker) => port.postMessage(message);
let running: AbortController | null = null;

function onSpawn(child: ChildProcess): void {
  const pid = child.pid;
  if (!pid) return;
  post({ type: 'spawn', pid });
  child.once('exit', () => post({ type: 'exit', pid }));
}

port.on('message', async (message: ToWorker) => {
  if (message.type === 'abort') {
    running?.abort();
    return;
  }
  const controller = new AbortController();
  running = controller;
  const hooks = { signal: controller.signal, onSpawn };
  const { task } = message;
  try {
    if (task.kind === 'audio') await mixAudio(task, hooks, (value) => post({ type: 'progress', value }));
    else await renderSegment(task, hooks, (value) => post({ type: 'progress', value }));
    post({ type: 'done' });
  } catch (e) {
    const error = e as Error;
    post({ type: 'failed', message: error?.message || String(e) });
  } finally {
    // stop anything still running (a decoder of a failed segment, for instance)
    controller.abort();
    running = null;
  }
});
