// Which files are shown, and in which order.
import type { MediaItem, MediaType } from '@shared/types';
import { stored } from '../../ui';
import { search } from '../common/search';

export type SortBy = 'date' | 'name' | 'length' | 'type' | 'size';
export type Layout = 'grid' | 'list';
export const mediaLayout = stored<Layout>('library.media-layout', 'grid');
export const mediaSort = stored<{ by: SortBy; down: boolean }>('library.media-sort', { by: 'date', down: true });

export interface Filter { query: string; type: MediaType | 'all'; unused: boolean }
export const NO_FILTER: Filter = { query: '', type: 'all', unused: false };

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const TYPES: MediaType[] = ['video', 'image', 'audio'];
/** Lengths and sizes grow from the small ones; `down` turns every order around. */
const COMPARE: Record<Exclude<SortBy, 'date'>, (a: MediaItem, b: MediaItem) => number> = {
  name: (a, b) => byName.compare(a.name, b.name),
  length: (a, b) => (a.duration ?? 0) - (b.duration ?? 0),
  type: (a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || byName.compare(a.name, b.name),
  size: (a, b) => a.size - b.size,
};

const WORDS: Record<MediaType, string> = { video: 'video clip film', audio: 'audio sound music', image: 'image photo picture' };
const shapeWords = (m: MediaItem) => (!m.width || !m.height ? '' : m.width > m.height ? 'landscape wide horizontal' : m.width < m.height ? 'portrait tall vertical' : 'square');
/** "hdr", "4k", "60 fps", "mp4" and "vertical" find files as well as their names do. */
const wordsOf = (m: MediaItem) => `${WORDS[m.type]} ${m.name.split('.').at(-1)} ${m.codec ?? ''} ${m.hdr ? 'hdr' : ''} ${m.alpha ? 'transparent alpha' : ''} ${shapeWords(m)} ${m.fps ? `${Math.round(m.fps)}fps` : ''} ${sizeWord(m)} ${m.type === 'video' && !m.hasAudio ? 'silent mute' : ''}`;

export function sizeWord(m: Pick<MediaItem, 'width' | 'height'>): string {
  const side = Math.min(m.width ?? 0, m.height ?? 0);
  return side >= 4320 ? '8K' : side >= 2160 ? '4K' : side >= 1440 ? '1440p' : side >= 1080 ? '1080p' : side >= 720 ? '720p' : side ? `${m.width} × ${m.height}` : '';
}

/** `list` is in the order of import. */
export function arrange(list: readonly MediaItem[], f: Filter, sort: { by: SortBy; down: boolean }, used: ReadonlySet<string>): MediaItem[] {
  const kept = list.filter((m) => (f.type === 'all' || m.type === f.type) && (!f.unused || !used.has(m.id)));
  // The best match comes first, whatever the order is otherwise.
  if (f.query.trim()) return search(kept, f.query, (m) => ({ name: m.name.replace(/[_.-]/g, ' '), words: wordsOf(m) }));
  const sorted = sort.by === 'date' ? kept : [...kept].sort(COMPARE[sort.by]);
  return sort.down ? [...sorted].reverse() : sorted;
}

/** The order in which several files go onto the timeline: as recorded when they are sorted by date, else as shown. */
export function inOrder(ids: readonly string[], shown: readonly MediaItem[], imported: readonly string[]): string[] {
  const order = mediaSort.get().by === 'date' ? imported : shown.map((m) => m.id);
  return [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}
