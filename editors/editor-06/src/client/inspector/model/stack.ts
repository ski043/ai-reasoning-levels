// The effect stack of the selected items. Several items are changed together as long as they carry the same effects in
// the same order; each keeps its own ids.
import type { AnyItem, Clip, Effect, Project } from '@shared/types';
import { newId, setProps } from '../../edit/ops';
import { stored } from '../../ui';

export const effectsOf = (item: AnyItem): Effect[] => (item as Clip).effects ?? NONE;
const NONE: Effect[] = [];
/** The kinds of effects in order: what has to be equal to change stacks together. */
export const kindsOf = (item: AnyItem): string => effectsOf(item).map((e) => e.type).join();

export const editStack = (p: Project, ids: readonly string[], change: (list: Effect[]) => Effect[]): Project =>
  setProps(p, ids, (item) => { const next = change(effectsOf(item)); return { effects: next.length ? next : undefined }; }, { kinds: ['clip', 'overlay'] });

export const changeAt = (at: number, patch: (e: Effect) => Effect) => (list: Effect[]): Effect[] => list.map((e, i) => (i === at ? patch(e) : e));
export const removeAt = (at: number) => (list: Effect[]): Effect[] => list.filter((_, i) => i !== at);
export const moveTo = (from: number, to: number) => (list: Effect[]): Effect[] => {
  const next = [...list], [e] = next.splice(from, 1);
  if (e) next.splice(to, 0, e);
  return next;
};

/** Stacks people saved, in this browser. */
interface SavedStack { id: string; name: string; effects: Omit<Effect, 'id'>[] }
export const savedStacks = stored<SavedStack[]>('effectPresets', []);

export const saveStack = (name: string, effects: Effect[]): void =>
  savedStacks.set((list) => [...list.filter((s) => s.name !== name), { id: newId(), name, effects: effects.map(({ id: _, ...e }) => e) }].sort((a, b) => a.name.localeCompare(b.name)));
export const fresh = (effects: Omit<Effect, 'id'>[]): Effect[] => effects.map((e) => ({ ...e, id: newId() }));
