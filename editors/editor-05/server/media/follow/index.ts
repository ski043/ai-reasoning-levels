import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { config } from '../../config.ts';
import { HttpError } from '../../errors.ts';
import { Gate, ProcessError, startProcess } from '../../ffmpeg.ts';
import { decodeArgs, refuseChip, usesChip } from '../decode.ts';
import { readablePath, readableSource } from '../derive.ts';
import type { StoredMedia } from '../library.ts';
import { Follower } from './follower.ts';
import type { Answer, Job } from './worker.ts';

/** Finds out where something is that was marked in one picture of a video, for the pictures after it or before it. */

const WORKER = path.join(import.meta.dirname, import.meta.filename.endsWith('.ts') ? 'worker.ts' : 'follow.mjs');
const following = new Gate(Math.max(1, Math.floor(config.cores / 4)));

/** So large the thing is in the pictures that are searched. */
const THING = 84;
/** Longer side of these pictures. */
const [LEAST, MOST] = [256, 1280];
/** Pictures that wait for the worker. */
const AHEAD = 6;
/** Memory for pictures that are read forwards and looked at backwards. */
const BUFFER = 64 << 20;

/** Middle and size of what was marked, in parts of the picture. */
export interface Mark { x: number; y: number; w: number; h: number }

export interface Path {
  mark: Mark;
  /** The picture it was marked in, and how many are asked for, this one included. */
  from: number;
  count: number;
  /** Goes towards the beginning of the video. */
  back: boolean;
}

interface Part { start: number; all: Uint8Array[] }
interface Pictures { media: StoredMedia; width: number; height: number; signal: AbortSignal }

/** Calls `found` for every picture, in their order. Ends early where the thing is lost. */
export async function follow(media: StoredMedia, { mark, from, count, back }: Path, signal: AbortSignal, found: (row: Float32Array) => void): Promise<void> {
  const frames = media.details.frames ?? 0;
  if (media.type !== 'video' || frames < 1) throw new HttpError(400, 'Something can only be followed in a video.');
  if (from >= frames) throw new HttpError(400, 'This picture lies outside the video.');
  const total = Math.min(count, back ? from + 1 : frames - from);
  await following.run(0, async () => {
    const [w, h] = [media.width!, media.height!];
    const longer = Math.max(w, h);
    const side = Math.min(longer, MOST, Math.max(LEAST, (THING / Math.sqrt(mark.w * w * mark.h * h)) * longer));
    const even = (v: number) => Math.max(32, 2 * Math.round((v * side) / longer / 2));
    const [width, height] = [even(w), even(h)];
    const box = { x: (mark.x - mark.w / 2) * width, y: (mark.y - mark.h / 2) * height, w: mark.w * width, h: mark.h * height };
    const pictures: Pictures = { media, width, height, signal };
    await search({ width, height, box, fps: (media.details.fpsNum ?? 30) / (media.details.fpsDen ?? 1) }, back ? backwards(pictures, from, total) : forwards(pictures, from, total), signal, found);
  }, signal);
}

async function search(job: Job, pictures: AsyncGenerator<Uint8Array>, signal: AbortSignal, found: (row: Float32Array) => void): Promise<void> {
  const worker = new Worker(WORKER, { workerData: job });
  let waiting = 0;
  let over = false;
  let problem: Error | null = null;
  let wake = (): void => undefined;
  worker.on('message', ({ row, lost }: Answer) => {
    waiting--;
    if (!over && !signal.aborted) found(row);
    over ||= lost;
    wake();
  });
  worker.on('error', (error) => { problem = error as Error; wake(); });
  const leave = () => wake();
  signal.addEventListener('abort', leave);
  const less = async (most: number) => {
    while (waiting > most && !over && !problem && !signal.aborted) await new Promise<void>((resolve) => { wake = resolve; });
    if (problem) throw problem;
    signal.throwIfAborted();
  };
  try {
    for await (const picture of pictures) {
      waiting++;
      worker.postMessage(picture, [picture.buffer as ArrayBuffer]);
      await less(AHEAD);
      if (over) return;
    }
    await less(0);
  } finally {
    signal.removeEventListener('abort', leave);
    void worker.terminate();
  }
}

async function* forwards({ media, width, height, signal }: Pictures, from: number, count: number): AsyncGenerator<Uint8Array> {
  const file = await readablePath(media);
  const source = readableSource(media, file);
  const size = Follower.bytes(width, height);
  for (let given = 0; given < count;) {
    signal.throwIfAborted();
    const chip = usesChip(file, source);
    const child = startProcess('ffmpeg', [
      '-nostdin', '-v', 'error', ...decodeArgs({ file, source, details: media.details, from: from + given, width, height, format: 'yuv420p', chip }),
      '-frames:v', String(count - given), '-f', 'rawvideo', 'pipe:1',
    ]);
    const stop = () => child.kill('SIGKILL');
    signal.addEventListener('abort', stop);
    try {
      let complaint = '';
      child.stderr.on('data', (d: Buffer) => { if (complaint.length < 4000) complaint += d.toString(); if (chip) stop(); });
      const closed = new Promise<number>((resolve, reject) => { child.on('error', reject); child.on('close', (code) => resolve(code ?? 1)); });
      closed.catch(() => undefined);
      let picture = new Uint8Array(size);
      let filled = 0;
      for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
        for (let at = 0; at < chunk.length;) {
          const n = Math.min(size - filled, chunk.length - at);
          picture.set(chunk.subarray(at, at + n), filled);
          filled += n;
          at += n;
          if (filled < size) continue;
          given++;
          yield picture;
          picture = new Uint8Array(size);
          filled = 0;
        }
      }
      const code = await closed;
      signal.throwIfAborted();
      if (chip && complaint) refuseChip(file);
      else if (given === 0) throw new ProcessError('ffmpeg', code, complaint);
      else return;
    } finally {
      signal.removeEventListener('abort', stop);
      stop();
    }
  }
}

/** Videos can only be read forwards, so this goes back in parts that are turned around. */
async function* backwards(pictures: Pictures, from: number, count: number): AsyncGenerator<Uint8Array> {
  const most = Math.max(8, Math.min(240, Math.floor(BUFFER / 2 / Follower.bytes(pictures.width, pictures.height))));
  const first = from + 1 - count;
  let length = 24;
  const part = async (end: number): Promise<Part> => {
    const start = Math.max(first, end - length);
    length = Math.min(most, length * 2);
    const all: Uint8Array[] = [];
    for await (const picture of forwards(pictures, start, end - start)) all.push(picture);
    return { start, all };
  };
  let next: Promise<Part> | null = part(from + 1);
  while (next) {
    const { start, all }: Part = await next;
    // The one before is read in the meantime.
    next = start > first ? part(start) : null;
    next?.catch(() => undefined);
    for (const picture of all.reverse()) yield picture;
  }
}
