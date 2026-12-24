import type { Adjustment, AudioItem, Clip, Cue, MediaItem, Project, Shape, Title } from '../../../shared/model/types.ts';
import { clipLength, localTimeOf, sourceTime } from '../../../shared/timeline/clip.ts';
import { exactFps, roundTime } from '../../../shared/timeline/time.ts';

/** One common view of everything that lies on the timeline. */

export type ListName = 'clips' | 'overlays' | 'titles' | 'shapes' | 'adjustments' | 'audio' | 'cues';
export type Item = Clip | AudioItem | Title | Shape | Adjustment | Cue;

export type Row = 'main' | 'captions' | `v${number}` | `a${number}`;
export type MediaOf = (id: string) => MediaItem | undefined;

export interface Entry {
  id: string;
  list: ListName;
  item: Item;
  start: number;
  end: number;
  row: Row;
  lane: number;
}

export const laneOf = (row: Row): number => (row === 'main' || row === 'captions' ? 0 : Number(row.slice(1)));
export const isUpper = (row: Row): boolean => row.startsWith('v');
export const isSound = (row: Row): boolean => row.startsWith('a');
export const isLocked = (p: Project, row: Row): boolean => !!p.tracks?.[row]?.locked;
export const trackName = (row: Row): string => (row === 'main' ? 'Main' : row === 'captions' ? 'Captions' : `${isUpper(row) ? 'Layer' : 'Sound'} ${laneOf(row)}`);
export const isMediaList = (list: ListName): list is 'clips' | 'overlays' | 'audio' => list === 'clips' || list === 'overlays' || list === 'audio';

const known = new WeakMap<Project, { all: Entry[]; byId: Map<string, Entry> }>();

function index(p: Project): { all: Entry[]; byId: Map<string, Entry> } {
  let found = known.get(p);
  if (found) return found;
  const all: Entry[] = [];
  const media = (list: 'clips' | 'overlays' | 'audio', items: readonly (Clip | AudioItem)[], row: (lane: number) => Row) => {
    for (const item of items) {
      const lane = item.lane ?? 1;
      all.push({ id: item.id, list, item, start: item.start, end: item.start + clipLength(item), row: row(lane), lane: list === 'clips' ? 0 : lane });
    }
  };
  const plain = (list: ListName, items: readonly (Title | Shape | Adjustment)[]) => {
    for (const item of items) {
      const lane = item.lane ?? 1;
      all.push({ id: item.id, list, item, start: item.start, end: item.end, row: `v${lane}`, lane });
    }
  };
  media('clips', p.clips, () => 'main');
  media('overlays', p.overlays ?? [], (l) => `v${l}`);
  plain('titles', p.titles);
  plain('shapes', p.shapes ?? []);
  plain('adjustments', p.adjustments ?? []);
  media('audio', p.audio, (l) => `a${l}`);
  for (const cue of p.captions?.cues ?? []) all.push({ id: cue.id, list: 'cues', item: cue, start: cue.start, end: cue.end, row: 'captions', lane: 0 });
  found = { all, byId: new Map(all.map((e) => [e.id, e])) };
  known.set(p, found);
  return found;
}

export const entries = (p: Project): Entry[] => index(p).all;
export const entryOf = (p: Project, id: string): Entry | undefined => index(p).byId.get(id);

/** An item and everything it is grouped with. */
export function groupOf(p: Project, id: string): string[] {
  const group = (entryOf(p, id)?.item as Clip | undefined)?.group;
  return group ? entries(p).filter((e) => (e.item as Clip).group === group).map((e) => e.id) : [id];
}

export const lastEnd = (p: Project): number => entries(p).reduce((end, e) => (e.list === 'cues' || e.list === 'adjustments' ? end : Math.max(end, e.end)), 0);
export const mainEnd = (p: Project): number => p.clips.reduce((end, c) => Math.max(end, c.start + clipLength(c)), 0);

/** A clip without the recordings that were deleted. */
export function withoutLostTakes<T extends Clip | AudioItem>(item: T, has: (mediaId: string) => boolean): T {
  const { sound, takes } = item as Clip;
  if ((!sound || has(sound.mediaId)) && (!takes || takes.every((t) => has(t.mediaId)))) return item;
  const left = takes?.filter((t) => has(t.mediaId));
  return tidy({ ...item, sound: sound && has(sound.mediaId) ? sound : undefined, takes: left && left.length > 1 ? left : undefined });
}

/** A project without anything that needs a file that was deleted. Everything else stays where it is. */
export function withoutLost(p: Project, has: (mediaId: string) => boolean): Project {
  let next = p;
  for (const list of ['clips', 'overlays', 'audio'] as const) {
    const items = p[list] as (Clip | AudioItem)[] | undefined;
    const left = items?.flatMap((c) => (has(c.mediaId) ? [withoutLostTakes(c, has)] : []));
    if (left && (left.length < items!.length || left.some((c, i) => c !== items![i]))) next = { ...next, [list]: left };
  }
  return next;
}

export const listItems = (p: Project, list: ListName): readonly Item[] => (list === 'cues' ? p.captions?.cues ?? [] : (p[list] as Item[] | undefined) ?? []);

export function withList(p: Project, list: ListName, items: readonly Item[]): Project {
  if (list === 'cues') return p.captions ? { ...p, captions: { ...p.captions, cues: items as Cue[] } } : p;
  return { ...p, [list]: items };
}

/** Changes single items. Items for which `change` returns null are removed. */
export function mapItems(p: Project, ids: ReadonlySet<string>, change: (entry: Entry) => Item | null): Project {
  let next = p;
  const lists = new Set<ListName>();
  for (const id of ids) {
    const entry = entryOf(p, id);
    if (entry) lists.add(entry.list);
  }
  for (const list of lists) {
    const items: Item[] = [];
    let changed = false;
    for (const item of listItems(p, list)) {
      if (!ids.has(item.id)) {
        items.push(item);
        continue;
      }
      const result = change(entryOf(p, item.id)!);
      if (result !== item) changed = true;
      if (result) items.push(result);
    }
    if (changed) next = withList(next, list, items);
  }
  return next;
}

export const patchItem = (p: Project, id: string, patch: Partial<Clip & AudioItem & Title & Shape & Adjustment & Cue>): Project =>
  mapItems(p, new Set([id]), (e) => tidy({ ...e.item, ...patch } as Item));

/** Leaves out fields that were set to undefined, so the saved file stays small. */
export function tidy<T extends object>(item: T): T {
  let result = item;
  for (const key of Object.keys(item) as (keyof T)[]) {
    if (item[key] !== undefined) continue;
    if (result === item) result = { ...item };
    delete result[key];
  }
  return result;
}

/** Where a moment of a clip is after the clip was changed. Its beginning stays its beginning, and its end the end. */
export function moment(from: Clip, to: Clip, time: number): number {
  const inside = time - from.start;
  const length = clipLength(from);
  if (inside <= 1e-4) return to.start + inside;
  if (inside >= length - 1e-4) return to.start + clipLength(to) + inside - length;
  const source = Math.min(Math.max(sourceTime(from, inside), to.in), to.out);
  return to.start + Math.min(Math.max(0, from.mediaId === to.mediaId ? localTimeOf(to, source) : inside), clipLength(to));
}

export const frame = (p: Pick<Project, 'fps'>): number => 1 / exactFps(p.fps);

/** Moves a time to the nearest picture. */
export function onGrid(p: Pick<Project, 'fps'>, time: number): number {
  const fps = exactFps(p.fps);
  return roundTime(Math.round(time * fps) / fps);
}

/** The largest number of whole pictures that fit into a length, but at least one. */
export function wholeFrames(p: Pick<Project, 'fps'>, length: number): number {
  const fps = exactFps(p.fps);
  return roundTime(Math.max(1, Math.floor(length * fps + 1e-3)) / fps);
}
