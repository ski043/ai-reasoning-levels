import { animated } from '../../../shared/timeline/ease.ts';
import type { EaseId, EffectInstance, Keyframe, Keyframes } from '../../../shared/model/types.ts';
import { cursor } from '../engine/index.ts';
import { frame, mapItems, tidy, type Entry, type Item } from '../edit/model.ts';
import { doc, edit } from './editor.ts';
import { patchSelected, selectedEntries, type Lists } from './live.ts';

/** Keyframes: values that change over the time of an item. */

type Keyed = Item & { keys?: Keyframes };

const near = (): number => frame(doc()) * 0.6;
export const localTime = (e: Entry, time = cursor.value): number => Math.min(Math.max(0, time - e.start), e.end - e.start);

type Loose = Record<string, unknown>;
const isEmpty = (o: Loose): boolean => Object.values(o).every((v) => v === undefined);

/** Parts of an item that a name like `color:exposure` leads into. An area of an adjustment is a mask, too. */
const partOf = (item: Loose, name: string): string => (name === 'mask' && item.region ? 'region' : name);

/** The value a property has without keyframes. */
export function restOf(item: Item, prop: string): number | undefined {
  const [head, key, param] = prop.split(':');
  const all = item as unknown as Loose;
  const found = key === undefined ? all[prop]
    : head === 'fx' ? (all.effects as EffectInstance[] | undefined)?.find((f) => f.id === key)?.p[param]
      : (all[partOf(all, head)] as Loose | undefined)?.[key];
  return typeof found === 'number' ? found : undefined;
}

export function withRest<T extends Item>(item: Item, prop: string, value: number): T {
  const [head, key, param] = prop.split(':');
  const all = item as unknown as Loose;
  if (key === undefined) return { ...item, [prop]: value } as unknown as T;
  if (head === 'fx') return { ...item, effects: (all.effects as EffectInstance[] | undefined)?.map((f) => (f.id === key ? { ...f, p: { ...f.p, [param]: value } } : f)) } as unknown as T;
  const name = partOf(all, head);
  // How something is kept in its place, or shown larger, means nothing for items that do not do that.
  if ((name === 'hold' || name === 'zoom') && !all[name]) return item as T;
  const part = { ...(name === 'crop' ? { l: 0, t: 0, r: 0, b: 0 } : {}), ...(all[name] as Loose | undefined), [key]: value } as Loose;
  // Corrections rest at zero and are left out then.
  if (head === 'color' && Math.abs(value) < 1e-6) part[key] = undefined;
  return tidy({ ...item, [name]: head === 'color' && isEmpty(part) ? undefined : tidy(part) }) as unknown as T;
}

/** Value of a property at the playhead. */
export function valueAt(e: Entry, prop: string, fallback: number, time?: number): number {
  return animated((e.item as Keyed).keys, prop, localTime(e, time), restOf(e.item, prop) ?? fallback);
}

const put = (frames: readonly Keyframe[], t: number, v: number): Keyframe[] => {
  const at = frames.findIndex((k) => Math.abs(k.t - t) < near());
  if (at >= 0) return frames.map((k, i) => (i === at ? { ...k, v } : k));
  const before = frames.filter((k) => k.t < t).at(-1) ?? frames[0];
  return [...frames, { t: Math.round(t * 1e4) / 1e4, v, ...(before?.e ? { e: before.e } : {}) }].sort((a, b) => a.t - b.t);
};

/** Sets a property. If it has keyframes, the one at the playhead is set (or made) instead. */
export function withValue<T extends Item>(e: Entry, prop: string, value: number, time?: number): T {
  const item = e.item as Keyed;
  const frames = item.keys?.[prop];
  if (!frames || frames.length === 0) return withRest<T>(item, prop, value);
  return { ...item, keys: { ...item.keys, [prop]: put(frames, localTime(e, time), value) } } as unknown as T;
}

export function setValue(label: string, prop: string, lists: Lists, value: number): void {
  const time = cursor.value;
  patchSelected(label, prop, lists, (_item, e) => withValue(e, prop, value, time));
}

export const framesOf = (e: Entry | undefined, props: readonly string[]): Keyframe[] => {
  const all = props.flatMap((p) => (e?.item as Keyed | undefined)?.keys?.[p] ?? []);
  return all.filter((k, i) => all.findIndex((o) => Math.abs(o.t - k.t) < 1e-3) === i).sort((a, b) => a.t - b.t);
};

/** Adds or removes the keyframe at the playhead, for one or several properties that belong together. */
export function toggleKey(props: readonly string[], fallback: readonly number[], lists: Lists): void {
  const chosen = selectedEntries(lists);
  if (chosen.length === 0) return;
  const here = framesOf(chosen[0], props).some((k) => Math.abs(k.t - localTime(chosen[0])) < near());
  edit(here ? 'Remove keyframe' : 'Add keyframe', (p) => mapItems(p, new Set(chosen.map((e) => e.id)), (e) => {
    let item = e.item as Keyed;
    const keys: Keyframes = { ...item.keys };
    const t = localTime(e);
    props.forEach((prop, i) => {
      const value = valueAt(e, prop, fallback[i]);
      if (here) {
        const left = (keys[prop] ?? []).filter((k) => Math.abs(k.t - t) >= near());
        if (left.length > 0) keys[prop] = left;
        else { delete keys[prop]; item = withRest<Keyed>(item, prop, value); }
      } else keys[prop] = put(keys[prop] ?? [], t, value);
    });
    return tidy({ ...item, keys: Object.keys(keys).length > 0 ? keys : undefined }) as unknown as Item;
  }));
}

export function easeKeys(id: string, props: readonly string[], ease: EaseId): void {
  edit('Change movement', (p) => mapItems(p, new Set([id]), (e) => {
    const item = e.item as Keyed;
    const keys = { ...item.keys };
    for (const prop of props) if (keys[prop]) keys[prop] = keys[prop].map((k) => ({ ...k, e: ease }));
    return { ...item, keys } as Item;
  }));
}

export function clearKeys(props: readonly string[], lists: Lists): void {
  const chosen = selectedEntries(lists);
  edit('Remove keyframes', (p) => mapItems(p, new Set(chosen.map((e) => e.id)), (e) => {
    let item = e.item as Keyed;
    const keys = { ...item.keys };
    for (const prop of props) if (keys[prop]) { item = withRest<Keyed>(item, prop, valueAt(e, prop, 0)); delete keys[prop]; }
    return tidy({ ...item, keys: Object.keys(keys).length > 0 ? keys : undefined }) as Item;
  }));
}
