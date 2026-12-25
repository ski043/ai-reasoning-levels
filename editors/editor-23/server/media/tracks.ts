// Sound items made from the further tracks of a recording (OBS: microphone and desktop
// sound). Such an item is as long as the recording and starts where it starts, so placing
// both at the same start and in point lines them up to the sample.
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { FF_QUIET, run } from '../ffmpeg.ts';
import { HttpError } from '../http.ts';
import type { MediaItem } from '../../shared/types.ts';
import { soundFilters } from './conform.ts';
import type { AudioMeta } from './conform.ts';
import type { Ingest } from './ingest.ts';
import type { MediaStore, StoredMedia } from './store.ts';

export function soundTracks(media: StoredMedia): AudioMeta[] {
  return media.meta.tracks ?? (media.meta.audio ? [media.meta.audio] : []);
}

/** extractions under way, so that two askers get the same item */
const running = new Map<string, Promise<MediaItem>>();

/**
 * The item holding track number `track` (1 is the first) of `media`. It is made once;
 * `made` says whether this call did it.
 */
export async function trackItem(o: { store: MediaStore; ingest: Ingest }, media: StoredMedia, track: number): Promise<{ item: MediaItem; made: boolean }> {
  const from = media.item.id;
  const known = o.store.list().find((m) => m.derivedFrom?.mediaId === from && m.derivedFrom.track === track);
  if (known) return { item: o.store.publicItem(known), made: false };
  const key = `${o.store.dir(from)}|${track}`;
  const pending = running.get(key);
  if (pending) return { item: await pending, made: false };
  const job = extract(o, media, track);
  running.set(key, job);
  try {
    return { item: await job, made: true };
  } finally {
    running.delete(key);
  }
}

async function extract(o: { store: MediaStore; ingest: Ingest }, media: StoredMedia, track: number): Promise<MediaItem> {
  const sound = soundTracks(media)[track - 1];
  const length = (media.item.duration ?? 0).toFixed(6);
  const work = await o.ingest.workDir();
  try {
    const out = path.join(work, 'track.flac');
    const r = await run('ffmpeg', [
      ...FF_QUIET, '-y', '-copyts', '-i', path.join(o.store.dir(media.item.id), media.source),
      '-map', `0:${sound.index}`, '-vn', '-sn', '-dn', '-map_metadata', '-1',
      '-af', `${soundFilters(media.meta, sound)},apad=whole_dur=${length},atrim=end=${length}`,
      '-c:a', 'flac', out,
    ], { timeoutMs: 15 * 60_000 });
    if (r.code !== 0) {
      if (/no space left/i.test(r.stderr)) throw new HttpError(507, 'There is not enough disk space for this sound.');
      // deleted while it was being read
      if (!o.store.get(media.item.id)) throw new HttpError(404, 'There is no media item with this id.');
      throw new HttpError(400, 'This sound track could not be read.');
    }
    const stem = media.item.name.replace(/\.[^.]{1,8}$/, '').slice(0, 150);
    const name = `${stem} - ${sound.title?.slice(0, 40) ?? `sound ${track}`}.flac`;
    // listed like a file the person added themselves: it is their recording
    return await o.ingest.adopt(out, name, { origin: 'upload', derivedFrom: { mediaId: media.item.id, track } });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
