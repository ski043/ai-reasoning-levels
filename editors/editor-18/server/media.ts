/** Uploading, preparing and deleting media. */
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, readdir, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { IncomingMessage } from 'node:http';
import { MAX_UPLOAD, MEDIA_DIR, TMP_DIR, fsyncPath } from './config.ts';
import { mediaStore, projectStore, exportStore, type MediaRecord } from './db.ts';
import { BadFile, jpegOrientation, probe } from './probe.ts';
import { makeImage, makePcm, makePeaks, makeProxy, makeThumbs, mediaDir, originalPath } from './derive.ts';
import type { ProjectData } from '../shared/types.ts';

function receive(req: IncomingMessage, path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const out = createWriteStream(path);
    let size = 0, failed = false;
    const fail = (e: Error) => {
      if (failed) return;
      failed = true;
      out.destroy();
      req.resume(); // read and drop the rest, so the answer reaches the client
      reject(e);
    };
    req.on('data', (chunk: Buffer) => {
      if (failed) return;
      size += chunk.length;
      if (size > MAX_UPLOAD) return fail(new BadFile('Files can be at most 2 GB.'));
      if (!out.write(chunk)) { req.pause(); out.once('drain', () => req.resume()); }
    });
    req.on('end', () => { if (!failed) out.end(() => resolve(size)); });
    req.on('aborted', () => fail(new BadFile('The upload was interrupted.')));
    req.on('error', fail);
    out.on('error', fail);
  });
}

export async function upload(req: IncomingMessage, rawName: string): Promise<MediaRecord> {
  if (Number(req.headers['content-length']) > MAX_UPLOAD) {
    req.resume();
    throw new BadFile('Files can be at most 2 GB.');
  }
  const name = rawName.replace(/[\u0000-\u001f]/g, '').split(/[\\/]/).pop()!.slice(0, 200) || 'untitled';
  const ext = /^\.[a-zA-Z0-9]{1,8}$/.test(extname(name)) ? extname(name).toLowerCase() : '';
  const id = randomUUID();
  const tmp = join(TMP_DIR, `upload-${id}${ext}`);
  try {
    const size = await receive(req, tmp);
    if (size === 0) throw new BadFile('The file is empty.');
    const p = await probe(tmp, ext);
    const record: MediaRecord = {
      id, name, type: p.type, duration: p.duration, width: p.width, height: p.height, hasAudio: p.hasAudio,
      fps: p.fps, status: 'processing', progress: 0, error: null, createdAt: Date.now(), size, info: p.info, deleted: false,
    };
    fsyncPath(tmp);
    await mkdir(mediaDir(id), { recursive: true });
    await rename(tmp, originalPath(record));
    fsyncPath(mediaDir(id));
    fsyncPath(MEDIA_DIR);
    if (p.type === 'image') {
      // quick, and the editor can show the picture at once
      try { await makeImage(record, await jpegOrientation(originalPath(record))); }
      catch { await rm(mediaDir(id), { recursive: true, force: true }); throw new BadFile('This image is damaged and cannot be read.'); }
    }
    mediaStore.insert(record);
    queueMedia(id);
    return record;
  } finally {
    await rm(tmp, { force: true });
  }
}

const queue: string[] = [];
let active = 0;
const PARALLEL = 2;

export function queueMedia(id: string) { queue.push(id); pump(); }

function pump() {
  while (active < PARALLEL && queue.length) {
    const id = queue.shift()!;
    active++;
    prepare(id).finally(() => { active--; pump(); });
  }
}

async function prepare(id: string) {
  const m = mediaStore.get(id);
  if (!m) return;
  let last = 0;
  const report = (p: number) => {
    if (p - last > 0.02) { last = p; mediaStore.setStatus(id, 'processing', p, null); }
  };
  try {
    if (m.type === 'video') await makeProxy(m, (p) => report(p * 0.8));
    if (m.type !== 'audio') await makeThumbs(m);
    if (m.hasAudio) {
      report(0.85);
      await makePcm(m);
      await makePeaks(m, 's1-d0-e0');
    }
    mediaStore.setStatus(id, 'ready', 1, null);
  } catch (e) {
    console.error(`Preparing ${m.name} failed:`, e);
    mediaStore.setStatus(id, 'error', 1, 'Parts of this file could not be read. It may be damaged.');
  }
}

export function usesMedia(p: ProjectData, id: string): boolean {
  return [p.clips, p.audio, p.overlays ?? []].some((list) => list.some((c) => c.mediaId === id));
}

export type DeleteResult = 'ok' | 'missing' | 'used';

export function deleteMedia(id: string): DeleteResult {
  if (!mediaStore.get(id)) return 'missing';
  if (projectStore.list().some((p) => usesMedia(p, id))) return 'used';
  mediaStore.markDeleted(id);
  void collectGarbage();
  return 'ok';
}

/** Removes files of deleted media once no export needs them any more. */
export async function collectGarbage() {
  const deleted = mediaStore.deletedList();
  if (!deleted.length) return;
  const needed = new Set<string>();
  for (const e of exportStore.active()) for (const m of e.media) needed.add(m.id);
  for (const m of deleted) {
    if (needed.has(m.id)) continue;
    await rm(mediaDir(m.id), { recursive: true, force: true });
    mediaStore.purge(m.id);
  }
}

/** Run at start: finish interrupted work and remove leftovers. */
export async function recoverMedia() {
  for (const f of await readdir(TMP_DIR)) await rm(join(TMP_DIR, f), { recursive: true, force: true });
  for (const dir of await readdir(MEDIA_DIR)) {
    const path = join(MEDIA_DIR, dir);
    if (!(await stat(path)).isDirectory()) { if (dir.endsWith('.tmp')) await rm(path, { force: true }); continue; }
    // a folder without a database row is an upload that was never confirmed
    if (!mediaStore.any(dir)) { await rm(path, { recursive: true, force: true }); continue; }
    for (const f of await readdir(path)) if (f.endsWith('.tmp')) await rm(join(path, f), { force: true });
  }
  await collectGarbage();
  for (const m of mediaStore.processing()) queueMedia(m.id);
}
