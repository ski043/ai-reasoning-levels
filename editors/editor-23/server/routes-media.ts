// /api/media, /api/jobs and /api/system
import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MAX_UPLOAD_BYTES } from './config.ts';
import { run } from './ffmpeg.ts';
import { badRequest, conflict, HttpError, isObject, notFound, readJson, refuse, sendEmpty, sendFile, sendJson } from './http.ts';
import { cleanName } from './media/ingest.ts';
import { generateAsset, GenerateError, parseColor } from './media/generate.ts';
import { scanPackets } from './media/probe.ts';
import { soundTracks, trackItem } from './media/tracks.ts';
import { encodeStill } from './media/process.ts';
import { markOrphanable } from './media/store.ts';
import { decodeArgs, transparent, withAlphaDecoder } from './render/sources.ts';
import { isDiskFull, replenish, withSpace } from './space.ts';
import type { StoredMedia } from './media/store.ts';
import type { Context, Route } from './routes.ts';
import { SFX } from '../shared/sfx.ts';
import { sourceFrameIndex } from '../shared/timeline.ts';
import type { FrameIndex, GenerateSpec } from './types.ts';

const FOREVER = 'private, max-age=31536000, immutable';

function find({ app, params }: Context): StoredMedia {
  const media = app.store.get(params.id);
  if (!media) throw notFound('There is no media item with this id.');
  return media;
}

/** one of the files the server derived from the upload; 404 until it exists */
async function derived(c: Context, name: (m: StoredMedia) => string | null, type: (file: string) => string): Promise<void> {
  const media = find(c);
  const file = name(media);
  const full = file && path.join(c.app.store.dir(media.item.id), file);
  if (!full || !existsSync(full)) {
    throw notFound(media.item.status === 'processing' ? 'This is still being prepared.' : 'This media item has no such file.');
  }
  await sendFile(c.req, c.res, full, { type: type(full), cache: FOREVER });
}

const binary = () => 'application/octet-stream';
const json = () => 'application/json; charset=utf-8';
const image = (file: string) => (file.endsWith('.png') ? 'image/png' : 'image/jpeg');

async function upload(c: Context): Promise<void> {
  const { app, req, res } = c;
  if (Number(req.headers['content-length'] ?? 0) > MAX_UPLOAD_BYTES) {
    refuse(req, res, 413, 'This file is larger than 2 GB.');
    return;
  }
  // if the person cancels while the file is being checked, it must not turn up later
  const gone = () => res.destroyed || !res.socket || res.socket.destroyed;
  const item = await app.ingest.upload(req, c.query.get('name'), gone, MAX_UPLOAD_BYTES);
  if (item) sendJson(res, 201, item);
  else res.destroy();
}

async function rename(c: Context): Promise<void> {
  find(c);
  const body = await readJson(c.req, { limit: 64 * 1024 });
  if (!isObject(body) || typeof body.name !== 'string' || !body.name.trim()) throw badRequest('Send a new "name".');
  const name = body.name;
  const media = c.app.store.update(c.params.id, (m) => (m.item.name = cleanName(name, m.item.name)));
  if (!media) throw notFound('There is no media item with this id.');
  sendJson(c.res, 200, c.app.store.publicItem(media));
}

async function remove(c: Context): Promise<void> {
  const { app, params } = c;
  const media = find(c);
  // check and delete without yielding, so no save can slip in between
  const users = app.projects.usersOf(params.id, 3);
  if (users.length) {
    throw conflict(`“${media.item.name}” is used in ${users.length > 1 ? 'the projects' : 'the project'} ${users.map((n) => `“${n}”`).join(', ')}. Remove it there first.`);
  }
  const dir = app.store.dir(params.id);
  // the mark lets the next start finish the job if the server is stopped half way; on a
  // disk too full even for that, deleting matters more
  try {
    if (existsSync(dir)) withSpace(() => markOrphanable(dir));
  } catch (e) {
    if (!isDiskFull(e)) throw e;
  }
  withSpace(() => app.store.remove(params.id));
  await app.processor.cancel(params.id);
  await app.store.discard(params.id);
  replenish();
  sendEmpty(c.res);
}

// ---------------------------------------------------------------- freeze frame

const clock = (t: number) => `${Math.floor(t / 60)}m${(t % 60).toFixed(2).padStart(5, '0')}s`;

async function frame(c: Context): Promise<void> {
  const { app } = c;
  const media = find(c);
  const body = await readJson(c.req, { limit: 64 * 1024 });
  if (media.item.type !== 'video') throw badRequest('Pictures can only be taken from a video.');
  const time = isObject(body) ? body.time : undefined;
  const duration = media.item.duration ?? 0;
  if (typeof time !== 'number' || !Number.isFinite(time) || time < 0 || time > duration + 0.05) {
    throw badRequest(`"time" must be a number between 0 and ${duration.toFixed(2)}.`);
  }
  const v = media.meta.video!;
  const source = path.join(app.store.dir(media.item.id), media.source);
  const bytes = v.width * v.height * 4;
  const signal = AbortSignal.timeout(120_000);
  // the same seek and the same transparency as the export, so the still is its frame
  const alpha = await transparent(source, media.meta, signal);
  const decode = async (startFrame: number) => {
    const args = await decodeArgs(source, media.meta, { startFrame, width: v.width, height: v.height, frames: 1 }, app.store.dir(media.item.id), signal);
    const r = await run('ffmpeg', alpha ? withAlphaDecoder(args, media.meta) : args, { maxStdout: bytes + 4096, signal });
    return r.code === 0 && r.stdout.length >= bytes ? r.stdout.subarray(0, bytes) : null;
  };
  const wanted = sourceFrameIndex({ ...media.item }, time);
  let rgba = await decode(wanted);
  if (!rgba) {
    // the sound can run on after the last picture: take that one
    const index = path.join(app.store.dir(media.item.id), 'index.json');
    let frames = 0;
    if (existsSync(index)) frames = (JSON.parse(await readFile(index, 'utf8')) as FrameIndex).frames;
    else {
      const scan = (await scanPackets(source)).get(v.index);
      frames = scan ? Math.floor((scan.end - media.meta.startTime) * v.fps + 1e-3) : 0;
    }
    for (let n = Math.min(wanted - 1, frames - 1); !rgba && n >= 0 && n > frames - 5; n--) rgba = await decode(n);
  }
  if (!rgba) throw badRequest('There is no picture at this time.');

  const work = await app.ingest.workDir();
  try {
    const png = path.join(work, 'frame.png');
    await encodeStill(rgba, v.width, v.height, png, new AbortController().signal);
    const stem = media.item.name.replace(/\.[^.]{1,8}$/, '').slice(0, 150);
    sendJson(c.res, 201, await app.ingest.adopt(png, `${stem} at ${clock(time)}.png`));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------- further sound tracks

async function audioTrack(c: Context): Promise<void> {
  find(c);
  const body = await readJson(c.req, { limit: 64 * 1024 });
  const media = find(c);
  const count = soundTracks(media).length;
  if (!count) throw badRequest('This file has no sound.');
  const track = isObject(body) ? body.track : undefined;
  if (typeof track !== 'number' || !Number.isInteger(track) || track < 1 || track > count) {
    throw badRequest(`"track" must be a whole number from 1 to ${count}.`);
  }
  const { item, made } = await trackItem(c.app, media, track);
  sendJson(c.res, made ? 201 : 200, item);
}

// ---------------------------------------------------------------- generated media

function isColour(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    parseColor(value);
    return true;
  } catch {
    return false;
  }
}

function parseSpec(body: unknown): GenerateSpec {
  if (!isObject(body)) throw badRequest('Say what to generate.');
  if (body.kind === 'sfx') {
    if (typeof body.sound !== 'string' || !SFX.some((s) => s.id === body.sound)) throw badRequest('There is no sound effect with this name.');
    return { kind: 'sfx', sound: body.sound };
  }
  if (body.kind === 'color') {
    const { color, color2, angle, width, height } = body;
    const size = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 16 && v <= 7680;
    if (!isColour(color) || (color2 !== undefined && color2 !== null && color2 !== '' && !isColour(color2))) {
      throw badRequest('Colours are written like #1a2b3c.');
    }
    if (angle !== undefined && angle !== null && (typeof angle !== 'number' || !Number.isFinite(angle))) throw badRequest('"angle" must be a number.');
    if (!size(width) || !size(height)) throw badRequest('"width" and "height" must be whole numbers from 16 to 7680.');
    return {
      kind: 'color', color: color as string, width: width as number, height: height as number,
      ...(color2 ? { color2: color2 as string } : {}), ...(typeof angle === 'number' ? { angle } : {}),
    };
  }
  throw badRequest('Only sound effects ("sfx") and backgrounds ("color") can be generated.');
}

async function generate(c: Context): Promise<void> {
  const spec = parseSpec(await readJson(c.req, { limit: 64 * 1024 }));
  const work = await c.app.ingest.workDir();
  try {
    const file = await generateAsset(spec, work);
    sendJson(c.res, 201, await c.app.ingest.adopt(file.path, file.name));
  } catch (e) {
    if (e instanceof GenerateError) throw badRequest(e.message);
    throw e;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------- captions

async function transcribe(c: Context): Promise<void> {
  const { app, params } = c;
  const media = find(c);
  const body = (await readJson(c.req, { limit: 64 * 1024, optional: true })) ?? {};
  if (!isObject(body) || (body.language !== undefined && body.language !== null && typeof body.language !== 'string')) {
    throw badRequest('"language" must be text, for example "en".');
  }
  if (!media.item.hasAudio) throw badRequest('This file has no sound to transcribe.');
  if (!app.transcriber.available()) throw new HttpError(503, 'Automatic captions are not installed. Run ./setup.sh to download the speech model.');
  if (!(await app.processor.audioReady(params.id))) throw conflict('The sound of this file could not be read.');
  find(c); // deleted while we waited?
  const job = app.transcriber.start(params.id, path.join(app.store.dir(params.id), 'audio.pcm'), (body.language as string | null) || undefined);
  if (job.status === 'failed') throw badRequest(job.error ?? 'Captions could not be started.');
  sendJson(c.res, 202, job);
}

export const mediaRoutes: Route[] = [
  { method: 'GET', path: '/api/media', run: (c) => sendJson(c.res, 200, { media: c.app.store.list().map((m) => c.app.store.publicItem(m)) }) },
  { method: 'POST', path: '/api/media', run: upload },
  { method: 'POST', path: '/api/media/generate', run: generate },
  { method: 'GET', path: '/api/media/:id', run: (c) => sendJson(c.res, 200, c.app.store.publicItem(find(c))) },
  { method: 'PATCH', path: '/api/media/:id', run: rename },
  {
    // prepare a file again after its processing failed (it is also tried again at every start)
    method: 'POST', path: '/api/media/:id/retry', run: (c) => {
      find(c);
      c.app.processor.retry(c.params.id);
      sendJson(c.res, 200, c.app.store.publicItem(find(c)));
    },
  },
  { method: 'DELETE', path: '/api/media/:id', run: remove },
  {
    method: 'GET', path: '/api/media/:id/file', run: async (c) => {
      const media = find(c);
      await sendFile(c.req, c.res, path.join(c.app.store.dir(media.item.id), media.original), {
        type: media.mime, cache: FOREVER, filename: media.item.name, attachment: c.query.has('download'),
      });
    },
  },
  {
    method: 'GET', path: '/api/media/:id/proxy', run: (c) => derived(c, (m) => {
      if (m.item.type === 'video') return 'proxy.mp4';
      if (m.item.type === 'image') return existsSync(path.join(c.app.store.dir(m.item.id), 'proxy.png')) ? 'proxy.png' : 'proxy.jpg';
      return null;
    }, (f) => (f.endsWith('.mp4') ? 'video/mp4' : image(f))),
  },
  { method: 'GET', path: '/api/media/:id/index', run: (c) => derived(c, () => 'index.json', json) },
  { method: 'GET', path: '/api/media/:id/audio', run: (c) => derived(c, () => 'audio.pcm', binary) },
  { method: 'GET', path: '/api/media/:id/peaks', run: (c) => derived(c, () => 'peaks.bin', binary) },
  { method: 'GET', path: '/api/media/:id/analysis', run: (c) => derived(c, () => 'analysis.json', json) },
  { method: 'GET', path: '/api/media/:id/alpha', run: (c) => derived(c, () => 'alpha.webm', () => 'video/webm') },
  { method: 'GET', path: '/api/media/:id/thumbnail', run: (c) => derived(c, () => 'thumb.jpg', image) },
  { method: 'GET', path: '/api/media/:id/strip/:n', run: (c) => derived(c, () => (/^(0|[1-9]\d{0,5})$/.test(c.params.n) ? `strip-${c.params.n}.jpg` : null), image) },
  { method: 'POST', path: '/api/media/:id/frame', run: frame },
  { method: 'POST', path: '/api/media/:id/audio-track', run: audioTrack },
  { method: 'POST', path: '/api/media/:id/transcribe', run: transcribe },
  {
    method: 'GET', path: '/api/jobs/:id', run: (c) => {
      const job = c.app.transcriber.get(c.params.id);
      if (!job) throw notFound('There is no such job.');
      sendJson(c.res, 200, job);
    },
  },
  { method: 'GET', path: '/api/system', run: (c) => sendJson(c.res, 200, { captions: c.app.transcriber.available() }) },
];
