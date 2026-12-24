import { parentPort, workerData } from 'node:worker_threads';
import { Follower } from './follower.ts';
import type { Box } from './picture.ts';

/** Follows something through the pictures it is sent, away from the server's own thread. */

export interface Job { width: number; height: number; box: Box; fps: number }
export interface Answer {
  /** Middle in parts of the picture, size compared to the first picture, turn in radians, and how sure it is. */
  row: Float32Array;
  /** There is no point in looking for it any longer. */
  lost: boolean;
}

/** Something that cannot be seen for so many seconds does not come back. */
const PATIENCE = 2.5;

const { width, height, box, fps } = workerData as Job;
const follower = new Follower(width, height, box, fps);
let missed = 0;

parentPort!.on('message', (picture: Uint8Array) => {
  const { x, y, size, turn, sure } = follower.next(picture);
  missed = sure > 0 ? 0 : missed + 1;
  const answer: Answer = { row: Float32Array.of((x + 0.5) / width, (y + 0.5) / height, size, turn, sure), lost: follower.gone || missed > fps * PATIENCE };
  parentPort!.postMessage(answer, [answer.row.buffer as ArrayBuffer]);
});
