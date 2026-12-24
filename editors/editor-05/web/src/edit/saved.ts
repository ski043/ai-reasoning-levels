import type { Adjustment, CaptionStyle, Clip, CubeLut, EffectInstance, Grade, Keyframes, Project, ProjectBody, Saved, Title } from '../../../shared/model/types.ts';
import type { Finder } from '../../../shared/render/follow.ts';
import { animated } from '../../../shared/timeline/ease.ts';
import { roundTime } from '../../../shared/timeline/time.ts';
import { newId } from '../lib/id.ts';
import { clamp } from '../lib/util.ts';
import { centredOn, refit } from './format.ts';
import { entries, frame, isMediaList, isUpper, mapItems, onGrid, tidy, type Entry, type Item, type MediaOf } from './model.ts';
import { changeFps, copyItems, pasteItems, settle, type Added, type Mode } from './ops.ts';
import { freeArea, freeItem, refersTo, thingIn } from './ties.ts';

/** What people keep for all of their projects. Each of these is a small project, see `Saved`. */

const empty = ({ width, height, fps }: Project): ProjectBody => ({ name: '', width, height, fps, clips: [], audio: [], titles: [] });
const opened = (kept: ProjectBody): Project => ({ ...kept, id: '', version: 0 });

const lutsOf = (p: Project, looks: ReadonlySet<string>): { luts?: CubeLut[] } => {
  const luts = p.luts?.filter((l) => looks.has(l.id));
  return luts?.length ? { luts } : {};
};
/** The colour tables something brings along that are not in this project yet. */
const withLuts = (p: Project, luts: readonly CubeLut[] | undefined): Project => {
  const missing = luts?.filter((l) => !p.luts?.some((o) => o.id === l.id));
  return missing?.length ? { ...p, luts: [...(p.luts ?? []), ...missing] } : p;
};

// ---- designs -----------------------------------------------------------------------------------

/** Nothing in a design is tied to a file that is not part of it. */
function untied(p: Project, finder: Finder, mine: readonly Entry[], time: number): Project {
  const own = new Set(mine.filter((e) => isMediaList(e.list)).map((e) => (e.item as Clip).mediaId));
  const foreign = (thing: string | undefined) => thing !== undefined && !own.has(thingIn(p, thing)?.mediaId ?? '');
  let next = p;
  for (const e of mine) {
    const { follow, effects } = e.item as Clip;
    const at = clamp(time, e.start, e.end - 1e-4);
    if (foreign(follow?.thing)) next = freeItem(next, finder, e.id, at);
    for (const f of effects ?? []) if (foreign(f.follow?.thing)) next = freeArea(next, finder, e.id, f.id, at);
  }
  return next;
}

/** Chosen items as a design of their own, which begins at 0. `time` is the moment that counts for what goes along with something. */
export function designFrom(p: Project, finder: Finder, ids: ReadonlySet<string>, time: number): ProjectBody | null {
  const mine = entries(p).filter((e) => ids.has(e.id) && e.list !== 'cues');
  if (mine.length === 0) return null;
  const free = untied(p, finder, mine, time);
  const copied = copyItems(free, new Set(mine.map((e) => e.id)));
  const looks = new Set(copied.map((c) => (c.item as Clip).look?.id ?? ''));
  const things = free.things?.filter((t) => copied.some((c) => refersTo(c.item, t.id)));
  let body = opened({ ...empty(p), ...lutsOf(p, looks), ...(things?.length ? { things } : {}) });
  for (const { list, item, offset } of copied) {
    if (list === 'cues') continue;
    const start = roundTime(offset);
    const placed = isMediaList(list) ? { ...item, start } : { ...item, start, end: roundTime(start + (item as Title).end - (item as Title).start) };
    body = { ...body, [list]: [...(body[list] ?? []), structuredClone(placed)] };
  }
  // Pictures that only belong together because they were saved together also stay together later.
  const pictures = mine.filter((e) => isUpper(e.row));
  if (body.clips.length === 0 && pictures.length > 1) {
    const group = newId('g');
    body = mapItems(body, new Set(pictures.map((e) => e.id)), (e) => ({ ...e.item, group }) as Item);
  }
  const { id: _id, version: _version, ...rest } = settle(body);
  return rest;
}

export interface Spot {
  time: number;
  lane?: number;
  /** Where its middle lies in the picture, if that is not where it was saved. */
  at?: { x: number; y: number };
}

/** Puts a design on the timeline, in the size and with the frame rate of the project. */
export function placeDesign(p: Project, kept: ProjectBody, media: MediaOf, { time, lane = 1, at }: Spot, mode: Mode): Added {
  let own = changeFps(refit(opened(kept), p, media, true), p.fps);
  if (at) own = centredOn(own, at, media);
  const all = new Set(entries(own).map((e) => e.id));
  if (kept.fps !== p.fps) {
    own = mapItems(own, all, (e) => {
      const start = onGrid(p, e.start);
      return (isMediaList(e.list) ? { ...e.item, start } : { ...e.item, start, end: Math.max(roundTime(start + frame(p)), onGrid(p, e.end)) }) as Item;
    });
  }
  const copied = copyItems(own, all).map((c) => (c.list === 'clips' ? c : { ...c, lane: c.lane + lane - 1 }));
  return pasteItems(withLuts(p, own.luts), copied, time, mode);
}

// ---- looks -------------------------------------------------------------------------------------------

type Coloured = Pick<Adjustment, 'color' | 'look' | 'effects' | 'keys'>;

/** Colours, look and effects of a clip as they are at a moment of it. What hides or marks something in the picture is not part of its look. */
export function lookFrom(p: Project, item: Item, local: number): ProjectBody | null {
  const { color, look, effects, keys } = item as Coloured;
  const at = (prop: string, rest: number): number => animated(keys, prop, local, rest);
  const grade: Record<string, unknown> = { ...color };
  for (const prop of Object.keys(keys ?? {})) if (prop.startsWith('color:')) grade[prop.slice(6)] = at(prop, 0);
  const general = (effects ?? []).filter((f) => !f.off && !f.follow).map(({ by: _by, ...f }): EffectInstance => ({
    ...f, p: Object.fromEntries(Object.entries(f.p).map(([key, value]) => [key, typeof value === 'number' ? at(`fx:${f.id}:${key}`, value) : value])),
  }));
  if (Object.keys(grade).length === 0 && !look && general.length === 0) return null;
  const made: Adjustment = tidy({
    id: 'look', lane: 1, start: 0, end: 4, color: Object.keys(grade).length > 0 ? grade as Grade : undefined, look: look && { ...look, amount: at('look:amount', look.amount) }, effects: general.length > 0 ? general : undefined,
  });
  return structuredClone({ ...empty(p), ...lutsOf(p, new Set([look?.id ?? ''])), adjustments: [made] });
}

const withoutKeys = (keys: Keyframes | undefined, gone: (prop: string) => boolean): Keyframes | undefined => {
  const left = Object.entries(keys ?? {}).filter(([prop]) => !gone(prop));
  return left.length > 0 ? Object.fromEntries(left) : undefined;
};

/** Gives clips a saved look, or takes it away again. Effects that were there before stay. */
export function withLook(p: Project, saved: Saved | null, ids: ReadonlySet<string>): Project {
  const from = saved?.project.adjustments?.[0];
  return mapItems(withLuts(p, saved?.project.luts), ids, (e) => {
    if (!['clips', 'overlays', 'adjustments'].includes(e.list)) return e.item;
    const item = e.item as Clip;
    const gone = (item.effects ?? []).filter((f) => f.by).map((f) => `fx:${f.id}:`);
    const effects = [...(item.effects ?? []).filter((f) => !f.by), ...(from?.effects ?? []).map((f) => ({ ...structuredClone(f), id: newId('f'), by: saved!.id }))];
    return tidy({
      ...item, color: structuredClone(from?.color), look: structuredClone(from?.look), effects: effects.length > 0 ? effects : undefined,
      keys: withoutKeys(item.keys, (prop) => prop.startsWith('color:') || prop.startsWith('look:') || gone.some((g) => prop.startsWith(g))),
    });
  });
}

/** Whether an item looks exactly like a saved look. */
export function hasLook(item: Item | undefined, saved: Saved): boolean {
  const from = saved.project.adjustments?.[0];
  if (!item || !from) return false;
  const { color, look, effects } = item as Coloured;
  const plain = (list: readonly EffectInstance[] | undefined) => (list ?? []).map((f) => [f.type, f.p, f.area ?? null]);
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  // The clip it was made of has it, too, although its effects were there before.
  const mine = [effects?.filter((f) => f.by === saved.id), effects?.filter((f) => !f.off && !f.follow)];
  return same(color, from.color) && same(look, from.look) && mine.some((list) => same(plain(list), plain(from.effects)));
}

// ---- captions -----------------------------------------------------------------------------------------

export const captionsFrom = (p: Project): ProjectBody | null => (p.captions ? { ...empty(p), captions: { cues: [], style: structuredClone(p.captions.style) } } : null);

/** A saved style for captions, for a picture of this shape. */
export const captionStyle = (p: Project, kept: ProjectBody, media: MediaOf): CaptionStyle => refit(opened(kept), p, media).captions!.style;
