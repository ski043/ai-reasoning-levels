// The address and what it stands for: `/` is the project used last in this browser, or else a blank one, whose start
// screen offers the others; `/?project={id}` is that project, `/?projects` the list of all projects. Everything that
// leads from one project to another goes through here.
import { create } from 'zustand';
import type { ProjectInput } from '@shared/types';
import { player } from '../engine/player';
import { newProject, type NewProjectOptions } from '../edit/ops';
import { api, UNREACHABLE } from '../state/api';
import { findDraft } from '../state/draft';
import { connect, refresh } from '../state/events';
import { stopSaving } from '../state/save';
import { createProject, duplicateProject, openProject } from '../state/session';
import { getProject, unloadProject, useEditor, type EditorState } from '../state/store';
import { stored } from '../ui';
import { leavePlace, movePlace, returnToPlace } from './place';

export type Route = { view: 'home' } | { view: 'project'; id: string } | { view: 'projects' };

export function parseRoute(search: string): Route {
  const query = new URLSearchParams(search), id = query.get('project');
  if (id) return { view: 'project', id };
  return { view: query.has('projects') ? 'projects' : 'home' };
}
export const addressOf = (r: Route): string => (r.view === 'project' ? `/?project=${encodeURIComponent(r.id)}` : r.view === 'projects' ? '/?projects' : '/');

export const useRoute = create<{ route: Route }>()(() => ({ route: { view: 'home' } }));
export const isShowingProjects = (): boolean => useRoute.getState().route.view === 'projects';

const DEFAULT_NAME = 'Untitled';
/** The project used last in this browser: something was done in it, or it was opened on purpose. */
const last = stored<string | null>('last', null);
/** The blank project that `/` made for this browser, as long as nothing was done in it here. */
const own = stored<string | null>('blank', null);

const remember = (id: string): void => { if (id !== own.get()) last.set(id); };
/** Files count as well, although they do not change the project. */
const isUsed = ({ project, history, uploads, media }: EditorState): boolean => history.length > 1 || uploads.length > 0 || Object.values(media).some((m) => m.projectId === project?.id);

// ---------------------------------------------------------------- going somewhere

/** Counts up, so that only the newest wish is carried out to the end. */
let turn = 0;

export function go(route: Route, o: { replace?: boolean } = {}): Promise<void> {
  const from = useRoute.getState().route, stay = addressOf(from) === addressOf(route) || (route.view === 'project' && from.view === 'project' && from.id === own.get());
  history[o.replace || stay ? 'replaceState' : 'pushState']({ over: route.view === 'projects' && from.view === 'project' }, '', addressOf(route));
  return enter(route);
}

async function enter(route: Route): Promise<void> {
  const mine = ++turn;
  useRoute.setState({ route });
  connect();
  if (route.view === 'projects') {
    player.pause();
    // The question before a project is deleted names its exports. Without an open project nobody has loaded them yet.
    if (!useEditor.getState().mediaLoaded) void refresh().catch(() => { /* the next connection tries again */ });
    return;
  }
  const home = route.view === 'home' || (route.id === own.get() && await isCleared(route.id));
  if (mine === turn) await (home ? goHome(mine) : show(route.id, mine));
}
/** The server clears a blank project away after a day. */
const isCleared = (id: string): Promise<boolean> => api.overview().then((list) => !list.some((p) => p.id === id), () => false);

async function show(id: string, mine: number): Promise<void> {
  // It may have been opened under the list of projects, which does not count as using it.
  if (getProject()?.id === id) { remember(id); return; }
  player.pause();
  leavePlace();
  await openProject(id);
  if (mine !== turn || useEditor.getState().status !== 'ready') return;
  returnToPlace();
}

async function goHome(mine: number): Promise<void> {
  useEditor.setState({ status: 'loading', error: null });
  try {
    const id = last.get(), list = await api.overview().catch(() => null);
    if (id && (!list || list.some((p) => p.id === id) || await findDraft(id).catch(() => null))) { await showHome(id, mine); return; }
    if (!list) throw new Error(UNREACHABLE);
    if (mine !== turn) return;
    await showHome(list.find((p) => p.blank && p.id === own.get())?.id ?? await makeBlank(), mine);
  } catch (e) { if (mine === turn) unloadProject((e as Error).message); }
}
async function showHome(id: string, mine: number): Promise<void> {
  if (mine !== turn) return;
  const route: Route = { view: 'project', id };
  useRoute.setState({ route });
  history.replaceState(null, '', addressOf(route));
  await show(id, mine);
}

/** Never one that is there already: it may be another person's, and two people would be in the same project. */
async function makeBlank(): Promise<string> {
  const { id } = await api.createProject({ ...newProject({ name: DEFAULT_NAME }), blank: true });
  own.set(id);
  return id;
}
/** The open blank project was cleared away while the computer slept. `own` stays until there is a new one: this page may end before that. */
function replaceBlank(): void {
  stopSaving();
  unloadProject();
  if (!isShowingProjects()) void goHome(++turn);
}

/** Makes a project and opens it. Rejects with an ApiError. */
export async function startProject(o: NewProjectOptions): Promise<void> {
  await go({ view: 'project', id: (await createProject({ ...o, name: o.name?.trim() || DEFAULT_NAME })).id });
}
/** The same for a project that has content already. */
export async function startProjectWith(content: ProjectInput): Promise<void> {
  await go({ view: 'project', id: (await api.createProject(content)).id });
}
export async function openCopy(id: string): Promise<void> {
  await go({ view: 'project', id: (await duplicateProject(id)).id });
}

export const showProjects = (): void => { void go({ view: 'projects' }); };
/** From the list of projects back to the editor. If none is open yet, it is the same as `/`. */
export function closeProjects(): void {
  const open = getProject();
  if (!open) { useRoute.setState({ route: { view: 'home' } }); void goHome(++turn); }
  else if ((history.state as { over?: boolean } | null)?.over) history.back();
  else void go({ view: 'project', id: open.id }, { replace: true });
}

/** Tries again after an error. */
export const tryAgain = (): void => { void enter(parseRoute(location.search)); };

let started = false;
/** Called once when the page is there; React may ask twice. */
export function start(): void {
  if (started) return;
  started = true;
  window.addEventListener('popstate', tryAgain);
  useEditor.subscribe((s, before) => {
    const id = s.project?.id;
    if (!id || s.status !== 'ready') return;
    if (id === own.get()) {
      if (isUsed(s)) { own.set(null); last.set(id); } else if (s.save.conflict === 'deleted') { replaceBlank(); return; }
    }
    if (id === before.project?.id && before.status === 'ready') return;
    // The open project got another id: a conflict was settled by keeping a copy.
    const { route } = useRoute.getState();
    if (route.view !== 'projects') remember(id);
    if (route.view !== 'project' || route.id === id) return;
    movePlace(id);
    useRoute.setState({ route: { view: 'project', id } });
    history.replaceState(history.state, '', addressOf({ view: 'project', id }));
  });
  tryAgain();
}
