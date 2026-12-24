import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import path from 'node:path';
import { formatDuration } from '../shared/timeline/time.ts';
import { cleanProject } from '../shared/model/schema.ts';
import type { ExportSettings } from '../shared/model/types.ts';
import { config, dirs } from './config.ts';
import { HttpError, notFound } from './errors.ts';
import type { Exports } from './exports/manager.ts';
import { downloadAs, FOREVER, readBody, readJson, sendBytes, sendEmpty, sendFile, sendJson, typeOf } from './http/reply.ts';
import type { Call, Router } from './http/router.ts';
import { matchSound } from './media/alike.ts';
import { analyse } from './media/analysis.ts';
import { fitMusic } from './media/fit.ts';
import { follow } from './media/follow/index.ts';
import { freezeFrame, fullPicture, hasPiece, imageOf, isTier, previewPicture, previewPiece, soundOf, stripSheet, thumbOf, viewOf, watchPiece, type SoundVariant, type Tier } from './media/derive.ts';
import { originalPath, type Library } from './media/library.ts';
import { motionOf, steadyFilter } from './media/motion.ts';
import { canListen, speechOf } from './media/speech.ts';
import type { Projects } from './projects.ts';
import type { SavedStyles } from './saved.ts';
import { soundFile, soundList } from './sounds.ts';

export interface Services {
  library: Library;
  projects: Projects;
  exports: Exports;
  saved: SavedStyles;
}

/** Longest part of a sound that is sent at once, in samples. */
const MOST_SAMPLES = 1 << 20;

const numberOf = (url: URL, key: string, fallback: number): number => {
  const text = url.searchParams.get(key);
  if (text === null) return fallback;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) throw new HttpError(400, `“${key}” must be a positive number.`);
  return value;
};

/** Ends when the browser does not wait for the answer any more, so nobody works for nothing. */
function whileWaiting(res: ServerResponse): AbortSignal {
  const control = new AbortController();
  const leave = () => { if (!res.writableFinished) control.abort(new Error('The browser has left')); };
  if (res.destroyed) leave();
  else res.once('close', leave);
  return control.signal;
}

/** Sends pictures while they are made, each one with its size in front. */
async function sendLive(res: ServerResponse, work: (picture: (unit: Buffer) => void) => Promise<void>): Promise<void> {
  await work((unit) => {
    if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Live': '1' });
    const size = Buffer.alloc(4);
    size.writeUInt32LE(unit.length);
    res.write(Buffer.concat([size, unit]));
  });
  res.end();
}

const variantOf = (url: URL): SoundVariant => (url.searchParams.get('v') === 'clean' ? 'clean' : 'plain');

export function addRoutes(router: Router, { library, projects, exports, saved }: Services): void {
  // ---- media ---------------------------------------------------------------
  router.on('GET', '/api/media', ({ res }) => sendJson(res, 200, { media: library.list() }));
  router.on('POST', '/api/media', async ({ req, res, url }) => sendJson(res, 201, await library.upload(req, url.searchParams.get('name'))));
  router.on('GET', '/api/media/:id', ({ res, params }) => sendJson(res, 200, library.item(library.get(params.id))));
  router.on('PATCH', '/api/media/:id', async ({ req, res, params }) => {
    const body = (await readJson(req, 1 << 16)) as { name?: unknown } | undefined;
    if (typeof body?.name !== 'string' || !body.name.trim()) throw new HttpError(400, 'Send a “name”.');
    sendJson(res, 200, library.rename(params.id, body.name));
  });
  router.on('DELETE', '/api/media/:id', ({ res, params }) => {
    library.remove(params.id);
    sendEmpty(res);
  });
  router.on('GET', '/api/media/:id/file', ({ req, res, params, url }) => {
    const media = library.get(params.id);
    const headers: Record<string, string> = { 'Content-Security-Policy': "sandbox; default-src 'none'" };
    if (url.searchParams.has('download')) headers['Content-Disposition'] = downloadAs(media.name);
    return sendFile(req, res, originalPath(media), { type: typeOf(media.name), headers });
  });

  // ---- what the editor derives from media ------------------------------------
  router.on('GET', '/api/media/:id/thumb', async ({ req, res, params }) => sendFile(req, res, await thumbOf(library.get(params.id)), { cache: FOREVER }));
  router.on('GET', '/api/media/:id/view', async ({ req, res, params }) => sendFile(req, res, await viewOf(library.get(params.id)), { cache: FOREVER }));
  router.on('GET', '/api/media/:id/image', async ({ req, res, params }) => sendFile(req, res, await imageOf(library.get(params.id)), { cache: FOREVER }));
  router.on('GET', '/api/media/:id/strip/:sheet', async ({ req, res, params }) => sendFile(req, res, await stripSheet(library.get(params.id), Number(params.sheet)), { cache: FOREVER }));
  router.on('GET', '/api/media/:id/proxy/:tier/:piece', async ({ req, res, params, url }) => {
    if (!isTier(params.tier)) throw notFound('preview');
    const media = library.get(params.id);
    if (!hasPiece(media, params.tier, Number(params.piece))) {
      // Somebody is only passing by, so nothing is made for them.
      if (url.searchParams.has('ready')) return sendEmpty(res);
      if (url.searchParams.has('live')) return sendLive(res, (picture) => watchPiece(media, params.tier as Tier, Number(params.piece), whileWaiting(res), picture));
    }
    const file = await previewPiece(media, params.tier, Number(params.piece), whileWaiting(res));
    return sendFile(req, res, file, { type: 'application/octet-stream', cache: FOREVER });
  });
  /** One picture of a piece that is not made yet. Without content: take the piece, it is there. `full` is always made, in the size of the file. */
  router.on('GET', '/api/media/:id/frame/:tier/:index', async ({ res, params }) => {
    if (params.tier === 'full') return sendBytes(res, await fullPicture(library.get(params.id), Number(params.index), whileWaiting(res)), 'image/jpeg', FOREVER);
    if (!isTier(params.tier)) throw notFound('preview');
    const { picture, complete } = await previewPicture(library.get(params.id), params.tier, Number(params.index), whileWaiting(res));
    if (picture) return sendBytes(res, picture, 'image/jpeg', FOREVER);
    if (complete) res.setHeader('X-Complete', '1');
    sendEmpty(res);
  });
  router.on('GET', '/api/media/:id/pcm', async ({ res, params, url }) => {
    const from = Math.round(numberOf(url, 'from', 0));
    const count = Math.round(numberOf(url, 'count', 48000));
    if (count < 1 || count > MOST_SAMPLES) throw new HttpError(400, `“count” must be from 1 to ${MOST_SAMPLES}.`);
    sendBytes(res, await soundOf(library.get(params.id), variantOf(url)).read(from, count), 'application/octet-stream', FOREVER);
  });
  router.on('GET', '/api/media/:id/peaks', async ({ res, params, url }) => {
    const job = soundOf(library.get(params.id), variantOf(url));
    const from = Math.round(numberOf(url, 'from', 0));
    await Promise.race([job.grown(from), new Promise((resolve) => setTimeout(resolve, 4000))]);
    if (job.error && job.samples === 0) throw new HttpError(422, 'The sound of this file cannot be read.');
    const { done, buckets } = job;
    const data = Buffer.from(job.peaks.subarray(Math.min(from, buckets) * 2, buckets * 2));
    sendBytes(res, data, 'application/octet-stream', done && from === 0 ? FOREVER : 'no-store', { 'X-Done': done ? '1' : '0' });
  });
  router.on('POST', '/api/media/:id/still', async ({ req, res, params }) => {
    const media = library.get(params.id);
    if (media.type !== 'video') throw new HttpError(400, 'Only a video has pictures that can be frozen.');
    const { time, steady, speed } = (await readJson(req, 1 << 12) ?? {}) as { time?: unknown; steady?: unknown; speed?: unknown };
    const usable = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
    if (!usable(time)) throw new HttpError(400, '“time” must be a number of seconds.');
    if (steady !== undefined && !(usable(steady) && steady <= 1)) throw new HttpError(400, '“steady” must be a number from 0 to 1.');
    const shot = steady ? { steady, speed: usable(speed) ? speed : 1 } : null;
    const name = `${media.name.replace(/\.[a-z0-9]{1,8}$/i, '')} at ${formatDuration(time, 2).replace(':', '.')}.png`;
    sendJson(res, 201, await library.make(name, (target) => freezeFrame(media, time, target, shot ? (frame) => steadyFilter(media, library.item(media), frame, shot) : undefined)));
  });
  router.on('GET', '/api/media/:id/analysis', async ({ res, params }) => {
    const { lufs, peak, bpm, beats } = await analyse(library.get(params.id));
    sendJson(res, 200, { lufs, peak, bpm, beats }, { 'Cache-Control': FOREVER });
  });
  router.on('GET', '/api/media/:id/speech', async ({ res, params, url }) => {
    const media = library.get(params.id);
    const from = numberOf(url, 'from', 0);
    const to = numberOf(url, 'to', media.duration ?? 0);
    if (to < from) throw new HttpError(400, '“to” must be later than “from”.');
    const answer = await speechOf(media, from, to, url.searchParams.get('language') ?? 'auto', url.searchParams.has('english'), url.searchParams.has('look'));
    sendJson(res, 200, answer, { 'Cache-Control': 'no-store' });
  });
  router.on('GET', '/api/media/:id/fit', async ({ res, params, url }) => {
    sendJson(res, 200, await fitMusic(library.get(params.id), numberOf(url, 'length', 0)));
  });

  /** How the camera moved, for the stabiliser. */
  router.on('GET', '/api/media/:id/motion/:piece', async ({ req, res, params }) => sendFile(req, res, await motionOf(library.get(params.id), Number(params.piece)), { type: 'application/octet-stream', cache: FOREVER }));

  /** Where something is that was marked in picture `from`, for `count` pictures: five numbers for each, sent as soon as they are found. */
  router.on('GET', '/api/media/:id/follow', async ({ res, params, url }) => {
    const media = library.get(params.id);
    const value = (key: string, least: number, most = Infinity): number => {
      const n = Number(url.searchParams.get(key) ?? NaN);
      if (!(n >= least && n <= most)) throw new HttpError(400, `“${key}” must be ${most < Infinity ? `a number from ${least} to ${most}` : `${least} or more`}.`);
      return n;
    };
    const mark = { x: value('x', 0, 1), y: value('y', 0, 1), w: value('w', 0.002, 1), h: value('h', 0.002, 1) };
    const path = { mark, from: Math.floor(value('from', 0)), count: Math.floor(value('count', 1)), back: url.searchParams.has('back') };
    await follow(media, path, whileWaiting(res), (row) => {
      if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.write(Buffer.from(row.buffer));
    });
    res.end();
  });

  /** Where another recording of the same moment lies in time, found by the sound. */
  router.on('GET', '/api/media/:id/match', async ({ res, params, url }) => {
    const media = library.get(params.id);
    sendJson(res, 200, await matchSound(media, library.get(url.searchParams.get('with') ?? ''), numberOf(url, 'from', 0), Math.min(numberOf(url, 'to', media.duration ?? 0), media.duration ?? 0)));
  });

  // ---- built-in sounds ---------------------------------------------------------
  router.on('GET', '/api/sounds', ({ res }) => sendJson(res, 200, { sounds: soundList() }));
  router.on('GET', '/api/sounds/:id/file', ({ req, res, params }) => sendFile(req, res, soundFile(params.id).file, { cache: 'private, max-age=86400' }));
  router.on('POST', '/api/sounds/:id', async ({ res, params }) => {
    const { file, name } = soundFile(params.id);
    sendJson(res, 201, await library.adopt(file, name, params.id));
  });

  // ---- projects ------------------------------------------------------------------
  router.on('GET', '/api/projects', ({ res, url }) => sendJson(res, 200, { projects: url.searchParams.has('summary') ? projects.summaries((id) => existsSync(cover(id))) : projects.list() }));
  router.on('POST', '/api/projects', async ({ req, res }) => sendJson(res, 201, projects.create(await readJson(req))));
  router.on('GET', '/api/projects/:id', ({ res, params }) => sendJson(res, 200, projects.get(params.id)));
  router.on('PUT', '/api/projects/:id', async ({ req, res, params, url }) => sendJson(res, 200, projects.save(params.id, await readJson(req), url.searchParams.has('keep'))));
  router.on('DELETE', '/api/projects/:id', async ({ res, params }) => {
    projects.remove(params.id);
    await rm(cover(params.id), { force: true }).catch(() => undefined);
    sendEmpty(res);
  });
  router.on('GET', '/api/projects/:id/version', ({ res, params }) => sendJson(res, 200, { version: projects.version(params.id) }));
  router.on('GET', '/api/projects/:id/history', ({ res, params }) => sendJson(res, 200, { versions: projects.history(params.id) }));
  router.on('GET', '/api/projects/:id/history/:version', ({ res, params }) => sendJson(res, 200, projects.revision(params.id, Number(params.version))));

  const cover = (id: string) => path.join(dirs.covers, `${id}.jpg`);
  router.on('GET', '/api/projects/:id/cover', ({ req, res, params }) => {
    projects.get(params.id);
    return sendFile(req, res, cover(params.id), { cache: 'private, no-cache' });
  });
  router.on('PUT', '/api/projects/:id/cover', async ({ req, res, params }) => {
    projects.get(params.id);
    const bytes = await readBody(req, 1 << 20);
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new HttpError(400, 'The picture must be a JPEG.');
    const temp = `${cover(params.id)}.${randomUUID()}.tmp`;
    await writeFile(temp, bytes);
    await rename(temp, cover(params.id));
    sendEmpty(res);
  });

  // ---- what people keep for all of their projects ----------------------------------------
  router.on('GET', '/api/saved', ({ res }) => sendJson(res, 200, { saved: saved.list() }));
  router.on('POST', '/api/saved', async ({ req, res }) => sendJson(res, 201, saved.create(await readJson(req))));
  router.on('PATCH', '/api/saved/:id', async ({ req, res, params }) => sendJson(res, 200, saved.rename(params.id, await readJson(req, 1 << 16))));
  router.on('DELETE', '/api/saved/:id', ({ res, params }) => {
    saved.remove(params.id);
    sendEmpty(res);
  });

  // ---- exports ---------------------------------------------------------------------
  router.on('POST', '/api/projects/:id/exports', async ({ req, res, params }) => {
    const body = await readJson(req, 1 << 16);
    sendJson(res, 202, exports.create(cleanProject(projects.get(params.id)), (typeof body === 'object' && body !== null ? body : {}) as ExportSettings));
  });
  router.on('GET', '/api/projects/:id/exports', ({ res, params }) => sendJson(res, 200, { exports: exports.list(params.id) }));
  router.on('GET', '/api/exports', ({ res }) => sendJson(res, 200, { exports: exports.list(null) }));
  router.on('GET', '/api/exports/:id', ({ res, params }) => sendJson(res, 200, exports.get(params.id)));
  router.on('DELETE', '/api/exports/:id', async ({ res, params }) => sendJson(res, 200, await exports.cancel(params.id)));
  router.on('GET', '/api/exports/:id/file', ({ req, res, params, url }: Call) => {
    const { file, name } = exports.file(params.id);
    return sendFile(req, res, file, { headers: url.searchParams.has('download') ? { 'Content-Disposition': downloadAs(name) } : {} });
  });
  router.on('DELETE', '/api/exports/:id/file', async ({ res, params }) => {
    await exports.discard(params.id);
    sendEmpty(res);
  });

  // ---- everything else ---------------------------------------------------------------
  router.on('GET', '/api/status', ({ res }) => sendJson(res, 200, { ok: true, cores: config.cores, speech: canListen() }));
}
