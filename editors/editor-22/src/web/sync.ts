// Keeps the editor and the server in step: loading projects, saving by itself,
// keeping a local copy of unsaved work, and live updates from the server.
import { freeze } from 'immer';
import { api, ApiError, clientId, connectEvents } from './api.ts';
import { get, openData, set, toast, useStore } from './store.ts';
import type { MediaItem, Project, ProjectData } from '../shared/model.ts';

const LAST_KEY = 'cutwright:last-project';
const draftKey = (id: string) => `cutwright:draft:${id}`;
const sentKey = (id: string) => `cutwright:sent:${id}`;

interface Draft {
  version: number;
  data: ProjectData;
  at: number;
}

export function lastProjectId(): string | null {
  return localStorage.getItem(LAST_KEY);
}

const same = (a: unknown, b: unknown) => stable(a) === stable(b);

/** JSON with sorted keys, so objects compare by content. */
function stable(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  return `{${Object.keys(v as object)
    .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
    .join(',')}}`;
}

function dataOf(p: Project): ProjectData {
  const { id: _id, version: _v, ...data } = p;
  return data;
}

// ---------------------------------------------------------------- local copy

function writeDraft(): void {
  const s = get();
  if (!s.projectId || !s.data || s.revision === s.savedRevision) return;
  const draft: Draft = { version: s.version, data: s.data, at: Date.now() };
  try {
    localStorage.setItem(draftKey(s.projectId), JSON.stringify(draft));
  } catch {
    // Storage full or blocked; the server copy is still being saved.
  }
}

function readDraft(id: string): Draft | null {
  try {
    return JSON.parse(localStorage.getItem(draftKey(id)) ?? 'null') as Draft | null;
  } catch {
    return null;
  }
}

function clearDraft(id: string): void {
  localStorage.removeItem(draftKey(id));
  localStorage.removeItem(sentKey(id));
}

/** What was sent to the server lately, to recognise our own saves. */
interface Sent {
  base: number;
  hash: number;
}

/** FNV-1a over the content. */
function fingerprint(data: ProjectData): number {
  const text = stable(data);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

function readSent(id: string): Sent[] {
  try {
    const list = JSON.parse(localStorage.getItem(sentKey(id)) ?? '[]') as unknown;
    return Array.isArray(list) ? (list as Sent[]) : [];
  } catch {
    return [];
  }
}

function noteSent(project: Project): void {
  try {
    const sent: Sent = { base: project.version, hash: fingerprint(dataOf(project)) };
    localStorage.setItem(sentKey(project.id), JSON.stringify([...readSent(project.id).slice(-7), sent]));
  } catch {
    // Storage full or blocked.
  }
}

/**
 * True if what the server holds is a save of ours based on version `base`, whose
 * answer never arrived (the page closed, or the connection broke).
 */
function isOwnSave(base: number, server: Project): boolean {
  if (server.version !== base + 1) return false;
  const hash = fingerprint(dataOf(server));
  return readSent(server.id).some((s) => s.base === base && s.hash === hash);
}

// ---------------------------------------------------------------- saving

let timer: number | undefined;
let saving: Promise<void> | null = null;
let retryDelay = 1000;

function scheduleSave(delay = 500): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void saveNow(), delay);
}

/** Saves until the server has the newest version (or cannot be reached). */
export function saveNow(): Promise<void> {
  window.clearTimeout(timer);
  if (saving) return saving.then(() => (get().revision !== get().savedRevision && get().saveState === 'dirty' ? saveNow() : undefined));
  const s = get();
  if (!s.projectId || !s.data || s.revision === s.savedRevision || s.saveState === 'conflict') return Promise.resolve();
  const revision = s.revision;
  const project: Project = { ...s.data, id: s.projectId, version: s.version };
  set({ saveState: 'saving' });
  saving = (async () => {
    try {
      noteSent(project);
      const saved = await api.saveProject(project);
      retryDelay = 1000;
      if (get().projectId !== saved.id) return;
      const current = get().revision === revision;
      set({ version: saved.version, savedRevision: revision, saveState: current ? 'saved' : 'dirty', saveError: null });
      if (current) clearDraft(saved.id);
      else writeDraft();
    } catch (err) {
      if (get().projectId !== project.id) return;
      const e = err as ApiError;
      if (e.status === 409) await resolveConflict(project);
      else if (e.status === 404) {
        set({ saveState: 'error', saveError: 'This project was deleted elsewhere.' });
        toast('This project no longer exists on the server. Your copy is kept here.', 'error', {
          label: 'Save as a new project',
          run: () => void saveAsCopy(get().data!.name),
        });
      } else if (e.status === 400) {
        set({ saveState: 'error', saveError: e.message });
        toast(`Could not save: ${e.message}`, 'error');
      } else {
        set({ saveState: 'offline', saveError: e.message });
        retryDelay = Math.min(retryDelay * 2, 15_000);
        scheduleSave(retryDelay);
      }
    }
  })().finally(() => {
    saving = null;
    if (get().saveState === 'dirty') scheduleSave(100);
  });
  return saving;
}

async function resolveConflict(mine: Project): Promise<void> {
  const server = await api.project(mine.id);
  if (same(dataOf(server), get().data)) {
    // Someone saved the very same thing: nothing to decide.
    set({ version: server.version, savedRevision: get().revision, saveState: 'saved' });
    clearDraft(mine.id);
    return;
  }
  if (isOwnSave(mine.version, server)) {
    // An earlier save of ours did arrive: carry on from there (saved again right after).
    set({ version: server.version, saveState: 'dirty' });
    return;
  }
  writeDraft();
  set({ saveState: 'conflict', modal: { type: 'conflict', server } });
}

/** The three ways out of a save conflict. */
export async function settleConflict(choice: 'theirs' | 'mine' | 'copy', server: Project): Promise<void> {
  const s = get();
  if (!s.data) return;
  if (choice === 'theirs') {
    // Keep my state in the undo history so nothing is lost.
    set({
      data: freeze(dataOf(server), true),
      version: server.version,
      past: [...s.past, { data: s.data, label: 'Changes from another window', selection: s.selection }],
      future: [],
      revision: s.revision + 1,
      savedRevision: s.revision + 1,
      saveState: 'saved',
      modal: null,
      selection: [],
    });
    clearDraft(server.id);
  } else if (choice === 'mine') {
    set({ version: server.version, saveState: 'dirty', modal: null });
    await saveNow();
  } else {
    await saveAsCopy(`${s.data.name} (my version)`);
    set({ modal: null });
  }
}

async function saveAsCopy(name: string): Promise<void> {
  const data = { ...get().data!, name };
  const project = await api.createProject(data);
  openProjectData(project, true);
  toast(`Saved as "${name}"`, 'ok');
}

// ---------------------------------------------------------------- loading

function openProjectData(project: Project, saved: boolean): void {
  openData(project, saved);
  localStorage.setItem(LAST_KEY, project.id);
  const url = new URL(location.href);
  url.searchParams.set('project', project.id);
  history.replaceState(null, '', url);
  document.title = `${project.name} · Cutwright`;
}

export async function loadProject(id: string): Promise<void> {
  if (get().projectId && get().projectId !== id) await saveNow();
  set({ loading: true, loadError: null });
  let project: Project;
  try {
    project = await api.project(id);
  } catch (err) {
    set({ loading: false, loadError: (err as Error).message });
    return;
  }
  const draft = readDraft(id);
  if (draft && !same(draft.data, dataOf(project))) {
    if (draft.version === project.version || isOwnSave(draft.version, project)) {
      // Changes that never reached the server: put them back and save them.
      openProjectData(project, true);
      const s = get();
      set({
        data: freeze(draft.data, true),
        past: [{ data: s.data!, label: 'Restored unsaved changes', selection: [] }],
        revision: s.revision + 1,
        saveState: 'dirty',
      });
      scheduleSave(50);
      toast('Restored your unsaved changes.', 'ok');
      return;
    }
    // The server moved on in the meantime: keep both.
    openProjectData(project, true);
    try {
      const copy = await api.createProject({ ...draft.data, name: `${draft.data.name} (recovered)` });
      clearDraft(id);
      toast('Unsaved changes from before were kept as a separate copy.', 'info', {
        label: 'Open copy',
        run: () => void loadProject(copy.id),
      });
    } catch {
      // Keep the draft for next time.
    }
    return;
  }
  clearDraft(id);
  openProjectData(project, true);
}

export function newProjectData(name: string, width: number, height: number, fps: number): ProjectData {
  return { name, width, height, fps, clips: [], audio: [], titles: [] };
}

export async function createAndOpen(data: ProjectData): Promise<void> {
  if (get().projectId) await saveNow();
  const project = await api.createProject(data);
  openProjectData(project, true);
}

/** Opens the project named in the address, the last one used, or a new one. */
export async function openInitial(): Promise<void> {
  const wanted = new URLSearchParams(location.search).get('project');
  try {
    if (wanted) {
      await loadProject(wanted);
      return;
    }
    const projects = await api.projects();
    const last = lastProjectId();
    const found = projects.find((p) => p.id === last) ?? projects.at(-1);
    if (found) await loadProject(found.id);
    else await createAndOpen(newProjectData('My first video', 1920, 1080, 30));
  } catch (err) {
    set({ loading: false, loadError: (err as Error).message });
  }
}

export async function refreshMedia(): Promise<void> {
  const list = await api.media();
  const media: Record<string, MediaItem> = {};
  for (const m of list) media[m.id] = m;
  set({ media, mediaLoaded: true });
}

export function upsertMedia(m: MediaItem): void {
  set((s) => ({ media: { ...s.media, [m.id]: { ...s.media[m.id], ...m } } }));
}

// ---------------------------------------------------------------- wiring

export function startSync(): () => void {
  const unsubscribe = useStore.subscribe((s, prev) => {
    if (s.revision === prev.revision) return;
    if (s.data && prev.data && s.data.name !== prev.data.name) document.title = `${s.data.name} · Cutwright`;
    if (s.revision === s.savedRevision || s.saveState === 'conflict') return;
    writeDraftSoon();
    scheduleSave();
  });

  let draftTimer: number | undefined;
  function writeDraftSoon(): void {
    if (draftTimer !== undefined) return;
    draftTimer = window.setTimeout(() => {
      draftTimer = undefined;
      writeDraft();
    }, 150);
  }

  const flush = () => {
    writeDraft();
    const s = get();
    if (!s.projectId || !s.data || s.revision === s.savedRevision || saving || s.saveState === 'conflict') return;
    const project: Project = { ...s.data, id: s.projectId, version: s.version };
    // Browsers only allow small bodies here; larger ones are covered by the local copy.
    if (JSON.stringify(project).length < 60_000) {
      noteSent(project);
      void api.saveProject(project, { keepalive: true }).catch(() => {});
    }
  };
  const beforeUnload = (e: BeforeUnloadEvent) => {
    writeDraft();
    if (get().uploads.some((u) => !u.error && u.progress < 1)) e.preventDefault();
  };
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', beforeUnload);
  const onVisibility = () => document.visibilityState === 'hidden' && void saveNow();
  document.addEventListener('visibilitychange', onVisibility);

  const disconnect = connectEvents({
    open: () => {
      void refreshMedia();
      if (get().saveState === 'offline') scheduleSave(0);
    },
    media: (m) => upsertMedia(m),
    'media-removed': ({ id }) =>
      set((s) => {
        const media = { ...s.media };
        delete media[id];
        return { media };
      }),
    project: (e) => {
      const s = get();
      if (e.id !== s.projectId || e.client === clientId || e.version <= s.version) return;
      // Saved in another window: follow along when there is nothing to lose.
      if (s.revision === s.savedRevision && !saving) {
        void api.project(e.id).then((p) => {
          const now = get();
          if (now.projectId !== p.id || now.revision !== now.savedRevision) return;
          set({ data: freeze(dataOf(p), true), version: p.version, past: [], future: [], revision: now.revision + 1, savedRevision: now.revision + 1, selection: [] });
          toast('Updated with changes from another window.');
        });
      }
    },
    'project-removed': (e) => {
      if (e.id === get().projectId && e.client !== clientId) {
        set({ saveState: 'error', saveError: 'This project was deleted elsewhere.' });
      }
    },
  });

  return () => {
    unsubscribe();
    disconnect();
    window.removeEventListener('pagehide', flush);
    window.removeEventListener('beforeunload', beforeUnload);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

export { ApiError };
