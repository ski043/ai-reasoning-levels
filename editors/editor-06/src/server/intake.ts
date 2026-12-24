// What happens to a file before it becomes a media item: receiving it, looking at it, describing it.
import type { IncomingMessage } from 'node:http';
import { open, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import type { MediaItem } from '@shared/types';
import { makeImage } from './derive';
import { HttpError, isShortage } from './errors';
import { probeFile, UnusableFile, type SourceInfo } from './ffmpeg';
import { isAnimatedWebp, isSvg, looksLikeImage } from './sniff';
import type { Claim, Storage } from './storage';
import { runTask, type ImageResult } from './worker';

/** An upload that stands still for so long has lost its client. */
const UPLOAD_IDLE = 10 * 60_000;
/** Bytes that are written in one go. */
const BLOCK = 1 << 20;
/** How often the disk is looked at while something large is written. */
const LOOK_EVERY = 32 << 20;

/** The chunks of a request body. On an error the connection stays open for the answer. */
export async function* bodyOf(req: IncomingMessage): AsyncGenerator<Buffer> {
  req.socket.setTimeout(UPLOAD_IDLE);
  try { yield* req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>; } catch (e) {
    if (req.destroyed && !req.complete) throw new DOMException('The upload was cancelled', 'AbortError');
    throw e;
  }
}

/** Writes chunks to a new file, never faster than the disk, and stops before the disk is full. */
export async function writeFrom(chunks: AsyncIterable<Buffer>, path: string, storage: Storage, claim: Claim): Promise<void> {
  const file = await open(path, 'wx');
  let parts: Buffer[] = [], waiting = 0, sinceLook = 0;
  const flush = async () => {
    if (!waiting) return;
    await append(file, parts, waiting);
    claim.used(waiting);
    if ((sinceLook += waiting) >= LOOK_EVERY) { sinceLook = 0; await storage.need(claim.announced ? 0 : LOOK_EVERY); }
    parts = [];
    waiting = 0;
  };
  try {
    for await (const chunk of chunks) {
      parts.push(chunk);
      waiting += chunk.length;
      if (waiting >= BLOCK) await flush();
    }
    await flush();
    await file.sync();
  } finally { await file.close(); }
}
const append = (file: FileHandle, parts: Buffer[], size: number) => file.appendFile(parts.length === 1 ? parts[0] : Buffer.concat(parts, size));

// ---------------------------------------------------------------- looking at it

export interface Looked { source: SourceInfo; image: ImageResult | null }

/**
 * Finds out what a file is. What the editor needs instead of the original is written next to it: the display version of
 * an image, the frames of an animation ffmpeg cannot read. Throws a 400 for files that cannot be used.
 */
export async function lookAt(path: string, folder: string, name: string): Promise<Looked> {
  const file = await open(path);
  const head = await file.read(Buffer.alloc(65_536), 0, 65_536, 0).then((r) => r.buffer.subarray(0, r.bytesRead)).finally(() => file.close());
  let source: SourceInfo = { type: 'image', duration: null, width: null, height: null, video: null, audio: null };
  if (isAnimatedWebp(head)) source = (await unpackAnimation(path, folder, name)) ?? source;
  else if (!isSvg(head)) {
    try { source = await probeFile(path); } catch (e) {
      if (!(e instanceof UnusableFile)) throw e;
      if (!looksLikeImage(head)) throw new HttpError(400, `${name || 'This file'} cannot be used. ${e.message}`);
    }
  }
  if (source.type !== 'image') return { source, image: null };
  const image = await orUnusable(name || 'This picture', () => makeImage(path, folder));
  return { source: { ...source, width: image.width, height: image.height }, image };
}

const FRAMES = 'frames.png';
/** Null: it has only one picture. */
async function unpackAnimation(path: string, folder: string, name: string): Promise<SourceInfo | null> {
  const frames = join(folder, FRAMES);
  const { count } = await orUnusable(name || 'This picture', () => runTask({ kind: 'animation', input: path, output: frames }, { timeout: 600_000 }));
  return count > 1 ? { ...(await probeFile(frames)), decode: FRAMES } : null;
}

async function orUnusable<T>(name: string, make: () => Promise<T>): Promise<T> {
  try { return await make(); } catch (e) {
    if (isShortage(e)) throw e;
    throw new HttpError(400, `${name} cannot be used. The picture is damaged or in a format that cannot be opened.`);
  }
}

// ---------------------------------------------------------------- describing it

export function describe(id: string, name: string, size: number, { source, image }: Looked, projectId: string | null): MediaItem {
  const { video, audio } = source;
  return {
    id, name, type: source.type, duration: source.duration, width: source.width, height: source.height, hasAudio: !!audio,
    fps: video?.fps ?? null,
    previewFps: video ? video.fps / Math.ceil(video.fps / 60 - 1e-6) : null,
    size, createdAt: new Date().toISOString(), loudness: null, peak: null, codec: source.decode ? 'webp' : video?.codec ?? audio?.codec ?? null,
    hdr: !!video?.hdr, alpha: video?.alpha ?? image?.alpha ?? false,
    derived: { audio: audio ? 'pending' : 'none', video: video ? 'pending' : 'none', progress: video || audio ? 0 : 1 },
    projectId,
  };
}

/** Any name is fine as long as it can be shown on one line. */
export function cleanName(name: string): string {
  const oneLine = name.toWellFormed().replace(/[\x00-\x1f\x7f\u2028\u2029]+/g, ' ').trim();
  const chars = [...oneLine];
  if (chars.length <= 255) return oneLine;
  const ext = /\.[a-z0-9]{1,8}$/i.exec(oneLine)?.[0] ?? '';
  return chars.slice(0, 255 - ext.length).join('') + ext;
}
