import { randomUUID } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { copyFile, mkdir, rename, stat, statfs } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { MediaDetails, MediaItem, MediaType, ProxyInfo, StripInfo } from '../../shared/model/types.ts';
import { dirs, warn } from '../config.ts';
import type { Database } from '../db.ts';
import { HttpError, notFound } from '../errors.ts';
import { flush, listDir, removeQuietly } from '../files.ts';
import { Gate } from '../ffmpeg.ts';
import { probeFile, UnusableFile, type SourceInfo } from './probe.ts';

export interface StoredMedia {
  id: string;
  name: string;
  type: MediaType;
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  /** File name inside the media's folder. */
  file: string;
  details: MediaDetails;
  source: SourceInfo;
  deleted: boolean;
}

type MediaRow = {
  id: string; name: string; type: string; duration: number | null; width: number | null; height: number | null;
  has_audio: number; file: string; details: string; source: string; created_at: number; deleted_at: number | null;
};

const CACHE_VERSION = 'v1';
export const cacheDir = (id: string): string => path.join(dirs.cache, CACHE_VERSION, id);
export const originalPath = (media: Pick<StoredMedia, 'id' | 'file'>): string => path.join(dirs.media, media.id, media.file);

const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2);

/** Layout of the quickly seekable preview copy. It follows from the file alone. */
function proxyLayout(width: number, height: number, details: MediaDetails): ProxyInfo {
  const fps = details.fpsNum! / details.fpsDen!;
  const step = fps > 75 ? Math.round(fps / 60) : 1;
  const frames = Math.ceil(details.frames! / step);
  const gop = Math.max(6, Math.min(30, Math.round(fps / step / 2)));
  const k = Math.min(1, Math.sqrt((1920 * 1080) / (width * height)));
  return { width: even(width * k), height: even(height * k), step, frames, segmentFrames: gop * 4, gop, stackedAlpha: !!details.alpha };
}

function stripLayout(width: number, height: number, duration: number): StripInfo {
  const interval = Math.max(0.5, Math.ceil(duration / 400 / 0.5) * 0.5);
  const count = Math.max(1, Math.ceil(duration / interval - 1e-6));
  const h = 96;
  const w = Math.max(24, Math.min(256, Math.round((h * width) / height)));
  return { interval, count, columns: 10, rows: 10, width: w, height: h };
}

/** A name for people. Folders and control characters are removed. */
export function cleanName(raw: string | null, fallback = 'Untitled'): string {
  const name = (raw ?? '').split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200);
  return name || fallback;
}

export class Library {
  private db: Database;
  private probing = new Gate(6);
  /** Built-in sounds that are being copied right now. */
  private adopting = new Map<string, Promise<MediaItem>>();
  /** Called once a new file is saved, to prepare previews. */
  onAdded: (media: StoredMedia) => void = () => undefined;
  onRemoved: (id: string) => void = () => undefined;

  constructor(db: Database) {
    this.db = db;
  }

  private read(row: MediaRow | undefined): StoredMedia | null {
    if (!row) return null;
    return {
      id: row.id, name: row.name, type: row.type as MediaType, duration: row.duration, width: row.width, height: row.height, hasAudio: row.has_audio === 1,
      file: row.file, details: JSON.parse(row.details) as MediaDetails, source: JSON.parse(row.source) as SourceInfo, deleted: row.deleted_at !== null,
    };
  }

  /** Also finds media that were deleted while an export still needs them. */
  find(id: string): StoredMedia | null {
    return this.read(this.db.get<MediaRow>('SELECT * FROM media WHERE id = ?', id));
  }

  get(id: string): StoredMedia {
    const media = this.find(id);
    if (!media || media.deleted) throw notFound('file');
    return media;
  }

  lookup = (id: string): MediaItem | undefined => {
    const media = this.find(id);
    return media && !media.deleted ? this.item(media) : undefined;
  };

  item(m: StoredMedia): MediaItem {
    return { id: m.id, name: m.name, type: m.type, duration: m.duration, width: m.width, height: m.height, hasAudio: m.hasAudio, details: m.details };
  }

  list(): MediaItem[] {
    return this.db.all<MediaRow>('SELECT * FROM media WHERE deleted_at IS NULL ORDER BY seq').map((row) => this.item(this.read(row)!));
  }

  async upload(req: IncomingMessage, rawName: string | null): Promise<MediaItem> {
    const name = cleanName(rawName);
    const announced = Number(req.headers['content-length'] ?? 0);
    const space = await statfs(dirs.uploads);
    if (announced > 0 && space.bavail * space.bsize < announced * 1.1 + 512e6) {
      throw new HttpError(507, 'There is not enough free space on the server for this file.');
    }
    // A connection that went silent must not keep its place for ever.
    req.setTimeout(10 * 60_000, () => req.destroy());
    return this.add(name, async (target) => {
      let size = 0;
      req.on('data', (chunk: Buffer) => { size += chunk.length; });
      await pipeline(req, createWriteStream(target, { highWaterMark: 1 << 20 }));
      if (announced > 0 && size < announced) throw new HttpError(400, 'The upload was interrupted. Please try again.');
      if (/\.(srt|vtt|ass|ssa|sbv)$/i.test(name)) throw new HttpError(400, 'This is a subtitle file. Import it in the Captions panel instead.');
      return size;
    });
  }

  /** Makes a built-in sound part of the media, once. */
  async adopt(source: string, name: string, library: string): Promise<MediaItem> {
    const known = this.list().find((m) => m.details?.library === library);
    if (known) return known;
    let job = this.adopting.get(library);
    if (!job) {
      job = this.add(name, async (target) => {
        await copyFile(source, target);
        return (await stat(target)).size;
      }, { library }).finally(() => this.adopting.delete(library));
      this.adopting.set(library, job);
    }
    return job;
  }

  /** Media that the server makes itself. `fill` writes the file. */
  make(name: string, fill: (target: string) => Promise<void>): Promise<MediaItem> {
    return this.add(cleanName(name), async (target) => {
      await fill(target);
      return (await stat(target)).size;
    });
  }

  private async add(name: string, fill: (target: string) => Promise<number>, extra: Partial<MediaDetails> = {}): Promise<MediaItem> {
    const id = randomUUID();
    const temp = path.join(dirs.uploads, id);
    await mkdir(temp, { recursive: true });
    const extension = /\.([a-z0-9]{1,8})$/i.exec(name)?.[1].toLowerCase();
    const file = `original${extension ? `.${extension}` : ''}`;
    const cache = cacheDir(id);
    let saved = false;
    try {
      const size = await fill(path.join(temp, file));
      await mkdir(cache, { recursive: true });
      const probed = await this.probing.run(0, () => probeFile(path.join(temp, file), size, cache));
      const details: MediaDetails = { ...probed.details, ...extra };
      if (probed.type === 'video') {
        details.proxy = proxyLayout(probed.width!, probed.height!, details);
        details.strip = stripLayout(probed.width!, probed.height!, probed.duration!);
      }
      // First the file is safe on the disk, then the database learns about it.
      // If we stop before the last step, the next start moves the folder.
      await flush(path.join(temp, file));
      await flush(temp);
      this.db.run(
        'INSERT INTO media (id, name, type, duration, width, height, has_audio, file, details, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, name, probed.type, probed.duration, probed.width, probed.height, probed.hasAudio ? 1 : 0, file, JSON.stringify(details), JSON.stringify(probed.source), details.createdAt,
      );
      saved = true;
      await rename(temp, path.join(dirs.media, id));
      await flush(dirs.media);
      const media = this.find(id)!;
      this.onAdded(media);
      return this.item(media);
    } catch (error) {
      if (saved) this.db.run('DELETE FROM media WHERE id = ?', id);
      await Promise.all([removeQuietly(temp), removeQuietly(cache)]);
      if (error instanceof UnusableFile) throw new HttpError(400, error.message);
      const { code } = error as NodeJS.ErrnoException;
      if (code === 'ENOSPC') throw new HttpError(507, 'The disk of the server is full.');
      if (code === 'ECONNRESET' || code === 'ERR_STREAM_PREMATURE_CLOSE') throw new HttpError(400, 'The upload was interrupted. Please try again.');
      throw error;
    }
  }

  rename(id: string, rawName: string): MediaItem {
    this.get(id);
    this.db.run('UPDATE media SET name = ? WHERE id = ?', cleanName(rawName), id);
    return this.item(this.get(id));
  }

  remove(id: string): void {
    const waiting = this.db.transaction(() => {
      const media = this.get(id);
      const used = this.db.all<{ name: string }>('SELECT p.name FROM project_media pm JOIN projects p ON p.id = pm.project_id WHERE pm.media_id = ? ORDER BY p.seq', id);
      if (used.length > 0) {
        const list = used.slice(0, 3).map((p) => `“${p.name || 'Untitled'}”`).join(', ');
        throw new HttpError(409, `“${media.name}” is used in ${list}${used.length > 3 ? ` and ${used.length - 3} more` : ''}. Remove it there first.`);
      }
      const kept = this.db.get<{ name: string }>('SELECT s.name FROM saved_media sm JOIN saved s ON s.id = sm.saved_id WHERE sm.media_id = ? ORDER BY s.seq', id);
      if (kept) throw new HttpError(409, `“${media.name}” is part of “${kept.name}”, which you saved for all projects. Delete that first.`);
      this.db.run('UPDATE media SET deleted_at = ? WHERE id = ?', Date.now(), id);
      return this.neededByExports(id);
    });
    if (!waiting) this.purge(id);
  }

  private neededByExports(id: string): boolean {
    return !!this.db.get("SELECT 1 FROM export_media em JOIN exports e ON e.id = em.export_id WHERE em.media_id = ? AND e.status IN ('queued', 'running') LIMIT 1", id);
  }

  /** Removes deleted files that no export needs any more. */
  collect(): void {
    for (const { id } of this.db.all<{ id: string }>('SELECT id FROM media WHERE deleted_at IS NOT NULL')) if (!this.neededByExports(id)) this.purge(id);
  }

  private purge(id: string): void {
    this.onRemoved(id);
    void Promise.all([removeQuietly(path.join(dirs.media, id)), removeQuietly(cacheDir(id))])
      .then(() => this.db.run('DELETE FROM media WHERE id = ? AND deleted_at IS NOT NULL', id))
      .catch((error: Error) => warn('Could not remove a file:', error.message));
  }

  /** After a crash: finishes or drops uploads that were interrupted. */
  async tidy(): Promise<void> {
    const known = new Set(this.db.all<{ id: string }>('SELECT id FROM media').map((r) => r.id));
    for (const name of await listDir(dirs.uploads)) {
      if (known.has(name) && !existsSync(path.join(dirs.media, name))) await rename(path.join(dirs.uploads, name), path.join(dirs.media, name));
      else await removeQuietly(path.join(dirs.uploads, name));
    }
    for (const name of await listDir(dirs.cache)) if (name !== CACHE_VERSION && !name.endsWith('.cube')) await removeQuietly(path.join(dirs.cache, name));
    for (const name of await listDir(path.join(dirs.cache, CACHE_VERSION))) if (!known.has(name)) await removeQuietly(path.join(dirs.cache, CACHE_VERSION, name));
    this.collect();
  }
}
