/** Upload, list, delete and serve media. */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { MAX_UPLOAD, TMP_DIR } from './config.ts';
import { HttpError, bad, commitFile, conflict, newId, notFound, semaphore, syncPath } from './util.ts';
import { mimeFor, sendFile, sendJson, type Ctx } from './http.ts';
import { apiMedia, collectGarbage, getRecord, insertRecord, listRecords, mediaDir, mediaFile, requireRecord, type MediaRecord } from './store.ts';
import { probeFile } from './probe.ts';
import { basePcm, enqueueProcessing, loadImage, peaksFile, soundFile, variantPcm } from './assets.ts';
import { q } from './db.ts';
import { projectsUsing } from './projects.ts';
import { variantKey, VOICE_FX } from '../shared/audiomix.ts';

const probing = semaphore(4);

function cleanName(raw: string | null): string {
  const name = (raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').split(/[\\/]/).pop()!.trim().slice(0, 200);
  return name || 'untitled';
}

/** Turn a file on disk into a media item. The file is moved into the store. */
export async function importFile(tmp: string, name: string): Promise<MediaRecord> {
  const id = newId();
  const dir = mediaDir(id);
  const probe = await probing(() => probeFile(tmp));
  const ext = (path.extname(name).toLowerCase().match(/^\.[a-z0-9]{1,8}$/) ?? [''])[0];
  const file = `original${ext}`;
  await fsp.mkdir(dir, { recursive: true });
  try {
    const size = (await fsp.stat(tmp)).size;
    await commitFile(tmp, mediaFile(id, file));
    if (probe.type === 'image') {
      // Pictures are decoded completely now: it proves the file is fine and gives the upright size.
      try {
        const img = await loadImage(mediaFile(id, file), probe.imageKind ?? 'sharp');
        const meta = await img.clone().metadata();
        await img.clone().resize(64, 64, { fit: 'inside' }).raw().toBuffer();
        const turned = (meta.orientation ?? 1) >= 5;
        probe.width = turned ? meta.height! : meta.width!;
        probe.height = turned ? meta.width! : meta.height!;
      } catch {
        throw bad('This file is not a video, sound, or image that can be used. It may be damaged.');
      }
    }
    await syncPath(dir);
    insertRecord({ id, name, type: probe.type, info: { ...probe, file }, size, created: new Date().toISOString(), status: 'processing' });
  } catch (err) {
    await fsp.rm(dir, { recursive: true, force: true });
    throw err;
  }
  enqueueProcessing(id);
  return getRecord(id)!;
}

export async function upload(ctx: Ctx): Promise<void> {
  const { req, res, url } = ctx;
  const declared = Number(req.headers['content-length'] ?? 0);
  const tooLarge = () => bad('Files can be up to 2 GB');
  if (declared > MAX_UPLOAD) {
    res.setHeader('connection', 'close');
    throw tooLarge();
  }
  const tmp = path.join(TMP_DIR, `upload-${newId()}`);
  let received = 0;
  const limit = new Transform({
    transform(chunk, _enc, done) {
      received += chunk.length;
      done(received > MAX_UPLOAD ? tooLarge() : null, chunk);
    },
  });
  try {
    try {
      await pipeline(req, limit, fs.createWriteStream(tmp));
    } catch (err) {
      if (err instanceof HttpError) { res.setHeader('connection', 'close'); throw err; }
      if ((err as NodeJS.ErrnoException).code === 'ENOSPC') throw new HttpError(507, 'There is not enough disk space for this file');
      throw bad('The upload was interrupted');
    }
    const rec = await importFile(tmp, cleanName(url.searchParams.get('name')));
    sendJson(res, 201, apiMedia(rec));
  } finally {
    await fsp.rm(tmp, { force: true });
  }
}

export function list(ctx: Ctx): void {
  sendJson(ctx.res, 200, { media: listRecords().map(apiMedia) });
}

export function get(ctx: Ctx): void {
  sendJson(ctx.res, 200, apiMedia(requireRecord(ctx.params[0]!)));
}

export async function remove(ctx: Ctx): Promise<void> {
  const rec = requireRecord(ctx.params[0]!);
  // No await between this check and the update, so no save can slip in between.
  const users = projectsUsing(rec.id);
  if (users.length) throw conflict(`This file is used in "${users[0]}" and cannot be deleted`);
  q('UPDATE media SET deleted = 1 WHERE id = ?').run(rec.id);
  await collectGarbage();
  ctx.res.writeHead(204).end();
}

const asset = (ctx: Ctx, file: string, type: string, extra: { disposition?: string; sandbox?: boolean } = {}) =>
  sendFile(ctx, file, { type, cache: 'private, max-age=31536000, immutable', ...extra });

export async function original(ctx: Ctx): Promise<void> {
  const rec = requireRecord(ctx.params[0]!);
  const type = mimeFor(path.extname(rec.info.file));
  await sendFile(ctx, mediaFile(rec.id, rec.info.file), {
    type,
    sandbox: true,
    disposition: `inline; filename*=UTF-8''${encodeURIComponent(rec.name)}`,
  });
}

export async function proxy(ctx: Ctx): Promise<void> {
  const rec = requireRecord(ctx.params[0]!);
  if (rec.type === 'image') return asset(ctx, mediaFile(rec.id, 'preview.webp'), 'image/webp');
  return asset(ctx, mediaFile(rec.id, 'proxy.mp4'), 'video/mp4');
}

export async function sound(ctx: Ctx): Promise<void> {
  const rec = requireRecord(ctx.params[0]!);
  if (!rec.info.hasAudio) throw notFound('This file has no sound');
  await sendFile(ctx, await soundFile(rec), { type: 'audio/mp4' });
}

export async function thumbs(ctx: Ctx): Promise<void> {
  const rec = requireRecord(ctx.params[0]!);
  return asset(ctx, mediaFile(rec.id, 'thumbs.jpg'), 'image/jpeg');
}

export function thumbsMeta(ctx: Ctx): void {
  const rec = requireRecord(ctx.params[0]!);
  if (!rec.info.thumbs) throw notFound('Thumbnails are not ready yet');
  sendJson(ctx.res, 200, rec.info.thumbs);
}

export async function peaks(ctx: Ctx): Promise<void> {
  const rec = requireRecord(ctx.params[0]!);
  if (!rec.info.hasAudio) throw notFound('This file has no sound');
  return asset(ctx, await peaksFile(rec), 'application/octet-stream');
}

export async function pcm(ctx: Ctx): Promise<void> {
  const rec = requireRecord(ctx.params[0]!);
  if (!rec.info.hasAudio) throw notFound('This file has no sound');
  const sp = ctx.url.searchParams;
  const speed = Number(sp.get('speed') ?? 1);
  if (!(speed >= 0.1 && speed <= 10)) throw bad('The speed must be between 0.1 and 10');
  const fx = sp.get('fx') ?? '';
  if (!VOICE_FX.some((f) => f.id === fx)) throw bad('Unknown sound effect');
  const variant = { speed: Math.round(speed * 1000) / 1000, reverse: sp.get('reverse') === '1', denoise: sp.get('denoise') === '1', fx };
  const file = variantKey(variant) === 'base' ? await basePcm(rec) : await variantPcm(rec, variant);
  return asset(ctx, file, 'application/octet-stream');
}

/** Make a still picture from a moment of a video, for freeze frames. */
export async function freeze(ctx: Ctx): Promise<void> {
  const rec = requireRecord(ctx.params[0]!);
  if (rec.type !== 'video') throw bad('Only videos have frames to freeze');
  const t = Number(ctx.url.searchParams.get('t') ?? 0);
  if (!(t >= 0 && t <= (rec.info.maxDuration ?? 0))) throw bad('That moment is outside the video');
  const { grabFrame } = await import('./render/decode.ts');
  const tmp = path.join(TMP_DIR, `freeze-${newId()}.png`);
  try {
    await grabFrame(rec, t, tmp);
    const made = await importFile(tmp, `${rec.name.replace(/\.[^.]+$/, '')} still ${t.toFixed(2)}s.png`);
    sendJson(ctx.res, 201, apiMedia(made));
  } finally {
    await fsp.rm(tmp, { force: true });
  }
}
