import { parentPort, workerData } from 'node:worker_threads';
import { MOTION_VALUES } from '../../shared/render/steady.ts';
import { Tracker } from './tracker.ts';

/** Follows the pictures it is sent, away from the server's own thread. */

const { width, height } = workerData as { width: number; height: number };
const tracker = new Tracker(width, height);
const found: number[] = [];

parentPort!.on('message', (picture: Uint8Array | null) => {
  if (picture) {
    const { dx, dy, turn, zoom } = tracker.next(picture);
    found.push(dx, dy, turn, zoom);
    return;
  }
  const result = Float32Array.from(found);
  if (result.length % MOTION_VALUES !== 0) throw new Error('Incomplete measurement');
  parentPort!.postMessage(result, [result.buffer]);
});
