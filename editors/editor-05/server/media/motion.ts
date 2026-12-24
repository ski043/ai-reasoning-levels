import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { MOTION_FRAMES, MOTION_VALUES, piecesFor, Steadier } from '../../shared/render/steady.ts';
import { config } from '../config.ts';
import { notFound } from '../errors.ts';
import { Gate, ProcessError, startProcess } from '../ffmpeg.ts';
import { decodeArgs, refuseChip, usesChip } from './decode.ts';
import { readablePath, readableSource, shared } from './derive.ts';
import { cacheDir, type StoredMedia } from './library.ts';
import type { MediaItem } from '../../shared/model/types.ts';

/** How the camera moved in a video, measured once in parts of a few seconds. */

const WORKER = path.join(import.meta.dirname, import.meta.filename.endsWith('.ts') ? 'motion.worker.ts' : 'motion.mjs');
/** Longer side of the pictures that are compared. */
const SIDE = 384;
const measuring = new Gate(Math.max(1, Math.floor(config.cores / 4)));

export async function motionOf(media: StoredMedia, piece: number): Promise<string> {
  const frames = media.details.frames ?? 0;
  if (media.type !== 'video' || !Number.isInteger(piece) || piece < 0 || piece * MOTION_FRAMES >= frames) throw notFound('movement');
  const target = path.join(cacheDir(media.id), `motion-${piece}.bin`);
  if (existsSync(target)) return target;
  return shared(target, () => measuring.run(piece, async () => {
    const found = await measure(media, piece);
    await mkdir(cacheDir(media.id), { recursive: true });
    await writeFile(`${target}.tmp`, found);
    await rename(`${target}.tmp`, target);
    return target;
  }));
}

/** Filter that moves one picture of a stabilised shot to where it is shown. */
export async function steadyFilter(media: StoredMedia, item: MediaItem, frame: number, shot: { steady: number; speed?: number }): Promise<string[]> {
  const pieces = new Map<number, Float32Array>();
  await Promise.all(piecesFor(shot, item, frame, frame).map(async (n) => {
    const bytes = await readFile(await motionOf(media, n));
    pieces.set(n, new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)));
  }));
  const found = new Steadier((_, n) => pieces.get(n) ?? null).at(shot, item, frame);
  if (!found) return [];
  const { warp, drift } = found;
  const corners = [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]].flatMap(([x, y], i) => [
    `x${i}=${((0.5 + drift[0] + warp[0] * x + warp[1] * y) * media.width!).toFixed(3)}`,
    `y${i}=${((0.5 + drift[1] + warp[2] * x + warp[3] * y) * media.height!).toFixed(3)}`,
  ]);
  return [`perspective=${corners.join(':')}:sense=source:interpolation=cubic`];
}

async function measure(media: StoredMedia, piece: number): Promise<Float32Array> {
  const file = await readablePath(media);
  const k = SIDE / Math.max(media.width!, media.height!);
  const [width, height] = [Math.max(32, Math.round(media.width! * k)), Math.max(32, Math.round(media.height! * k))];
  const first = piece * MOTION_FRAMES;
  // The movement of the first picture is seen by looking at the one before.
  const from = Math.max(0, first - 1);
  const total = Math.min(media.details.frames!, first + MOTION_FRAMES) - from;
  const source = readableSource(media, file);
  const chip = usesChip(file, source);
  const worker = new Worker(WORKER, { workerData: { width, height } });
  const child = startProcess('ffmpeg', [
    '-nostdin', '-v', 'error',
    ...decodeArgs({ file, source, details: media.details, from, width, height, format: 'yuv420p', chip }, ['format=gray']),
    '-frames:v', String(total), '-f', 'rawvideo', 'pipe:1',
  ], { low: true });
  const late = setTimeout(() => child.kill('SIGKILL'), 10 * 60_000);
  try {
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => {
      if (stderr.length < 4000) stderr += d.toString();
      if (chip) child.kill('SIGKILL');
    });
    const closed = new Promise<number>((resolve, reject) => { child.on('error', reject); child.on('close', (code) => resolve(code ?? 1)); });
    const result = new Promise<Float32Array>((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error('The measurement stopped early')));
    });
    result.catch(() => child.kill('SIGKILL'));
    const size = width * height;
    let picture = new Uint8Array(size);
    let filled = 0;
    let sent = 0;
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      for (let at = 0; at < chunk.length;) {
        const n = Math.min(size - filled, chunk.length - at);
        picture.set(chunk.subarray(at, at + n), filled);
        filled += n;
        at += n;
        if (filled < size) continue;
        worker.postMessage(picture, [picture.buffer]);
        picture = new Uint8Array(size);
        filled = 0;
        sent++;
      }
    }
    const code = await closed;
    if (chip && stderr) {
      refuseChip(file);
      return await measure(media, piece);
    }
    if (sent === 0) throw new ProcessError('ffmpeg', code, stderr);
    worker.postMessage(null);
    const found = await result;
    const out = new Float32Array(MOTION_FRAMES * MOTION_VALUES);
    out.set(found.subarray((first - from) * MOTION_VALUES));
    return out;
  } finally {
    clearTimeout(late);
    child.kill('SIGKILL');
    void worker.terminate();
  }
}
