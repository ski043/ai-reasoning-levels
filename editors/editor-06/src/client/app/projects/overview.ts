// The list of projects, always up to date, and what can be done with projects that are not open.
import { useEffect, useState } from 'react';
import { setProject } from '../../edit/ops';
import { api, messageOf, type ProjectSummary } from '../../state/api';
import { onProjectNews } from '../../state/events';
import { deleteProject } from '../../state/session';
import { commit, getProject, notify } from '../../state/store';
import { missingText } from '../versions/gone';
import { plural } from '../words';

export interface Overview { projects: ProjectSummary[] | null; error: string | null }

/** All projects except those that the editor made by itself and nobody has touched yet: they are none to anybody. */
export const loadOverview = async (): Promise<ProjectSummary[]> => (await api.overview()).filter((p) => !p.blank);

/** Kept between visits, so the list stands there at once. */
let latest: ProjectSummary[] | null = null;

export function useOverview(): Overview {
  const [state, setState] = useState<Overview>({ projects: latest, error: null });
  useEffect(() => {
    let current = true, timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => loadOverview().then(
      (projects) => { latest = projects; if (current) setState({ projects, error: null }); },
      (e: unknown) => { if (current) setState((s) => ({ ...s, error: messageOf(e) })); },
    );
    void load();
    const stop = onProjectNews(() => { clearTimeout(timer); timer = setTimeout(load, 120); });
    return () => { current = false; clearTimeout(timer); stop(); };
  }, []);
  return state;
}

export type Sort = 'changed' | 'made' | 'name' | 'length';
export const SORTS: { value: Sort; label: string }[] = [
  { value: 'changed', label: 'Last changed' }, { value: 'made', label: 'Newest first' }, { value: 'name', label: 'Name' }, { value: 'length', label: 'Longest first' },
];
const ORDER: Record<Sort, (a: ProjectSummary, b: ProjectSummary) => number> = {
  changed: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
  made: (a, b) => b.createdAt.localeCompare(a.createdAt),
  name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
  length: (a, b) => b.duration - a.duration,
};
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** All words of the search are in the name. */
export const fits = (name: string, query: string): boolean => plain(query).split(/\s+/).filter(Boolean).every((w) => plain(name || 'Untitled').includes(w));
export const arrange = (list: ProjectSummary[], query: string, sort: Sort): ProjectSummary[] => list.filter((p) => fits(p.name, query)).sort(ORDER[sort]);

const problem = (what: string) => (e: unknown) => { notify({ kind: 'error', text: `${what} ${messageOf(e)}` }); };

export async function renameProject(id: string, name: string): Promise<void> {
  const wanted = name.trim();
  if (!wanted) return;
  if (getProject()?.id === id) { commit('Rename project', (p) => setProject(p, { name: wanted })); return; }
  try {
    const p = await api.getProject(id);
    if (p.name !== wanted) await api.saveProject(id, { ...p, name: wanted });
  } catch (e) { problem('The project was not renamed.')(e); }
}

/** Deletes a project; for a while the message offers to bring it back with everything that belongs to it. */
export async function removeProject(p: ProjectSummary): Promise<boolean> {
  try { await deleteProject(p.id); } catch (e) { problem('The project was not deleted.')(e); return false; }
  notify({
    kind: 'info', key: 'project-deleted', text: `Deleted ${p.name || 'Untitled'}`,
    action: { label: 'Undo', run: () => { void undoRemoval(p); } },
  });
  return true;
}

async function undoRemoval(p: ProjectSummary): Promise<void> {
  try {
    const { leftOut } = await api.restoreProject(p.id);
    if (leftOut) notify({ kind: 'info', text: `${p.name || 'Untitled'} is back. ${missingText(leftOut)}` });
  } catch (e) { problem('The project could not be brought back.')(e); }
}

export const describe = (p: ProjectSummary): string => (p.clipCount || p.duration ? plural(p.clipCount, 'clip') : 'Empty');
