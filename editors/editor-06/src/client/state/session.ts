// Opening, making, closing and deleting projects.
import type { Project } from '@shared/types';
import { newProject, type NewProjectOptions } from '../edit/ops';
import { api, ApiError, messageOf } from './api';
import { findDraft, forgetDraft } from './draft';
import { connect, refresh } from './events';
import { flushSave, isSuperseded, showDraft, showProject, stopSaving } from './save';
import { getProject, unloadProject, useEditor } from './store';

/** Counts up, so that the answer for a project nobody waits for any more is dropped. */
let turn = 0;

/**
 * Opens a project; `status` and `error` in the store tell how it goes. Work that did not reach the server last time
 * comes back by itself. Never rejects.
 */
export async function openProject(id: string): Promise<void> {
  const mine = ++turn;
  if (getProject()) await leave();
  if (mine !== turn) return;
  useEditor.setState({ status: 'loading', error: null });
  connect();
  // The list first: a project must not look as if its files were missing.
  const [lists, answer, draft] = await Promise.all([
    refresh().then(() => null, (e: unknown) => e),
    api.getProject(id).catch((e: unknown) => e),
    findDraft(id).catch(() => null),
  ]);
  let found = draft;
  if (!(answer instanceof Error)) {
    while (found && await isSuperseded(answer as Project, found)) { forgetDraft(found); found = await findDraft(id); }
  }
  if (mine !== turn) return;
  const gone = answer instanceof ApiError && answer.status === 404;
  if (!(answer instanceof Error)) {
    if (lists) unloadProject(messageOf(lists)); else showProject(answer as Project, found);
  } else if (found) showDraft(found, gone ? 'deleted' : 'offline');
  else unloadProject(messageOf(answer));
}

/** Saves what is left and forgets the project here. Without a connection the work stays on this computer. */
async function leave(): Promise<void> {
  await Promise.race([flushSave().catch(() => { /* kept as a draft */ }), new Promise((resolve) => setTimeout(resolve, 2000))]);
  stopSaving();
  unloadProject();
}
/** Closes the open project, after saving it. */
export async function closeProject(): Promise<void> {
  turn++;
  if (getProject()) await leave(); else unloadProject();
}

/** Makes a project on the server. It is not opened. Rejects with an ApiError. */
export const createProject = (o: NewProjectOptions = {}): Promise<Project> => api.createProject(newProject(o));

/** A copy with the same files. It is not opened. */
export async function duplicateProject(id: string): Promise<Project> {
  if (getProject()?.id === id) await flushSave();
  const { id: _id, version: _version, blank: _blank, ...content } = await api.getProject(id);
  return api.createProject({ ...content, name: `${content.name || 'Untitled'} copy` });
}

/** Deletes a project, with work of it that is only on this computer. The server can bring it back for 24 hours. */
export async function deleteProject(id: string): Promise<void> {
  await api.deleteProject(id);
  if (getProject()?.id === id) { turn++; stopSaving(); unloadProject(); }
  for (let found = await findDraft(id); found; found = await findDraft(id)) forgetDraft(found);
}
