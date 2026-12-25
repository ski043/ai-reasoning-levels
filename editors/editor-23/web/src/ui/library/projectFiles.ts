// Which files belong to the open video. An import is noted in project.library (a filter for
// the library, never an undo step); whatever the video uses belongs to it anyway.
import { useEditor } from '../../state/store.ts';
import { filesOf } from '../../../../shared/audio/items.ts';
import type { ProjectData } from '../../../../shared/types.ts';
import { loadPref, savePref } from '../prefs.ts';

/** every file the video would miss if it were deleted */
export function usedMediaIds(p: ProjectData): Set<string> {
  const out = new Set<string>();
  for (const c of [...p.clips, ...(p.overlays ?? []), ...p.audio]) for (const id of filesOf(c)) out.add(id);
  if (p.watermark) out.add(p.watermark.mediaId);
  return out;
}

export function videoMediaIds(p: ProjectData): Set<string> {
  return new Set([...(p.library ?? []), ...usedMediaIds(p)]);
}

/** imports that finished after their project was closed; noted when it is opened again */
const waiting = () => loadPref<Record<string, string[]>>('libraryWaiting', {});

export function addToLibrary(projectId: string | undefined, ids: string[]): void {
  if (!projectId || !ids.length) return;
  const { project, applyQuietly } = useEditor.getState();
  if (project?.id !== projectId) {
    const all = waiting();
    all[projectId] = [...new Set([...(all[projectId] ?? []), ...ids])];
    savePref('libraryWaiting', all);
    return;
  }
  const missing = [...new Set(ids)].filter((id) => !project.library?.includes(id));
  if (!missing.length) return;
  applyQuietly((d) => void (d.library = [...(d.library ?? []), ...missing.filter((id) => !d.library?.includes(id))]));
}

export function removeFromLibrary(ids: string[]): void {
  const { project, applyQuietly } = useEditor.getState();
  if (!project?.library?.some((id) => ids.includes(id))) return;
  applyQuietly((d) => void (d.library = d.library?.filter((id) => !ids.includes(id))));
}

useEditor.subscribe((s, before) => {
  const id = s.project?.id;
  if (!id || s.loading || (id === before.project?.id && !before.loading)) return;
  const all = waiting();
  const ids = all[id];
  if (!ids) return;
  delete all[id];
  savePref('libraryWaiting', all);
  queueMicrotask(() => addToLibrary(id, ids.filter((m) => useEditor.getState().media[m])));
});
