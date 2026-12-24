// A failed export names the file that could not be read. This finds the item that uses it, and the place in the video.
import { anyEnd, localOf } from '@shared/timing';
import type { Clip, ExportJob, MediaItem, Project } from '@shared/types';
import { allItems, type Placed } from '../../edit/ops';

export function culpritOf(job: Pick<ExportJob, 'error'>, p: Project, media: (id: string) => Pick<MediaItem, 'name'> | undefined): { id: string; at: number } | null {
  const { error } = job;
  if (!error) return null;
  const named = allItems(p).filter((x) => { const name = 'mediaId' in x.item && x.item.mediaId ? media(x.item.mediaId)?.name : undefined; return !!name && error.includes(name); });
  // "… cannot be read at 1:05": the time counts from the beginning of the file.
  const [, minutes, seconds] = / at (\d+):(\d\d)/.exec(error) ?? [], t = minutes === undefined ? null : Number(minutes) * 60 + Number(seconds);
  const has = (x: Placed) => t !== null && 'in' in x.item && x.item.in < t + 1 && x.item.out > t;
  const found = named.find(has) ?? named[0];
  if (!found) return null;
  const { item } = found, length = anyEnd(item) - item.start;
  return { id: item.id, at: item.start + (t !== null && has(found) ? Math.min(Math.max(0, localOf(item as Clip, t)), length) : 0) };
}
