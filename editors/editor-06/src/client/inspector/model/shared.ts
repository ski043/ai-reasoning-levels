// Reading one value from everything that is selected, and changing it for all of it in one undo step.
import { createContext, useContext, useMemo } from 'react';
import type { AnyItem, Project } from '@shared/types';
import { findItem, setProps, type Ctx, type Edit, type ItemPatch } from '../../edit/ops';
import { captionsFitted } from '../../library/captions/state';
import { begin, cancel, commit, end, update, useEditor } from '../../state/store';
import type { Gesture } from '../../ui';
import { anchored } from './titles';

export interface Scope {
  /** The selected items a section is about. */
  ids: readonly string[];
  /** Those that a new look goes to. More than `ids` when all captions change together. */
  style: readonly string[];
}
export const ScopeContext = createContext<Scope>({ ids: [], style: [] });
export const useScope = (): Scope => useContext(ScopeContext);

/** Several items with different values. */
export const MIXED = Symbol('mixed');
export type Shared<T> = T | typeof MIXED;
/** Controls show null as "several values". */
export const orNull = <T>(v: Shared<T>): T | null => (v === MIXED ? null : (v as T));

const same = (a: unknown, b: unknown) => Object.is(a, b) || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));

export function sharedValue<T>(p: Project | null, ids: readonly string[], read: (item: AnyItem) => T): Shared<T> {
  let first: T | undefined, any = false;
  for (const id of ids) {
    const x = p && findItem(p, id);
    if (!x) continue;
    const v = read(x.item);
    if (!any) { first = v; any = true; } else if (!same(first, v)) return MIXED;
  }
  return any ? (first as T) : MIXED;
}
/** The project as it was before something was only tried out, such as a font under the pointer. Controls show this one. */
export const steady = (s: { project: Project | null; gesture: { start: Project; temporary?: boolean } | null }): Project | null => (s.gesture?.temporary ? s.gesture.start : s.project);
/** The value all items of the section share. `read` returns plain values or objects as they are in the project. */
export function useShared<T>(read: (item: AnyItem) => T): Shared<T> {
  const { ids } = useScope();
  return useEditor((s) => sharedValue(steady(s), ids, read));
}

/** Connects a control to the project: one drag, one typed value or one click is one undo step. */
export function gesture<T>(label: string, change: (p: Project, value: T, ctx: Ctx) => Project | Edit): Required<Gesture<T>> {
  return {
    onStart: () => begin(label),
    onChange: (v) => {
      if (useEditor.getState().gesture) update((p, ctx) => change(p, v, ctx));
      else commit(label, (p, ctx) => change(p, v, ctx));
    },
    onEnd: end,
    onCancel: cancel,
  };
}

/** One value inside an item: how to read it, how to write it, and what it is when nobody has changed it. */
export interface Lens<T> {
  initial: T;
  get(item: AnyItem): T;
  /** The changed properties of the item. */
  set(item: AnyItem, value: T): ItemPatch;
}
type Loose = Record<string, unknown>;
const read = (item: AnyItem, key: string) => (item as unknown as Loose)[key];

/** A property of the item. `keep`: it always has to be there, so its default is written down too. */
export const prop = <T>(key: keyof ItemPatch, initial: T, o: { keep?: boolean } = {}): Lens<T> => ({
  initial,
  get: (it) => (read(it, key) as T | undefined) ?? initial,
  set: (_, v) => ({ [key]: !o.keep && same(v, initial) ? undefined : v }),
});

/** A field of a property that only lists what was changed, such as `color.exposure`. */
export const field = <T>(key: keyof ItemPatch, name: string, initial: T): Lens<T> => ({
  initial,
  get: (it) => ((read(it, key) as Loose | undefined)?.[name] as T | undefined) ?? initial,
  set: (it, v) => {
    const { [name]: _, ...rest } = (read(it, key) as Loose | undefined) ?? {};
    const next = same(v, initial) ? rest : { ...rest, [name]: v };
    return { [key]: Object.keys(next).length ? next : undefined };
  },
});

/** A field of a property that is complete or missing, such as `shadow.blur`. `whole` is what it starts with. */
export const inside = <W extends object, K extends keyof W>(key: keyof ItemPatch, whole: W, name: K, fallback?: W[K]): Lens<NonNullable<W[K]>> => {
  const initial = (whole[name] ?? fallback) as NonNullable<W[K]>;
  return {
    initial,
    get: (it) => ((read(it, key) as W | undefined)?.[name] ?? initial) as NonNullable<W[K]>,
    set: (it, v) => ({ [key]: { ...whole, ...(read(it, key) as W | undefined), [name]: v } }),
  };
};

export const applyLens = <T>(p: Project, ids: readonly string[], lens: Lens<T>, value: T): Project =>
  captionsFitted(setProps(p, ids, (item, kind) => { const patch = lens.set(item, value); return kind === 'title' ? anchored(p, item, patch) : patch; }), p);

interface Bound<T> extends Required<Gesture<T>> {
  /** null: several values. */
  value: T | null;
  /** Differs from the default in at least one item. */
  changed: boolean;
  reset(): void;
  /** A change that is complete at once. */
  put(value: T): void;
}

/** Everything a control needs for one value. `what` names it in the undo list: "scale". */
export function useLens<T>(lens: Lens<T>, what: string): Bound<T> {
  const { style } = useScope();
  const value = useShared(lens.get);
  return useMemo(() => {
    const label = `Change ${what}`, g = gesture<T>(label, (p, v) => applyLens(p, style, lens, v));
    return {
      ...g, value: orNull(value), changed: value === MIXED || !same(value, lens.initial),
      reset: () => { commit(`Reset ${what}`, (p) => applyLens(p, style, lens, lens.initial)); },
      put: (v) => { commit(label, (p) => applyLens(p, style, lens, v)); },
    };
  }, [value, style, lens, what]);
}

/** Whether any of these values was changed in any item, and how to bring all of them back. */
export function useLensGroup(lenses: readonly Lens<unknown>[], what: string): { changed: boolean; reset(): void } {
  const { ids, style } = useScope();
  const list = lenses;
  const changed = useEditor((s) => list.some((l) => ids.some((id) => { const p = steady(s), x = p && findItem(p, id); return !!x && !same(l.get(x.item), l.initial); })));
  return { changed, reset: () => { commit(`Reset ${what}`, (p) => list.reduce((q, l) => applyLens(q, style, l, l.initial), p)); } };
}
