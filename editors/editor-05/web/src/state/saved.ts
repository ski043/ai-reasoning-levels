import type { ProjectBody, Saved, SavedKind, Title } from '../../../shared/model/types.ts';
import { mediaOf as filesOf } from '../../../shared/model/schema.ts';
import { finderOf } from '../engine/finder.ts';
import { cursor } from '../engine/index.ts';
import type { Added } from '../edit/ops.ts';
import { captionsFrom, captionStyle, designFrom, lookFrom, placeDesign, withLook } from '../edit/saved.ts';
import { api } from '../lib/api.ts';
import { targets } from './actions.ts';
import { doc, edit, mediaOf, mode, openDialog, select, store, toast, type PanelId } from './editor.ts';
import { localTime } from './keys.ts';
import { addMedia } from './library.ts';

/** Designs, looks and caption styles that people keep for all of their projects. The server has them. */

const say = (error: unknown): void => toast((error as Error).message, 'bad');

export async function loadSaved(): Promise<void> {
  const saved = await api.saved();
  // Somebody may have imported a file in another window and put it into a design.
  if (saved.some((s) => [...filesOf(s.project)].some((id) => !mediaOf(id)))) for (const item of await api.media()) if (!mediaOf(item.id)) addMedia(item);
  store.set((s) => (JSON.stringify(s.saved) === JSON.stringify(saved) ? {} : { saved }));
}

const PLACES: Record<SavedKind, { panel: PanelId; text: string }> = {
  design: { panel: 'text', text: 'It will be under “Text” in every project, ready to click or drag.' },
  caption: { panel: 'captions', text: 'It will be with the caption styles in every project.' },
  look: { panel: 'looks', text: 'Its colours, look and effects will be under “Looks” in every project.' },
};

function keep(kind: SavedKind, title: string, name: string, project: ProjectBody): void {
  openDialog({
    kind: 'name', title, text: PLACES[kind].text, value: name, action: 'Save',
    run: (chosen) => void api.save({ kind, name: chosen, project }).then((made) => {
      store.set((s) => ({ saved: [...s.saved, made], panel: PLACES[kind].panel, panelOpen: true }));
      toast(`“${made.name}” is saved for all projects`, 'good');
    }, say),
  });
}

const firstLine = (text: string): string => text.trim().split('\n')[0].slice(0, 60);

export function saveDesign(): void {
  const { selection } = store.get();
  const project = designFrom(doc(), finderOf(), selection, cursor.value);
  if (!project) { toast('Select the titles, shapes, clips or sounds that belong to the design first.'); return; }
  const title = project.titles.reduce<Title | null>((big, t) => (big && big.size >= t.size ? big : t), null);
  const file = [...filesOf(project)][0];
  keep('design', 'Save as your own design', (title && firstLine(title.text)) || mediaOf(file ?? '')?.name.replace(/\.[a-z0-9]{1,5}$/i, '') || 'My design', project);
}

export function saveLook(): void {
  const e = targets()[0];
  if (!e) return;
  const project = lookFrom(doc(), e.item, localTime(e));
  if (!project) { toast('This clip has no colours, look or effects yet.'); return; }
  keep('look', 'Save as your own look', 'My look', project);
}

export function saveCaptionStyle(): void {
  const project = captionsFrom(doc());
  if (project) keep('caption', 'Save as your own caption style', 'My captions', project);
}

export function renameSaved(saved: Saved): void {
  openDialog({
    kind: 'name', title: 'Rename', text: '', value: saved.name, action: 'Rename',
    run: (name) => void api.renameSaved(saved.id, name).then((next) => store.set((s) => ({ saved: s.saved.map((x) => (x.id === next.id ? next : x)) })), say),
  });
}

export function deleteSaved(saved: Saved): void {
  openDialog({
    kind: 'confirm', title: `Delete “${saved.name}”?`, text: 'It disappears for all projects. Where it is already used, nothing changes.', action: 'Delete', danger: true,
    run: () => void api.deleteSaved(saved.id).then(() => store.set((s) => ({ saved: s.saved.filter((x) => x.id !== saved.id) })), say),
  });
}

// ---- using them --------------------------------------------------------------------------------------

/** Adds a design at the playhead, or with its middle where it was dropped in the picture. */
export function useDesign(saved: Saved, at?: { x: number; y: number }): void {
  let made: Added = { project: doc(), ids: [] };
  if (edit(`Add “${saved.name}”`, (p) => (made = placeDesign(p, saved.project, mediaOf, { time: cursor.value, at }, mode())).project)) select(made.ids);
}

export function useLook(saved: Saved | null, to = targets()): void {
  if (to.length === 0) { toast('Select a clip first, or move the playhead onto one.'); return; }
  edit(saved ? 'Apply look' : 'Remove look', (p) => withLook(p, saved, new Set(to.map((e) => e.id))));
}

export const useCaptionStyle = (saved: Saved): boolean => edit('Caption style', (p) => (p.captions ? { ...p, captions: { ...p.captions, style: captionStyle(p, saved.project, mediaOf) } } : p));
