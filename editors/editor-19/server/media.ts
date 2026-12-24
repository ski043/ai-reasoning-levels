import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { rm, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { db } from './db.ts';
import { MEDIA } from './config.ts';
import { probe, type SourceInfo } from './probe.ts';
import { imageProxyName, makeImageProxy, makePcm, makePeaks, makeThumbs, makeVideoProxy, type Thumbs } from './derive.ts';
import { commit, ffmpeg, Pool, SAFE } from './util.ts';
import { pictureFilters } from './color.ts';
import type { MediaInfo } from '../shared/types.ts';

export interface MediaRecord extends MediaInfo {
  file: string;
  source: SourceInfo;
  status: 'processing' | 'ready' | 'failed';
  progress: number;
  thumbs?: Thumbs;
  error?: string;
  size: number;
  createdAt: number;
}

export const mediaDir = (id: string) => join(MEDIA, id);
export const originalPath = (m: MediaRecord) => join(mediaDir(m.id), m.file);

const cache = new Map<string, MediaRecord>();
for (const row of db.prepare('SELECT json FROM media ORDER BY seq').all() as any[]) {
  const m = JSON.parse(row.json) as MediaRecord;
  cache.set(m.id, m);
}

export const getMedia = (id: string) => cache.get(id);
export const listMedia = () => [...cache.values()];

export function publicMedia(m: MediaRecord) {
  const { file, source, ...rest } = m;
  return rest;
}

const save = db.prepare('UPDATE media SET json = ? WHERE id = ?');
function persist(m: MediaRecord) {
  if (cache.has(m.id)) save.run(JSON.stringify(m), m.id);
}

/** Turns an uploaded temp file into a media item. Throws Unusable if it cannot be used. */
export async function ingest(tmp: string, name: string): Promise<MediaRecord> {
  const info = await probe(tmp);
  const id = randomUUID();
  const ext = extname(name).toLowerCase();
  const file = 'original' + (/^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '');
  mkdirSync(mediaDir(id), { recursive: true });
  const record: MediaRecord = {
    id, name, type: info.type, duration: info.duration,
    width: info.type === 'audio' ? null : info.source.width,
    height: info.type === 'audio' ? null : info.source.height,
    hasAudio: info.hasAudio, fps: info.fps, status: 'processing', progress: 0,
    file, source: info.source, size: (await stat(tmp)).size, createdAt: Date.now(),
  };
  try {
    await commit(tmp, join(mediaDir(id), file));
    if (info.decoded) await makeImageProxy(info.decoded, record.source, mediaDir(id));
  } catch (e) {
    await rm(mediaDir(id), { recursive: true, force: true });
    throw e;
  } finally {
    if (info.decoded) await rm(info.decoded, { force: true });
  }
  db.prepare('INSERT INTO media (id, json) VALUES (?, ?)').run(id, JSON.stringify(record));
  cache.set(id, record);
  process_(record);
  return record;
}

export function removeMedia(id: string) {
  db.prepare('DELETE FROM media WHERE id = ?').run(id);
  cache.delete(id);
  rmSync(mediaDir(id), { recursive: true, force: true });
}

const audioPool = new Pool(3);
const videoPool = new Pool(2);
const running = new Map<string, Promise<void>>();

/** PCM for one speed, made once even if several callers ask at the same time. */
const pcmJobs = new Map<string, Promise<string>>();
export function ensurePcm(m: MediaRecord, speed = 1): Promise<string> {
  const key = `${m.id}@${speed}`;
  let job = pcmJobs.get(key);
  if (!job) {
    job = audioPool.run(() => makePcm(originalPath(m), m.source, mediaDir(m.id), speed)).finally(() => pcmJobs.delete(key));
    pcmJobs.set(key, job);
  }
  return job;
}

function process_(m: MediaRecord) {
  if (running.has(m.id)) return;
  const dir = mediaDir(m.id);
  const job = (async () => {
    if (m.hasAudio) {
      await ensurePcm(m);
      await makePeaks(dir);
      m.progress = m.type === 'audio' ? 1 : 0.05;
      persist(m);
    }
    if (m.type === 'video') {
      await videoPool.run(async () => {
        let last = 0;
        await makeVideoProxy(originalPath(m), m.source, dir, m.fps!, m.duration!, (p) => {
          m.progress = Math.max(m.progress, 0.05 + p * 0.9);
          if (Date.now() - last > 1000) {
            last = Date.now();
            persist(m);
          }
        });
        m.thumbs = await makeThumbs(dir, join(dir, 'proxy.mp4'), m.source, 'video', m.duration);
      });
    } else if (m.type === 'image') {
      m.thumbs = await makeThumbs(dir, join(dir, imageProxyName(m.source)), m.source, 'image', null);
    }
    m.status = 'ready';
    m.progress = 1;
    persist(m);
  })()
    .catch((e) => {
      if (!cache.has(m.id)) return;
      console.error(`Processing ${m.name} failed: ${e.message}`);
      m.status = 'failed';
      m.error = 'The preview copy of this file could not be made';
      persist(m);
    })
    .finally(() => running.delete(m.id));
  running.set(m.id, job);
}

/** After a restart, finish whatever was still being prepared. */
export function resumeProcessing() {
  for (const m of cache.values()) if (m.status !== 'ready') {
    m.status = 'processing';
    process_(m);
  }
}

/** Saves the frame of a video at `time` as a new image (freeze frame). */
export async function grabFrame(m: MediaRecord, time: number, tmp: string): Promise<MediaRecord> {
  const fps = m.fps!;
  const index = Math.max(0, Math.floor(Math.min(time, m.duration! - 1 / fps) * fps + 1e-4));
  const seek = Math.max(0, index - 2);
  const filters = [`fps=${fps}:start_time=0`, `select=gte(n\\,${index - seek})`, ...pictureFilters(m.source, m.source.width, m.source.height, 'rgba')];
  await ffmpeg([...SAFE, '-ss', (seek / fps).toFixed(6), '-i', originalPath(m), '-map', `0:${m.source.videoIndex}`, '-vf', filters.join(','), '-frames:v', '1', '-c:v', 'png', '-f', 'image2', '-update', '1', tmp]);
  return ingest(tmp, `${m.name.replace(/\.[^.]*$/, '')} @ ${time.toFixed(2)}s.png`);
}


