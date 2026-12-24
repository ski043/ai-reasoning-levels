// What the timeline needs to know about one item, besides its place.
import { beatTimes, itemName, MAX_SPEED, type Kind } from '../edit/ops';
import { averageSpeed, hasCurve, itemLength, isTitle, speedRange } from '@shared/timing';
import type { AnyItem, Clip, MediaItem, Overlay, Title } from '@shared/types';
import { getMedia } from '../state/store';
import { formatDuration } from '../ui';

/** Decides the colour. */
export type Look = 'clip' | 'over' | 'title' | 'caption' | 'sound' | 'adjust';
export function lookOf(item: AnyItem, kind: Kind): Look {
  if (kind === 'clip') return 'clip';
  if (kind === 'audio') return 'sound';
  if (kind === 'title') return (item as Title).caption ? 'caption' : 'title';
  return (item as Overlay).kind === 'adjust' || (item as Overlay).kind === 'blur' ? 'adjust' : 'over';
}

export const mediaOf = (item: AnyItem): MediaItem | undefined => { const id = (item as Clip).mediaId; return id ? getMedia(id) : undefined; };
/** Video, photos and sounds: anything that comes from a file. */
export const isFromFile = (item: AnyItem): boolean => !!(item as Clip).mediaId;

/** 'muted' also after the sound has been detached. */
export function soundOf(item: AnyItem, media: Pick<MediaItem, 'hasAudio'> | undefined): 'none' | 'muted' | 'on' {
  if (!media?.hasAudio || isTitle(item)) return 'none';
  return (item as Clip).muted ? 'muted' : 'on';
}
export const hasFilm = (kind: Kind, media: Pick<MediaItem, 'type'> | undefined): boolean => kind !== 'audio' && !!media && media.type !== 'audio';

function kindName(item: AnyItem, kind: Kind): string {
  if (kind === 'clip') return 'Clip';
  if (kind === 'audio') return 'Sound';
  if (kind === 'title') return (item as Title).caption ? 'Caption' : 'Title';
  return { media: mediaOf(item)?.type === 'video' ? 'Video on top' : 'Picture on top', shape: 'Shape', adjust: 'Adjustment layer', blur: 'Hidden area' }[(item as Overlay).kind];
}

/** What it is called in the history: "Move picture". */
export const nounOf = (item: AnyItem, kind: Kind): string => (kind === 'overlay' ? { media: 'picture', shape: 'shape', adjust: 'layer', blur: 'hidden area' }[(item as Overlay).kind] : kind === 'audio' ? 'sound' : kind);
export const nameOf = (item: AnyItem): string => itemName(item, getMedia);
/** "Clip holiday.mp4, 0:03 to 0:07" */
export function describeItem(item: AnyItem, kind: Kind, start: number, end: number): string {
  const type = kindName(item, kind), name = nameOf(item);
  return `${type}${name === type || name === 'Adjustment' ? '' : ` ${name}`}, ${formatDuration(start)} to ${formatDuration(end)}`;
}

const short = (speed: number) => Math.round(speed * 100) / 100;
export const speedLabel = (speed: number): string => `${short(speed)}×`;
export const lengthOf = (item: AnyItem): number => (isTitle(item) ? item.end - item.start : itemLength(item as Clip));
export const isStill = (item: AnyItem): boolean => !isFromFile(item) || mediaOf(item)?.type === 'image';
/** Seconds of the file beyond an edge of an item: how far it can still be pulled out. */
export function fileLeft(item: AnyItem, side: 'start' | 'end'): number {
  if (isStill(item)) return Infinity;
  const it = item as Clip;
  return (side === 'end') !== !!it.reverse ? (mediaOf(item)?.duration ?? it.out) - it.out : it.in;
}
/** On average, if it changes within the item. */
export const speedNow = (item: AnyItem): number => (isTitle(item) ? 1 : averageSpeed(item as Clip));
/** No speed is that high, so who types it means percent: 150 for 1.5×. */
export const PERCENT_FROM = MAX_SPEED + 1;
export const isCurved = (item: AnyItem): boolean => !isTitle(item) && hasCurve(item as Clip);
/** "2×", "0.3–2×" where it changes, null for an ordinary item. */
export function speedSign(item: AnyItem): string | null {
  if (isTitle(item)) return null;
  const [slowest, fastest] = speedRange(item as Clip), from = short(slowest), to = short(fastest);
  return from !== to ? `${from}–${to}×` : to !== 1 ? `${to}×` : null;
}
export { beatTimes };
