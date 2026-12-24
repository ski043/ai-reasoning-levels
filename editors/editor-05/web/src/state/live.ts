import type { Project } from '../../../shared/model/types.ts';
import { entryOf, mapItems, type Entry, type Item, type ListName } from '../edit/model.ts';
import { beginDrag, doc, drag, edit, endDrag, isDragging, store } from './editor.ts';

/**
 * Changes from sliders and other controls. While the mouse button is down,
 * everything belongs to one undo step; otherwise quick repeats are combined.
 */

let down = false;
let active = false;
let name = '';

const finish = (): void => {
  down = false;
  if (!active) return;
  active = false;
  endDrag(name);
};
window.addEventListener('pointerdown', () => { down = true; }, true);
// The last value of a slider arrives just before the button is released.
window.addEventListener('pointerup', finish);
window.addEventListener('pointercancel', finish);
window.addEventListener('blur', finish);

export function live(label: string, key: string, change: (p: Project) => Project): void {
  if (!down || (isDragging() && !active)) {
    edit(label, change, { key });
    return;
  }
  if (!active) { beginDrag(); active = true; }
  name = label;
  drag(change);
}

export type Lists = readonly ListName[];

export const selectedEntries = (lists?: Lists, p: Project = doc(), selection = store.get().selection): Entry[] =>
  [...selection].map((id) => entryOf(p, id)).filter((e): e is Entry => !!e && (!lists || lists.includes(e.list)));

/** Changes every selected item of these kinds. */
export function patchSelected<T extends Item>(label: string, key: string, lists: Lists, change: (item: T, entry: Entry) => T): void {
  const ids = new Set(selectedEntries(lists).map((e) => e.id));
  if (ids.size === 0) return;
  live(label, `${key}:${[...ids].join()}`, (p) => mapItems(p, ids, (e) => change(e.item as T, e)));
}
