// What can be done with "My templates": saving what is selected, renaming, replacing the content, deleting.
import { create } from 'zustand';
import { editCtx, getMedia, getProject, notify, useEditor } from '../../state/store';
import { toast } from '../../ui';
import { keepTemplate, templateOf, templates, type Template } from '../catalogue/templates';

/** The template whose name is being written. */
export const useNaming = create<{ id: string | null }>()(() => ({ id: null }));
export const nameTemplate = (id: string | null): void => useNaming.setState({ id });

const selected = (): Template | null => { const p = getProject(); return p && templateOf(p, editCtx(), [...useEditor.getState().selection.ids], getMedia); };
function keep(t: Template): boolean {
  if (keepTemplate(t)) return true;
  notify({ kind: 'error', key: 'templates', text: 'This browser has no room left for another template. Delete one that you do not need any more.' });
  return false;
}

/** Keeps the selected items as a new template. Its name can be written right away. */
export function saveSelection(): void {
  const t = selected();
  if (t && keep(t)) nameTemplate(t.id);
}

/** Puts the selected items in the place of what is in a template. */
export function replaceContent(before: Template): void {
  const t = selected();
  if (!t || !keep({ ...t, id: before.id, name: before.name, version: before.version + 1 })) return;
  toast({ id: `template-${t.id}`, title: `Changed template ${before.name}`, action: { label: 'Undo', onClick: () => { keep({ ...before, version: before.version + 2 }); } } });
}

export function renameTemplate(id: string, name: string): void {
  if (name.trim()) templates.set((list) => list.map((t) => (t.id === id ? { ...t, name: name.trim() } : t)));
}

export function deleteTemplate(id: string): void {
  const before = templates.get(), at = before.findIndex((t) => t.id === id), gone = before[at];
  if (!gone) return;
  templates.set(before.filter((t) => t !== gone));
  toast({ id: `template-${id}`, title: `Deleted template ${gone.name}`, action: { label: 'Undo', onClick: () => templates.set((now) => (now.some((t) => t.id === id) ? now : [...now.slice(0, at), gone, ...now.slice(at)])) } });
}
