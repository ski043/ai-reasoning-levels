// Getting a file into the library: stream it to disk, make sure it can be used, move it
// into place durably and only then tell the client. Nothing is held in memory.
import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, open, rename, rm, stat, unlink } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { FF_QUIET, run } from '../ffmpeg.ts';
import { HttpError } from '../http.ts';
import type { MediaItem } from '../../shared/types.ts';
import { extensionFor, MediaError, mimeFor, probeMedia } from './probe.ts';
import type { Probed, StillSource } from './probe.ts';
import { sniff } from './probe-sniff.ts';
import type { Sniffed } from './probe-sniff.ts';
import { needsAlphaCopy } from './conform.ts';
import { webpToPng } from './ingest-webp.ts';
import { markOrphanable, ORPHAN_MARK } from './store.ts';
import type { MediaStore, StoredMedia } from './store.ts';

export class Aborted extends Error {
  constructor() {
    super('the client went away');
  }
}

/** an upload with no byte for this long is abandoned */
const IDLE_MS = 5 * 60_000;
const PARALLEL_PROBES = Math.max(2, Number(process.env.PROBE_JOBS) || 4);

function limiter(limit: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (running >= limit) await new Promise<void>((r) => waiting.push(r));
    else running++;
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}

/** streams the request body into `file`; rejects with Aborted when the client gives up */
function receive(req: IncomingMessage, file: string, max: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const out = createWriteStream(file, { flags: 'wx' });
    let bytes = 0;
    let settled = false;
    let idle: NodeJS.Timeout;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(idle);
      req.off('data', onData);
      req.pause();
      out.destroy();
      out.once('close', () => reject(error));
    };
    const touch = () => {
      clearTimeout(idle);
      idle = setTimeout(() => {
        fail(new Aborted());
        req.destroy();
      }, IDLE_MS);
    };
    const onData = (chunk: Buffer) => {
      touch();
      bytes += chunk.length;
      if (bytes > max) return fail(new HttpError(413, 'This file is larger than 2 GB.'));
      if (!out.write(chunk)) {
        req.pause();
        out.once('drain', () => req.resume());
      }
    };
    out.on('error', (e: NodeJS.ErrnoException) => fail(e.code === 'ENOSPC' || e.code === 'EDQUOT' ? new HttpError(507, 'There is not enough disk space for this file.') : e));
    req.on('error', () => fail(new Aborted()));
    req.on('close', () => {
      if (!req.complete) fail(new Aborted());
    });
    req.on('end', () => {
      if (settled) return;
      clearTimeout(idle);
      // "close" comes after the descriptor is gone, so the file can be renamed
      out.once('close', () => {
        if (settled) return;
        settled = true;
        resolve(bytes);
      });
      out.end();
    });
    touch();
    if (req.destroyed && !req.complete) fail(new Aborted());
    else req.on('data', onData);
  });
}

async function fsync(file: string): Promise<void> {
  const handle = await open(file, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** removes control characters and any lone surrogate, keeps the name otherwise */
export function cleanName(name: string | null | undefined, fallback: string): string {
  const s = (name ?? '').toWellFormed().replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return [...s].slice(0, 200).join('') || fallback;
}

async function decodeStillCopy(input: string, still: StillSource, out: string): Promise<void> {
  const format = `format=${still.alpha ? 'rgba' : 'rgb24'}`;
  const select = still.group !== null
    ? ['-filter_complex', `[0:g:${still.group}]${format}[o]`, '-map', '[o]']
    : ['-map', `0:${still.stream}`, '-vf', format];
  const r = await run('ffmpeg', [...FF_QUIET, '-i', input, ...select, '-frames:v', '1', '-update', '1', '-compression_level', '3', out], { timeoutMs: 120_000 });
  if (r.code !== 0 && /no space left/i.test(r.stderr)) throw new HttpError(507, 'There is not enough disk space for this file.');
  if (r.code !== 0) throw new MediaError('This picture could not be decoded.');
}

/** where an item made by the server comes from */
export interface Origin {
  origin?: 'upload' | 'generated';
  derivedFrom?: StoredMedia['derivedFrom'];
}

export interface Ingest {
  /** the body of an upload request; null when the client gave up */
  upload(req: IncomingMessage, name: string | null, gone: () => boolean, max: number): Promise<MediaItem | null>;
  /** a file the server made itself (generated media, frame capture); it is moved */
  adopt(file: string, name: string, extra?: Origin): Promise<MediaItem>;
  /** a fresh temporary folder inside the data folder */
  workDir(): Promise<string>;
}

export function createIngest(o: { store: MediaStore; uploadDir: string; mediaDir: string; added: (id: string) => void }): Ingest {
  const probing = limiter(PARALLEL_PROBES);

  async function workDir(): Promise<string> {
    const dir = path.join(o.uploadDir, randomBytes(9).toString('hex'));
    await mkdir(dir, { recursive: true });
    return dir;
  }

  async function examine(work: string, file: string, sniffed: Sniffed): Promise<{ probed: Probed; original: string; source: string }> {
    const head = Buffer.alloc(64);
    const handle = await open(file, 'r');
    await handle.read(head, 0, 64, 0);
    await handle.close();
    const ext = extensionFor(sniffed, head.toString('latin1'));
    const original = path.join(work, `original.${ext}`);
    await rename(file, original);

    if (sniffed.kind === 'webp' && sniffed.webpFrames > 0) {
      // ffmpeg cannot read animated WebP: decode it here and work with the copy
      if (sniffed.truncated) throw new MediaError('This file is incomplete: it looks cut off.');
      const made = await webpToPng(original, work);
      const copy = await sniff(made);
      if (!copy) throw new MediaError('This picture could not be decoded.');
      const probed = await probeMedia(made, copy, path.extname(made).slice(1));
      return { probed: { ...probed, ext: 'webp', mime: mimeFor('webp', true) }, original, source: made };
    }

    const probed = await probeMedia(original, sniffed, ext);
    let final = original;
    if (probed.ext !== ext) {
      final = path.join(work, `original.${probed.ext}`);
      await rename(original, final);
    }
    if (!probed.still) return { probed, original: final, source: final };
    const decoded = path.join(work, 'decoded.png');
    await decodeStillCopy(final, probed.still, decoded);
    return { probed, original: final, source: decoded };
  }

  async function commit(work: string, file: string, name: string | null, from: Required<Pick<Origin, 'origin'>> & Origin, gone: () => boolean): Promise<MediaItem> {
    const { size } = await stat(file);
    if (!size) throw new MediaError('The file is empty.');
    const { probed, original, source } = await probing(async () => {
      if (gone()) throw new Aborted();
      const sniffed = await sniff(file);
      if (!sniffed) throw new MediaError('This file is not a video, sound or image that can be used.');
      return examine(work, file, sniffed);
    });
    await fsync(original);
    if (source !== original) await fsync(source);
    if (gone()) throw new Aborted();

    const id = 'm_' + randomBytes(10).toString('hex');
    const media: StoredMedia = {
      item: {
        id, name: cleanName(name, `Untitled.${probed.ext}`), type: probed.type, duration: probed.duration,
        width: probed.width, height: probed.height, hasAudio: probed.hasAudio,
        status: 'processing', progress: 0, error: null, createdAt: new Date().toISOString(), size,
        fps: probed.fps, origin: from.origin, proxy: false, filmstrip: null,
        ...(probed.meta.tracks ? { audioTracks: probed.meta.tracks.length } : {}),
        // for videos: transparent in a way that needs a copy the browser can show
        ...(probed.type === 'image' ? { hasAlpha: !!probed.meta.video?.hasAlpha } : {}),
        ...(probed.type === 'video' && probed.meta.video && needsAlphaCopy(probed.meta.video) ? { hasAlpha: true } : {}),
      },
      meta: probed.meta,
      original: path.basename(original),
      source: path.basename(source),
      mime: probed.mime,
      cover: probed.cover,
      ...(from.derivedFrom ? { derivedFrom: from.derivedFrom } : {}),
    };

    const dir = o.store.dir(id);
    markOrphanable(work);
    // the files' names inside the folder, then the folder's name in the library
    await fsync(work).catch(() => {});
    await rename(work, dir);
    try {
      await fsync(o.mediaDir).catch(() => {});
      // stamped in the same step as it joins the list, so both give the same order
      media.item.createdAt = new Date().toISOString();
      o.store.insert(media);
    } catch (e) {
      await o.store.discard(id);
      throw e;
    }
    await unlink(path.join(dir, ORPHAN_MARK)).catch(() => {});
    o.added(id);
    return o.store.publicItem(media);
  }

  return {
    workDir,
    async upload(req, name, gone, max) {
      const work = await workDir();
      try {
        const file = path.join(work, 'upload');
        await receive(req, file, max);
        return await commit(work, file, name, { origin: 'upload' }, gone);
      } catch (e) {
        if (e instanceof Aborted) return null;
        throw e;
      } finally {
        await rm(work, { recursive: true, force: true });
      }
    },
    async adopt(made, name, extra = {}) {
      const work = await workDir();
      try {
        const file = path.join(work, 'upload');
        await rename(made, file);
        return await commit(work, file, name, { origin: 'generated', ...extra }, () => false);
      } finally {
        await rm(work, { recursive: true, force: true });
      }
    },
  };
}
