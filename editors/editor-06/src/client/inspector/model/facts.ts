// What is selected, reduced to what decides which sections appear.
import type { Clip, MediaItem, Overlay, Title } from '@shared/types';
import { isSticker, type Placed } from '../../edit/ops';

export type Family = 'clip' | 'media' | 'shape' | 'area' | 'layer' | 'title' | 'audio';
export interface Facts {
  family: Family;
  video: boolean;
  photo: boolean;
  /** Has a sound of its own. */
  sound: boolean;
  caption: boolean;
  /** A title that is only emoji. */
  sticker: boolean;
}

const familyOf = (x: Placed): Family => {
  if (x.kind === 'title' || x.kind === 'audio' || x.kind === 'clip') return x.kind;
  return ({ media: 'media', shape: 'shape', adjust: 'layer', blur: 'area' } as const)[(x.item as Overlay).kind];
};

export function factsOf(x: Placed, media: Record<string, MediaItem>): Facts {
  const m = media[(x.item as Clip).mediaId ?? ''];
  return { family: familyOf(x), video: m?.type === 'video' && x.kind !== 'audio', photo: m?.type === 'image', sound: x.kind === 'audio' || !!m?.hasAudio, caption: !!(x.item as Title).caption, sticker: x.kind === 'title' && isSticker(x.item as Title) };
}

/** Clips on the main track and pictures on top of it have nearly everything in common. */
export const isPicture = (f: Facts) => f.family === 'clip' || f.family === 'media';

const NAMES: Record<Family, [one: string, many: string]> = {
  clip: ['Clip', 'clips'], media: ['Video on top', 'videos on top'], shape: ['Shape', 'shapes'], area: ['Hidden area', 'hidden areas'],
  layer: ['Adjustment layer', 'adjustment layers'], title: ['Title', 'titles'], audio: ['Sound', 'sounds'],
};
export const nameOf = (f: Facts): [one: string, many: string] => (
  f.caption ? ['Caption', 'captions'] : f.sticker ? ['Sticker', 'stickers'] : f.photo && f.family === 'media' ? ['Picture on top', 'pictures on top'] : NAMES[f.family]
);
/** "3 clips", "2 titles and 1 sound", "7 items". */
export function countNames(list: readonly Facts[]): string {
  const groups = new Map<string, { count: number; one: string }>();
  for (const f of list) { const [one, many] = nameOf(f), g = groups.get(many); groups.set(many, { count: (g?.count ?? 0) + 1, one: one.toLowerCase() }); }
  if (groups.size > 2) return `${list.length} items`;
  return [...groups].map(([many, { count, one }]) => `${count} ${count > 1 ? many : one}`).join(' and ');
}
