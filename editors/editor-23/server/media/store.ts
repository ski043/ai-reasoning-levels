// The media library: one database row and one folder per item.
import { existsSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { MediaItem } from '../../shared/types.ts';
import type { MediaRecord } from '../types.ts';
import type { MediaMeta } from './conform.ts';

export interface StoredMedia {
  item: MediaItem;
  meta: MediaMeta;
  /** file name of the untouched upload inside the item's folder */
  original: string;
  /** file name conform.ts decodes; a decoded copy for formats ffmpeg reads badly (HEIC) */
  source: string;
  mime: string;
  /** stream of an embedded cover picture */
  cover: number | null;
  /** set for a sound item made from a further track of another item */
  derivedFrom?: { mediaId: string; track: number };
}

/** marks a folder that may be removed at the next start when no row belongs to it */
export const ORPHAN_MARK = '.unlisted';

export interface MediaStore {
  dir(id: string): string;
  insert(media: StoredMedia): void;
  get(id: string): StoredMedia | null;
  /** oldest first */
  list(): StoredMedia[];
  update(id: string, change: (media: StoredMedia) => void): StoredMedia | null;
  remove(id: string): boolean;
  /** processing progress is kept in memory only */
  setProgress(id: string, progress: number): void;
  /** the item as the API shows it */
  publicItem(media: StoredMedia): MediaItem;
  record(id: string): MediaRecord | null;
  /** removes the folder of an item that has no row (any more) */
  discard(id: string): Promise<void>;
  /** remove folders a crash left behind */
  sweep(): void;
}

/**
 * @param trashDir on the same disk, and emptied at every start. A folder is moved there in one
 * step before its files are deleted: a server stopped half way through deleting them can then
 * leave nothing behind in the library (the files go in no particular order, the mark first).
 */
export function createMediaStore(db: DatabaseSync, mediaDir: string, trashDir: string): MediaStore {
  const insert = db.prepare('INSERT INTO media (id, data) VALUES (?, ?)');
  const get = db.prepare('SELECT data FROM media WHERE id = ?');
  const list = db.prepare('SELECT data FROM media ORDER BY seq');
  const update = db.prepare('UPDATE media SET data = ? WHERE id = ?');
  const remove = db.prepare('DELETE FROM media WHERE id = ?');
  const progress = new Map<string, number>();
  /** the folder of a media item, moved aside; where it is now */
  const setAside = (id: string): string => {
    const dir = path.join(mediaDir, id);
    const aside = path.join(trashDir, `gone-${id}`);
    try {
      renameSync(dir, aside);
      return aside;
    } catch {
      return dir; // nothing there, or it cannot be moved: delete it where it is
    }
  };

  const store: MediaStore = {
    dir: (id) => path.join(mediaDir, id),
    insert(media) {
      insert.run(media.item.id, JSON.stringify(media));
    },
    get(id) {
      const row = get.get(id) as { data: string } | undefined;
      return row ? (JSON.parse(row.data) as StoredMedia) : null;
    },
    list: () => (list.all() as { data: string }[]).map((r) => JSON.parse(r.data) as StoredMedia),
    update(id, change) {
      const media = store.get(id);
      if (!media) return null;
      change(media);
      update.run(JSON.stringify(media), id);
      if (media.item.status !== 'processing') progress.delete(id);
      return media;
    },
    remove(id) {
      progress.delete(id);
      return Number(remove.run(id).changes) === 1;
    },
    setProgress(id, value) {
      progress.set(id, Math.max(progress.get(id) ?? 0, Math.min(0.99, value)));
    },
    publicItem(media) {
      const item = { ...media.item };
      if (item.status === 'processing') item.progress = progress.get(item.id) ?? item.progress;
      return item;
    },
    record(id) {
      const media = store.get(id);
      if (!media) return null;
      const dir = store.dir(id);
      return { item: store.publicItem(media), dir, file: path.join(dir, media.source), meta: media.meta };
    },
    async discard(id) {
      const dir = setAside(id);
      await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch((e) => console.error('could not remove', dir, e));
    },
    sweep() {
      if (!existsSync(mediaDir)) return;
      for (const name of readdirSync(mediaDir)) {
        const dir = path.join(mediaDir, name);
        const mark = path.join(dir, ORPHAN_MARK);
        if (!existsSync(mark)) continue;
        if (get.get(name)) rmSync(mark, { force: true });
        else rmSync(setAside(name), { recursive: true, force: true });
      }
    },
  };
  return store;
}

export function markOrphanable(dir: string): void {
  writeFileSync(path.join(dir, ORPHAN_MARK), '');
}
