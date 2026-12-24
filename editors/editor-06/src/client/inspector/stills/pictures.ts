// Small pictures of the files on the timeline, for tiles: one second of the filmstrip, or the poster of a photo.
import { useEffect, useState } from 'react';
import type { Picture } from '@shared/render';
import { STRIP_FRAMES, STRIP_HEIGHT, stripFrameWidth } from '@shared/segments';
import { sourceTimeAt } from '@shared/timing';
import type { AnyItem, Clip, MediaItem } from '@shared/types';
import { itemDuration } from '../../edit/ops';
import { urls } from '../../state/api';

/** Stands for a picture in tile projects: `pic:<file>@<second>`. */
export type PictureId = string;
const KEPT = 40;
const loaded = new Map<PictureId, Picture>();
const loading = new Map<PictureId, Promise<Picture | null>>();

export const pictureOf = (id: PictureId): Picture | undefined => loaded.get(id);

const bitmap = async (url: string, crop?: [number, number, number, number]): Promise<ImageBitmap> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(String(r.status));
  const blob = await r.blob();
  return crop ? createImageBitmap(blob, ...crop) : createImageBitmap(blob);
};

async function fetchPicture(m: MediaItem, second: number): Promise<Picture> {
  if (m.type === 'video' && m.width && m.height) {
    const w = stripFrameWidth(m.width, m.height), at = second % STRIP_FRAMES;
    // The strip may not be ready yet; the poster always is.
    const image = await bitmap(urls.strip(m.id, Math.floor(second / STRIP_FRAMES)), [at * w, 0, w, STRIP_HEIGHT]).catch(() => null);
    if (image) return { image, width: image.width, height: image.height };
  }
  const image = await bitmap(urls.poster(m.id));
  return { image, width: image.width, height: image.height };
}

function load(id: PictureId, m: MediaItem, second: number): Promise<Picture | null> {
  const known = loaded.get(id);
  if (known) { loaded.delete(id); loaded.set(id, known); return Promise.resolve(known); }
  const running = loading.get(id);
  if (running) return running;
  const job = fetchPicture(m, second).then((p) => {
    loaded.set(id, p);
    if (loaded.size > KEPT) loaded.delete(loaded.keys().next().value!);
    return p;
  }, () => null).finally(() => loading.delete(id));
  loading.set(id, job);
  return job;
}

const secondOf = (m: MediaItem, t: number) => (m.type === 'video' ? Math.max(0, Math.min(Math.floor(t), Math.ceil(m.duration ?? 1) - 1)) : 0);

/** The picture an item shows at `time` on the timeline (kept inside the item). */
export function pictureFor(item: AnyItem, m: MediaItem | undefined, time: number): { id: PictureId; load(): Promise<Picture | null> } | null {
  if (!m || m.type === 'audio') return null;
  const local = Math.min(Math.max(0, time - item.start), Math.max(0, itemDuration(item) - 0.05));
  const second = secondOf(m, sourceTimeAt(item as Clip, local, m.fps, m.duration)), id = `pic:${m.id}@${second}`;
  return { id, load: () => load(id, m, second) };
}

/** Loads a picture for a component; null until it is there. */
export function usePictureId(wanted: ReturnType<typeof pictureFor>): PictureId | null {
  const id = wanted?.id ?? null;
  const [ready, setReady] = useState<PictureId | null>(() => (id && loaded.has(id) ? id : null));
  useEffect(() => {
    if (!wanted || !id) { setReady(null); return; }
    let gone = false;
    void wanted.load().then((p) => { if (!gone) setReady(p ? id : null); });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  // The old picture stays until the new one is there, so tiles do not flash.
  return ready;
}
