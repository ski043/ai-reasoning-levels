// Saving by itself. Every change is written to localStorage at once (so a reload or a crash
// loses nothing) and sent to the server a moment later. Undo history survives reloads too.

import type { Project } from '../../../shared/model.ts';
import { ApiError, api } from '../api.ts';
import { type HistoryEntry, useEditor } from './editor.ts';
import { toast } from './toasts.ts';

interface Journal {
  project: Project;
  at: number;
}

const journalKey = (id: string) => `kerf.journal.${id}`;
export const LAST_KEY = 'kerf.lastProject';

/** What the server has, to know whether there is anything to send. */
let saved: Project | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let sending: Promise<void> | null = null;
let retry = 1000;

/** Content without the fields the server owns. */
export function content(p: Project): string {
  const { id: _i, version: _v, createdAt: _c, updatedAt: _u, ...rest } = p;
  return JSON.stringify(rest, Object.keys(flatKeys(rest)).sort());
}

/** Key order must not matter when comparing what we sent with what came back. */
function flatKeys(value: unknown, keys: Record<string, true> = {}): Record<string, true> {
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      keys[k] = true;
      flatKeys(v, keys);
    }
  }
  return keys;
}

function writeJournal(p: Project): void {
  try {
    localStorage.setItem(journalKey(p.id), JSON.stringify({ project: p, at: Date.now() } satisfies Journal));
  } catch {
    // Out of space: the server copy is still being saved.
  }
}

function readJournal(id: string): Journal | null {
  try {
    return JSON.parse(localStorage.getItem(journalKey(id)) ?? 'null') as Journal | null;
  } catch {
    return null;
  }
}

export function dropJournal(id: string): void {
  localStorage.removeItem(journalKey(id));
}

const dirty = () => {
  const p = useEditor.getState().project;
  return !!p && !!saved && p !== saved && content(p) !== content(saved);
};

function schedule(delay: number): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void save();
  }, delay);
}

async function save(): Promise<void> {
  if (sending) return sending.then(save);
  const { project, gesture } = useEditor.getState();
  if (!project || !saved || gesture) return;
  if (!dirty()) {
    dropJournal(project.id);
    useEditor.setState({ saveState: 'saved' });
    return;
  }
  sending = (async () => {
    useEditor.setState({ saveState: 'saving' });
    const sent = { ...project, version: saved!.version };
    try {
      const result = await api.saveProject(sent);
      adopt(project.id, result, sent);
      retry = 1000;
    } catch (e) {
      const error = e as ApiError;
      if (error.status === 409) await resolveConflict(sent);
      else if (error.status === 404) {
        useEditor.setState({ saveState: 'conflict' });
        toast('This project was deleted elsewhere. Your copy is being saved as a new project.', 'error');
        await keepAsCopy(sent);
      } else {
        useEditor.setState({ saveState: error.status === 400 ? 'unsaved' : 'offline' });
        if (error.status === 400) toast(`Could not save: ${error.message}`, 'error');
        schedule((retry = Math.min(retry * 2, 10_000)));
      }
    }
  })();
  try {
    await sending;
  } finally {
    sending = null;
  }
  if (dirty() && useEditor.getState().saveState !== 'offline' && !timer) schedule(150);
}

/** The server accepted `sent` and now calls it `result`. */
function adopt(id: string, result: Project, sent: Project): void {
  const state = useEditor.getState();
  if (state.project?.id !== id) return;
  saved = result;
  const identity = { version: result.version, createdAt: result.createdAt, updatedAt: result.updatedAt };
  const unchanged = content(state.project) === content(sent);
  if (unchanged) saved = { ...state.project, ...identity };
  useEditor.setState({ project: unchanged ? saved : { ...state.project, ...identity }, saveState: unchanged ? 'saved' : 'unsaved' });
  if (unchanged) dropJournal(id);
}

async function resolveConflict(mine: Project): Promise<void> {
  const theirs = await api.getProject(mine.id);
  // Our own save may have arrived while the answer got lost.
  if (content(theirs) === content(mine)) return adopt(mine.id, theirs, mine);
  // Someone else changed it (another tab): keep their version and ours, lose neither.
  await keepAsCopy(mine);
}

async function keepAsCopy(mine: Project): Promise<void> {
  const { id, version: _v, createdAt: _c, updatedAt: _u, ...rest } = mine;
  const copy = await api.createProject({ ...rest, name: `${mine.name} (your copy)` });
  dropJournal(id);
  saved = copy;
  const state = useEditor.getState();
  state.open(copy, { past: state.past, future: state.future });
  setAddress(copy.id);
  toast('This project was also changed somewhere else. Your work is safe in a new copy, which is now open.', 'info', 9000);
}

export function setAddress(id: string): void {
  localStorage.setItem(LAST_KEY, id);
  history.replaceState(null, '', `/?project=${encodeURIComponent(id)}`);
}

/** Save now; resolves when the server has everything. */
export async function flush(): Promise<boolean> {
  if (timer) clearTimeout(timer);
  timer = null;
  for (let i = 0; i < 5; i++) {
    await save();
    if (!dirty()) return true;
  }
  return false;
}

// ---- history across reloads ------------------------------------------------

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('kerf', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('history');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

let db: Promise<IDBDatabase> | null = null;
let historyTimer: ReturnType<typeof setTimeout> | null = null;

function storeHistory(): void {
  const { project, past, future } = useEditor.getState();
  if (!project) return;
  void (db ??= database()).then((d) => {
    d.transaction('history', 'readwrite')
      .objectStore('history')
      .put({ present: content(project), past: past.slice(-80), future: future.slice(0, 80) }, project.id);
  });
}

async function loadHistory(p: Project): Promise<{ past: HistoryEntry[]; future: HistoryEntry[] } | undefined> {
  try {
    const d = await (db ??= database());
    const stored = await new Promise<{ present: string; past: HistoryEntry[]; future: HistoryEntry[] } | undefined>((resolve) => {
      const get = d.transaction('history').objectStore('history').get(p.id);
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => resolve(undefined);
    });
    if (!stored) return undefined;
    if (stored.present === content(p)) return stored;
    // The page went away before the history of the very last change was written. The state before
    // it is the one to go back to.
    const before = { ...(JSON.parse(stored.present) as Project), id: p.id, version: p.version };
    return { past: [...stored.past, { project: before, label: 'Last change' }], future: [] };
  } catch {
    return undefined;
  }
}

// ----------------------------------------------------------------------------

/** Open a project, restoring anything that had not reached the server yet. */
export async function openProject(id: string): Promise<void> {
  if (useEditor.getState().project) await flush().catch(() => false);
  const server = await api.getProject(id);
  const journal = readJournal(id);
  let project = server;
  if (journal && content(journal.project) !== content(server)) {
    if (journal.project.version === server.version) {
      project = { ...journal.project, version: server.version };
    } else {
      // The server moved on since these edits were made.
      const { id: _i, version: _v, createdAt: _c, updatedAt: _u, ...rest } = journal.project;
      await api.createProject({ ...rest, name: `${rest.name} (recovered edits)` });
      toast('Unsaved edits from an older version were recovered into a separate project.', 'info', 9000);
      dropJournal(id);
    }
  }
  const restored = await loadHistory(project);
  saved = server;
  useEditor.getState().open(project, restored);
  setAddress(id);
  if (project !== server) schedule(0);
  else dropJournal(id);
}

export function startPersisting(): () => void {
  const stop = useEditor.subscribe((state, before) => {
    if (state.past !== before.past || state.future !== before.future) {
      if (historyTimer) clearTimeout(historyTimer);
      historyTimer = setTimeout(storeHistory, 60);
    }
    if (state.project === before.project && state.gesture === before.gesture) return;
    if (!state.project || !saved || state.project.id !== saved.id) return;
    if (state.project === saved) return;
    writeJournal(state.project);
    if (state.gesture) return;
    if (dirty()) {
      if (state.saveState === 'saved') useEditor.setState({ saveState: 'unsaved' });
      schedule(350);
    }
  });
  const leaving = () => {
    const { project } = useEditor.getState();
    if (!project || !saved) return;
    storeHistory();
    if (!dirty()) return;
    writeJournal(project);
    // Best effort; the journal covers us if this does not arrive.
    if (!sending && JSON.stringify(project).length < 60_000) void api.saveProject({ ...project, version: saved.version }, true).catch(() => {});
  };
  window.addEventListener('pagehide', leaving);
  const online = () => dirty() && schedule(0);
  window.addEventListener('online', online);
  return () => {
    stop();
    window.removeEventListener('pagehide', leaving);
    window.removeEventListener('online', online);
  };
}
