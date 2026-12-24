// Editor state: the project, selection, undo history and automatic saving.
import { useEffect, useState } from 'preact/hooks';
import { api, ApiError, upload, type MediaItem } from './api.ts';
import type { Project, ProjectData } from '../../shared/types.ts';
import { projectDuration } from '../../shared/timeline.ts';
import type { Ref } from './ops.ts';
import { find } from './ops.ts';

export interface Upload { id: number; name: string; progress: number; error?: string }
export interface Toast { id: number; text: string; kind: 'info' | 'error' }

export const state = {
  project: null as Project | null,
  media: [] as MediaItem[],
  uploads: [] as Upload[],
  selection: new Set<Ref>(),
  magnet: localStorage.getItem('cutline.magnet') !== '0',
  snapping: localStorage.getItem('cutline.snap') !== '0',
  saving: 'saved' as 'saved' | 'saving' | 'unsaved' | 'error' | 'conflict',
  toasts: [] as Toast[],
  dialog: null as null | 'export' | 'projects' | 'shortcuts' | 'silence' | 'record',
  tab: 'media',
  /** Title being typed into on the picture. */
  editingText: null as string | null,
};

/* ---------- change notification ---------- */

const listeners = new Set<() => void>();
export const subscribe = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));
export function emit() {
  for (const fn of [...listeners]) fn();
}

export function useStore() {
  const [, set] = useState(0);
  useEffect(() => subscribe(() => set((n) => n + 1)), []);
  return state;
}

export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = Date.now() + Math.random();
  state.toasts = [...state.toasts.slice(-3), { id, text, kind }];
  emit();
  setTimeout(() => {
    state.toasts = state.toasts.filter((t) => t.id !== id);
    emit();
  }, kind === 'error' ? 7000 : 3500);
}

export const mediaById = (id: string) => state.media.find((m) => m.id === id);

export function select(refs: Ref[], additive = false) {
  const next = additive ? new Set(state.selection) : new Set<Ref>();
  for (const r of refs) {
    if (additive && next.has(r)) next.delete(r);
    else next.add(r);
  }
  state.selection = next;
  emit();
}

function pruneSelection() {
  const p = state.project;
  if (!p) return;
  for (const r of state.selection) if (!find(p, r)) state.selection.delete(r);
}

/* ---------- history ---------- */

interface Entry { data: string; label: string }
let past: Entry[] = [];
let future: Entry[] = [];
const MAX_HISTORY = 200;

const dataOf = (p: Project) => {
  const { id, version, updatedAt, ...data } = p;
  return JSON.stringify(data);
};
const withData = (p: Project, data: string): Project => ({ ...(JSON.parse(data) as ProjectData), id: p.id, version: p.version });

export const canUndo = () => past.length > 0;
export const canRedo = () => future.length > 0;

let mergeKey = '';
let mergeAt = 0;

/** Applies a change as one undo step. Changes with the same key in quick succession merge. */
export function edit(label: string, change: (p: Project) => void, key?: string) {
  const current = state.project;
  if (!current) return;
  if (gesture) endGesture();
  const before = dataOf(current);
  const next = structuredClone(current);
  change(next);
  if (dataOf(next) === before) return;
  const merge = !!key && key === mergeKey && Date.now() - mergeAt < 1200 && past.length > 0;
  if (!merge) {
    past.push({ data: before, label });
    if (past.length > MAX_HISTORY) past.shift();
  }
  mergeKey = key ?? '';
  mergeAt = Date.now();
  future = [];
  setProject(next);
}

let gesture: { base: Project; label: string; changed: boolean } | null = null;

/** A drag: many previews from the same starting point, one undo step. */
export function beginGesture(label: string) {
  if (state.project) gesture = { base: state.project, label, changed: false };
}
export function updateGesture(change: (p: Project) => void) {
  if (!gesture) return;
  const next = structuredClone(gesture.base);
  change(next);
  gesture.changed = dataOf(next) !== dataOf(gesture.base);
  next.version = state.project!.version;
  state.project = next;
  emit();
}
export function endGesture(cancel = false) {
  const g = gesture;
  gesture = null;
  if (!g) return;
  if (cancel || !g.changed) {
    state.project = { ...g.base, version: state.project!.version };
    emit();
    return;
  }
  past.push({ data: dataOf(g.base), label: g.label });
  if (past.length > MAX_HISTORY) past.shift();
  future = [];
  mergeKey = '';
  setProject(state.project!);
}

function step(from: Entry[], to: Entry[]) {
  if (gesture) endGesture(true);
  const entry = from.pop();
  const p = state.project;
  if (!entry || !p) return;
  to.push({ data: dataOf(p), label: entry.label });
  mergeKey = '';
  setProject(withData(p, entry.data));
  toast(`${to === future ? 'Undid' : 'Redid'}: ${entry.label}`);
}
export const undo = () => step(past, future);
export const redo = () => step(future, past);

function setProject(p: Project) {
  state.project = p;
  pruneSelection();
  backup();
  scheduleSave();
  scheduleHistorySave();
  emit();
}

/* ---------- saving ---------- */

/** Undo or paste can bring back items whose file has since been deleted; the server rejects those. */
async function dropMissing(): Promise<boolean> {
  await refreshMedia();
  const p = state.project;
  if (!p) return false;
  const have = new Set(state.media.map((m) => m.id));
  const next = structuredClone(p);
  next.clips = next.clips.filter((c) => have.has(c.mediaId));
  next.audio = next.audio.filter((c) => have.has(c.mediaId));
  if (next.overlays) next.overlays = next.overlays.filter((o) => !o.mediaId || have.has(o.mediaId));
  if (dataOf(next) === dataOf(p)) return false;
  state.project = next;
  pruneSelection();
  backup();
  toast('Removed items whose file was deleted from the library', 'error');
  return true;
}

// One per open tab, so two tabs cannot erase each other's unsaved work.
const tab = Math.random().toString(36).slice(2, 10);
const backupPrefix = (id: string) => `cutline.backup.${id}`;
const backupKey = (id: string) => `${backupPrefix(id)}.${tab}`;
let savedData = '';
let saveTimer = 0;
let inFlight: Promise<void> | null = null;

/** Written at once on every change, so a reload can never lose work. */
function backup() {
  const p = state.project!;
  try {
    localStorage.setItem(backupKey(p.id), JSON.stringify({ base: p.version, data: dataOf(p), at: Date.now() }));
  } catch {
    // Storage full or blocked: the server copy is saved shortly anyway.
  }
}

function scheduleSave() {
  state.saving = 'unsaved';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveNow(), 400) as unknown as number;
}

export async function saveNow(): Promise<void> {
  clearTimeout(saveTimer);
  if (inFlight) {
    await inFlight;
    const after = state.saving as string;
    if (state.project && dataOf(state.project) !== savedData && after !== 'conflict' && after !== 'error') return saveNow();
    return;
  }
  const p = state.project;
  if (!p || state.saving === 'conflict') return;
  const data = dataOf(p);
  if (data === savedData) {
    state.saving = 'saved';
    return emit();
  }
  state.saving = 'saving';
  emit();
  inFlight = (async () => {
    try {
      const saved = await api.saveProject(p);
      savedData = data;
      if (state.project?.id !== p.id) return;
      state.project = { ...state.project, version: saved.version };
      if (gesture) gesture.base = { ...gesture.base, version: saved.version };
      if (dataOf(state.project) === data) {
        state.saving = 'saved';
        localStorage.removeItem(backupKey(p.id));
      } else {
        backup();
        scheduleSave();
      }
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 409) {
        state.saving = 'conflict';
      } else if (e instanceof ApiError && e.status === 404) {
        state.saving = 'error';
        toast('This project was deleted elsewhere', 'error');
      } else {
        state.saving = 'error';
        if (e.status === 400 && (await dropMissing().catch(() => false))) scheduleSave();
        else if (e.status === 400) toast(`Could not save: ${e.message}`, 'error');
        // Try again; the change is kept in this browser meanwhile.
        else saveTimer = setTimeout(() => void saveNow(), 3000) as unknown as number;
      }
    } finally {
      emit();
    }
  })();
  await inFlight;
  inFlight = null;
  if (state.project && (state.saving as string) === 'unsaved') scheduleSave();
}

export async function resolveConflict(keepMine: boolean) {
  const p = state.project!;
  const server = await api.project(p.id);
  state.saving = 'saved';
  if (keepMine) {
    state.project = { ...p, version: server.version };
    savedData = '';
    await saveNow();
  } else {
    past.push({ data: dataOf(p), label: 'Load newer version' });
    future = [];
    state.project = server;
    savedData = dataOf(server);
    localStorage.removeItem(backupKey(p.id));
    scheduleHistorySave();
  }
  emit();
}

window.addEventListener('pagehide', () => {
  const p = state.project;
  // keepalive requests are limited to 64 KB; larger projects rely on the local backup.
  if (p && state.saving !== 'conflict' && dataOf(p) !== savedData && JSON.stringify(p).length < 60000) {
    void api.saveProject(p, true).catch(() => {});
  }
  void saveHistory();
});

/* ---------- undo history survives reloads ---------- */

let dbPromise: Promise<IDBDatabase> | null = null;
function historyDb() {
  return (dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('cutline', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('history');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

let historyTimer = 0;
function scheduleHistorySave() {
  clearTimeout(historyTimer);
  historyTimer = setTimeout(() => void saveHistory(), 500) as unknown as number;
}

async function saveHistory() {
  const p = state.project;
  if (!p) return;
  try {
    // Keep the stored history to a sensible size for big projects.
    let size = 0;
    let from = past.length;
    while (from > 0 && size < 8e6) size += past[--from].data.length;
    const db = await historyDb();
    db.transaction('history', 'readwrite').objectStore('history').put({ present: dataOf(p), past: past.slice(from), future: future.slice(-50) }, p.id);
  } catch { /* private browsing */ }
}

async function loadHistory(p: Project) {
  past = [];
  future = [];
  try {
    const db = await historyDb();
    const h: any = await new Promise((resolve) => {
      const r = db.transaction('history').objectStore('history').get(p.id);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
    });
    if (h && h.present === dataOf(p)) {
      past = h.past;
      future = h.future;
    }
  } catch { /* private browsing */ }
}

/* ---------- projects ---------- */

export const emptyProject = (name: string, width = 1920, height = 1080, fps = 30): ProjectData => ({ name, width, height, fps, clips: [], audio: [], titles: [] });

/** Brings back changes that had not reached the server, newest first. */
async function recover(p: Project): Promise<Project | null> {
  const found: { key: string; base: number; data: string; at: number }[] = [];
  for (const key of Object.keys(localStorage).filter((k) => k.startsWith(backupPrefix(p.id)))) {
    try {
      const b = JSON.parse(localStorage.getItem(key)!);
      JSON.parse(b.data);
      found.push({ key, ...b });
    } catch {
      localStorage.removeItem(key);
    }
  }
  let restored: Project | null = null;
  for (const b of found.sort((x, y) => (y.at ?? 0) - (x.at ?? 0))) {
    if (b.data !== savedData) {
      if (!restored && b.base === p.version) {
        restored = withData(p, b.data);
        state.project = restored;
        backup();
      } else {
        // Saved elsewhere since: keep the unsaved edit as a separate project.
        try {
          const data = JSON.parse(b.data) as ProjectData;
          const copy = await api.createProject({ ...data, name: `${data.name} (recovered)` });
          toast(`Unsaved changes were kept in "${copy.name}"`);
        } catch {
          toast('Some unsaved changes could not be recovered yet; they are kept in this browser', 'error');
          continue;
        }
      }
    }
    localStorage.removeItem(b.key);
  }
  return restored;
}

export async function openProject(id: string, push = true) {
  if (state.project) await saveNow();
  let p = await api.project(id);
  savedData = dataOf(p);
  state.saving = 'saved';
  state.selection = new Set();
  const restored = await recover(p);
  if (restored) p = restored;
  state.project = p;
  await loadHistory(p);
  localStorage.setItem('cutline.last', id);
  if (push) history.replaceState(null, '', `/?project=${id}`);
  if (restored) scheduleSave();
  emit();
}

export async function createProject(data: ProjectData) {
  const p = await api.createProject(data);
  await openProject(p.id);
}

/* ---------- media ---------- */

let pollTimer = 0;
export async function refreshMedia() {
  state.media = await api.media();
  emit();
  clearTimeout(pollTimer);
  if (state.media.some((m) => m.status === 'processing')) pollTimer = setTimeout(() => void refreshMedia().catch(() => {}), 1000) as unknown as number;
}

let uploadSeq = 0;
/** Uploads files and returns the media items that succeeded, in order. */
export async function importFiles(files: File[] | FileList): Promise<MediaItem[]> {
  const list = [...files];
  const entries = list.map((f) => ({ id: ++uploadSeq, name: f.name, progress: 0 }) as Upload);
  state.uploads = [...state.uploads, ...entries];
  emit();
  const results: (MediaItem | null)[] = list.map(() => null);
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const i = next++;
      const entry = entries[i];
      try {
        const item = await upload(list[i], list[i].name || `file-${Date.now()}`, (p) => {
          entry.progress = p;
          emit();
        });
        results[i] = item;
        state.media = [...state.media.filter((m) => m.id !== item.id), item];
        state.uploads = state.uploads.filter((u) => u !== entry);
      } catch (e: any) {
        state.uploads = state.uploads.filter((u) => u !== entry);
        toast(`${entry.name}: ${e.message}`, 'error');
      }
      emit();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  void refreshMedia().catch(() => {});
  return results.filter(Boolean) as MediaItem[];
}

export const duration = () => (state.project ? projectDuration(state.project) : 0);
