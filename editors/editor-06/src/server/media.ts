// Uploaded files: taking them in, listing, renaming, deleting and bringing back.
import type { IncomingMessage } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { DeletedThings, MediaItem } from '@shared/types';
import type { AppContext, MediaStore } from './context';
import { Derive } from './derive';
import { HttpError, isDiskFull, logError } from './errors';
import type { SourceInfo } from './ffmpeg';
import { bytesIn, exists, KEEP_DELETED, newId, syncPath, TempFiles } from './files';
import { bodyOf, cleanName, describe, lookAt, writeFrom } from './intake';
import { Pool } from './pool';
import type { Storage } from './storage';

/** A new file with everything that belongs to it, complete in a temporary folder, that nobody knows of yet. */
export interface Staged { folder: string; item: MediaItem; source: SourceInfo; ext: string; imageExt: string | null }
export interface UploadOptions {
  name: string;
  /** The project that is open. */
  project: string | null;
  /** Tells a client that asked first that it may send the file. */
  accept: () => void;
}

interface Row { item: MediaItem; source: SourceInfo; ext: string; imageExt: string | null; deletedAt: number | null }
interface StoredRow { id: string; item: string; source: string; ext: string; image_ext: string | null; deleted_at: number | null }

const NOT_FOUND = 'This file does not exist. It may have been deleted.';

export class Media implements MediaStore {
  readonly derive: Derive;
  /** Every item with files on disk, oldest first. Written through to the database. */
  private rows = new Map<string, Row>();
  private looking = new Pool(5);
  private closed = false;
  private readonly tables: string;
  private readonly sql;

  constructor(private readonly ctx: Pick<AppContext, 'dataDir' | 'db' | 'events' | 'exports' | 'projects'> & { storage: Storage }, private readonly temp: TempFiles) {
    const { db } = ctx;
    this.tables = join(ctx.dataDir, 'tables');
    this.sql = {
      insert: db.prepare('INSERT INTO media (id, item, source, ext, image_ext) VALUES (?, ?, ?, ?, ?)'),
      item: db.prepare('UPDATE media SET item = ? WHERE id = ?'),
      deletedAt: db.prepare('UPDATE media SET deleted_at = ? WHERE id = ?'),
      remove: db.prepare('DELETE FROM media WHERE id = ?'),
      rememberName: db.prepare('INSERT OR REPLACE INTO gone_media (id, name, gone_at) VALUES (?, ?, ?)'),
      goneName: db.prepare('SELECT name FROM gone_media WHERE id = ?'),
      forgetNames: db.prepare('DELETE FROM gone_media WHERE gone_at < ?'),
      usedBy: db.prepare('SELECT p.name FROM project_media m JOIN projects p ON p.id = m.project_id WHERE m.media_id = ? ORDER BY p.seq'),
    };
    for (const r of db.prepare('SELECT * FROM media ORDER BY seq').all() as unknown as StoredRow[]) {
      this.rows.set(r.id, { item: JSON.parse(r.item), source: JSON.parse(r.source), ext: r.ext, imageExt: r.image_ext, deletedAt: r.deleted_at });
    }
    this.derive = new Derive({
      item: (id) => this.rows.get(id)?.item,
      source: (id) => this.sourceInfo(id), original: (id) => this.originalPath(id), decode: (id) => this.decodePath(id), folder: (id) => this.folder(id),
      tables: this.tables,
      need: (bytes) => ctx.storage.need(bytes),
      update: (id, patch) => this.update(id, patch),
    }, temp);
  }

  // -------------------------------------------------------------- lookups

  get(id: string): MediaItem | undefined { const r = this.rows.get(id); return r && r.deletedAt === null ? r.item : undefined; }
  getAny(id: string): MediaItem | undefined { return this.rows.get(id)?.item; }
  list(): MediaItem[] { return [...this.rows.values()].filter((r) => r.deletedAt === null).map((r) => r.item); }
  /** What restore() can bring back. */
  recentlyDeleted(): DeletedThings['media'] {
    const from = Date.now() - KEEP_DELETED;
    return [...this.rows].filter(([id, r]) => (r.deletedAt ?? 0) > from && existsSync(this.originalPath(id))).sort(([, a], [, b]) => b.deletedAt! - a.deletedAt!)
      .map(([id, { item: { name, type, size }, deletedAt }]) => ({ id, name, type, size, deletedAt: new Date(deletedAt!).toISOString() }));
  }
  goneName(id: string): string | undefined { return (this.sql.goneName.get(id) as { name: string } | undefined)?.name; }
  /** The visible item, or a 404. */
  need(id: string): MediaItem {
    const item = this.get(id);
    if (!item) throw new HttpError(404, NOT_FOUND);
    return item;
  }
  /** A 404 when the uploaded file is not where it should be, because somebody took it out of the data folder. */
  async needOriginal(id: string): Promise<void> {
    if (!(await exists(this.originalPath(id)))) throw new HttpError(404, `The file of ${this.row(id).item.name} is missing in the data folder of Rushes. Put it back there, or import it again.`);
  }
  sourceInfo(id: string): SourceInfo { return this.row(id).source; }
  extension(id: string): string { return this.row(id).ext; }
  originalPath(id: string): string { return join(this.folder(id), `original.${this.row(id).ext}`); }
  decodePath(id: string): string { const { decode } = this.sourceInfo(id); return decode ? join(this.folder(id), decode) : this.originalPath(id); }
  imagePath(id: string): string {
    const { imageExt, item } = this.row(id);
    if (!imageExt) throw new HttpError(404, `${item.name} is not a picture.`);
    return join(this.folder(id), `image.${imageExt}`);
  }
  pcmPath(id: string): string { return this.derive.pcmPath(id); }
  ensurePcm(id: string): Promise<string> { this.row(id); return this.derive.ensurePcm(id); }

  private row(id: string): Row {
    const row = this.rows.get(id);
    if (!row) throw new HttpError(404, NOT_FOUND);
    return row;
  }
  private folder(id: string) { return join(this.ctx.dataDir, 'media', id); }

  // -------------------------------------------------------------- new items

  async upload(req: IncomingMessage, { name, project, accept }: UploadOptions): Promise<MediaItem> {
    const claim = await this.ctx.storage.claim(Number(req.headers['content-length']) || 0);
    try {
      accept();
      return await this.create(cleanName(name), project, (path) => writeFrom(bodyOf(req), path, this.ctx.storage, claim));
    } finally { claim.release(); }
  }

  /** "Freeze frame": the picture at source time `t` as a new image item. */
  async still(id: string, t: number): Promise<MediaItem> {
    const item = this.need(id);
    if (item.type !== 'video') throw new HttpError(400, `${item.name} is not a video, so it has no frame to take.`);
    if (!Number.isFinite(t) || t < 0 || t > item.duration! + 0.01) throw new HttpError(400, `The time must be between 0 and ${item.duration} seconds.`);
    await this.needOriginal(id);
    const base = item.name.replace(/\.[^.]{1,8}$/, '') || item.name;
    return this.create(cleanName(`${base} at ${t.toFixed(2)}s.png`), item.projectId ?? null, async (path) => {
      const png = await this.derive.still(id, t);
      const file = await open(path, 'wx');
      try { await file.writeFile(png); await file.sync(); } finally { await file.close(); }
    });
  }

  private async create(name: string, projectId: string | null, write: (path: string) => Promise<void>): Promise<MediaItem> {
    const staged = await this.stage(name, projectId, write);
    try { return await this.commit(staged); } finally { await this.discard(staged); }
  }

  /** Everything of a new item is prepared in one temporary folder. Nothing stays behind when that does not work out. */
  async stage(name: string, projectId: string | null, write: (path: string) => Promise<void>): Promise<Staged> {
    const id = newId('m'), ext = /\.([a-z0-9]{1,8})$/i.exec(name)?.[1].toLowerCase() ?? 'bin';
    const folder = this.temp.path(id), original = join(folder, `original.${ext}`);
    await mkdir(folder, { recursive: true });
    try {
      await write(original);
      const { size } = await stat(original);
      if (!size) throw new HttpError(400, 'This file is empty.');
      const looked = await this.looking.run(() => lookAt(original, folder, name));
      return { folder, item: describe(id, name || `Untitled ${looked.source.type}`, size, looked, projectId), source: looked.source, ext, imageExt: looked.image?.ext ?? null };
    } catch (e) {
      await rm(folder, { recursive: true, force: true });
      throw e;
    }
  }

  /** Renaming the folder puts all files in place at once. The row comes last, so whatever the database knows is complete on disk. */
  async commit({ folder, item: { id, ...rest }, source, ext, imageExt }: Staged): Promise<MediaItem> {
    await syncPath(folder);
    await rename(folder, this.folder(id));
    await syncPath(join(this.ctx.dataDir, 'media'));
    const item: MediaItem = { id, ...rest, createdAt: new Date().toISOString() };
    this.sql.insert.run(id, JSON.stringify(item), JSON.stringify(source), ext, imageExt);
    this.rows.set(id, { item, source, ext, imageExt, deletedAt: null });
    this.ctx.events.emit('media', item);
    this.prepare(id);
    return item;
  }

  async discard({ folder }: Staged): Promise<void> { await rm(folder, { recursive: true, force: true }); }

  /** Starts whatever is missing of an item: everything after an upload, usually nothing after a restart. */
  private prepare(id: string) {
    const work = async () => {
      if (this.row(id).imageExt && !(await exists(this.imagePath(id)))) await this.derive.ensureImage(id, this.imagePath(id));
      await this.derive.enqueue(id);
    };
    work().catch((e) => { if (!this.closed) logError('preparing media', e); });
  }

  // -------------------------------------------------------------- changes

  rename(id: string, name: unknown): MediaItem {
    const item = this.need(id);
    if (typeof name !== 'string' || !cleanName(name)) throw new HttpError(400, 'A file needs a name.');
    const renamed = { ...item, name: cleanName(name) };
    this.save(renamed);
    return renamed;
  }

  async remove(id: string) {
    const item = this.need(id);
    const users = (this.sql.usedBy.all(id) as { name: string }[]).map((p) => `"${p.name || 'Untitled'}"`);
    if (users.length) {
      const where = users.length > 3 ? `${users.slice(0, 2).join(', ')} and ${users.length - 2} other projects` : users.join(users.length === 2 ? ' and ' : ', ');
      throw new HttpError(409, `${item.name} is used in ${where}. Remove it there first.`);
    }
    this.derive.drop(id);
    try {
      const deletedAt = Date.now();
      this.sql.deletedAt.run(deletedAt, id);
      this.row(id).deletedAt = deletedAt;
    } catch (e) {
      if (!isDiskFull(e)) throw e;
      // Not even that can be written down. Whoever deletes something now needs the room more than a way back.
      await this.forget(id);
    }
    this.ctx.events.emit('media-removed', { id });
  }

  restore(id: string): MediaItem {
    const row = this.rows.get(id);
    if (!row || (row.deletedAt !== null && !existsSync(this.originalPath(id)))) throw new HttpError(404, 'This file is gone and cannot be brought back.');
    if (row.deletedAt !== null) {
      this.sql.deletedAt.run(null, id);
      row.deletedAt = null;
      this.ctx.events.emit('media', row.item);
      this.prepare(id);
    }
    return row.item;
  }

  private update(id: string, patch: { loudness?: number | null; peak?: number | null; derived?: Partial<MediaItem['derived']> }) {
    const item = this.rows.get(id)?.item;
    if (item && !this.closed) this.save({ ...item, ...patch, derived: { ...item.derived, ...patch.derived } });
  }

  private save(item: MediaItem) {
    const row = this.row(item.id);
    this.sql.item.run(JSON.stringify(item), item.id);
    row.item = item;
    if (row.deletedAt === null) this.ctx.events.emit('media', item);
  }

  // -------------------------------------------------------------- housekeeping

  /** Before the first request: forgets deleted items whose files are gone. Files without an item are the business of found.ts. */
  async tidy() {
    const folder = join(this.ctx.dataDir, 'media');
    await mkdir(folder, { recursive: true });
    const there = new Set(await readdir(folder));
    for (const [id, row] of this.rows) if (row.deletedAt !== null && !there.has(id)) await this.forget(id);
  }

  /** Takes up background work where it stopped. */
  resume() { for (const item of this.list()) this.prepare(item.id); }

  /** Deletes the files of items that were deleted more than a day ago, unless an export or a kept version of a project needs them. */
  async collect() {
    // A file can only go after the last project that uses it, and that does not come back after a day.
    this.sql.forgetNames.run(Date.now() - KEEP_DELETED);
    const old = this.trash().filter(([, row]) => Date.now() - row.deletedAt! >= KEEP_DELETED);
    if (!old.length) return;
    const wanted = await this.ctx.projects.mediaInVersions();
    for (const [id] of old) if (!wanted.has(id)) await this.forget(id);
  }

  async dropOldestDeleted(): Promise<boolean> {
    const oldest = this.trash()[0];
    if (!oldest) return false;
    await this.forget(oldest[0]);
    return true;
  }

  async trashBytes(): Promise<number> {
    let sum = 0;
    for (const [id] of this.trash()) sum += await bytesIn(this.folder(id));
    return sum;
  }

  async emptyTrash() { while (await this.dropOldestDeleted()); }

  originals() { return [...this.rows.values()].map(({ item, deletedAt }) => ({ id: item.id, size: item.size, deleted: deletedAt !== null })); }

  /** What may go for good, deleted first first. */
  private trash(): [string, Row][] {
    return [...this.rows].filter(([id, row]) => row.deletedAt !== null && !this.ctx.exports.usesMedia(id)).sort(([, a], [, b]) => a.deletedAt! - b.deletedAt!);
  }

  /** The files go first: on a full disk the database may need their room to write anything down. */
  private async forget(id: string) {
    const folder = this.folder(id), name = this.rows.get(id)?.item.name;
    this.rows.delete(id);
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch((e) => logError(`deleting media ${id}`, e));
    try {
      this.sql.remove.run(id);
      if (name) this.sql.rememberName.run(id, name, Date.now());
    } catch (e) { logError(`forgetting media ${id}`, e); }
  }

  close() { this.closed = true; this.derive.stop(); }
}
