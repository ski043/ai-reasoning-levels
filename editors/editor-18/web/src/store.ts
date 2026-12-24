/** Application state: the open project, undo history, saving, selection and media. */
import { useEffect, useReducer } from 'preact/hooks';
import type { AudioItem, Caption, Clip, Effect, Marker, Media, Project, ProjectData, Title } from '../../shared/types.ts';
import { api, ApiError, uploadFile } from './api.ts';
import { normalize } from './normalize.ts';

export type Kind = 'clip' | 'overlay' | 'audio' | 'title' | 'caption' | 'effect';
export interface Ref { kind: Kind; id: string }
export type AnyItem = Clip | AudioItem | Title | Caption | Effect;

export const LISTS: Record<Kind, keyof ProjectData> = { clip: 'clips', overlay: 'overlays', audio: 'audio', title: 'titles', caption: 'captions', effect: 'effects' };
export const listOf = (p: ProjectData, kind: Kind): any[] => ((p as any)[LISTS[kind]] ??= []);
export const findItem = (p: ProjectData, r: Ref): any => ((p as any)[LISTS[r.kind]] ?? []).find((x: any) => x.id === r.id);
export const refKey = (r: Ref) => `${r.kind}:${r.id}`;
export const uid = () => Math.random().toString(36).slice(2, 10);

export interface Upload { key: string; name: string; progress: number }
export interface Toast { id: number; text: string; bad?: boolean }

interface State {
  project: Project | null;
  media: Map<string, Media>;
  selection: Ref[];
  tool: 'select' | 'blade';
  snapping: boolean;
  magnetic: boolean;
  zoom: number; // pixels per second
  uploads: Upload[];
  toasts: Toast[];
  saveState: 'saved' | 'saving' | 'offline' | 'conflict';
  modal: null | 'projects' | 'export' | 'shortcuts';
  panel: 'media' | 'titles' | 'transitions' | 'looks' | 'effects' | 'captions' | 'audio';
  guides: boolean;
}

const stored = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };

export const state: State = {
  project: null, media: new Map(), selection: [], tool: 'select',
  snapping: stored('cr:snap', '1') === '1', magnetic: stored('cr:magnetic', '1') === '1',
  zoom: 60, uploads: [], toasts: [], saveState: 'saved', modal: null, panel: 'media', guides: false,
};

type Listener = () => void;
const listeners = new Set<Listener>();
export function subscribe(l: Listener) { listeners.add(l); return () => listeners.delete(l); }
let queued = false;
export function emit() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; for (const l of [...listeners]) l(); });
}
export function useStore() {
  const [, force] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribe(() => force(0)), []);
  return state;
}
export function set(patch: Partial<State>) {
  Object.assign(state, patch);
  try {
    localStorage.setItem('cr:snap', state.snapping ? '1' : '0');
    localStorage.setItem('cr:magnetic', state.magnetic ? '1' : '0');
  } catch {}
  emit();
}

let toastId = 0;
export function toast(text: string, bad = false) {
  const t = { id: ++toastId, text, bad };
  state.toasts = [...state.toasts, t];
  emit();
  setTimeout(() => { state.toasts = state.toasts.filter((x) => x !== t); emit(); }, bad ? 7000 : 3000);
}

export const mediaOf = (id: string) => state.media.get(id);

// ---------------------------------------------------------------- history

let past: string[] = [];
let future: string[] = [];
let lastKey = '';
let lastAt = 0;
let txn: string | null = null;

const dataOf = (p: Project): ProjectData => { const { id, version, createdAt, updatedAt, ...d } = p; return d; };
const serial = (p: Project) => JSON.stringify(dataOf(p));

function apply(data: ProjectData) {
  const p = state.project!;
  state.project = { ...data, id: p.id, version: p.version, createdAt: p.createdAt, updatedAt: p.updatedAt } as Project;
  state.selection = state.selection.filter((r) => findItem(state.project!, r));
}

/**
 * Changes the project. Edits with the same `key` shortly after each other (a slider
 * being dragged, typing) become one undo step.
 */
export function edit(fn: (draft: Project) => void, key = '') {
  if (!state.project) return;
  const before = serial(state.project);
  const draft = structuredClone(state.project);
  fn(draft);
  normalize(draft, state.media);
  if (serial(draft) === before) return;
  if (txn === null) {
    const now = Date.now();
    if (!key || key !== lastKey || now - lastAt > 1200) {
      past.push(before);
      if (past.length > 300) past.shift();
    }
    lastKey = key; lastAt = now;
    future = [];
  }
  state.project = draft;
  state.selection = state.selection.filter((r) => findItem(draft, r));
  changed();
}

/** A drag: many changes, one undo step. */
export function begin() { if (state.project && txn === null) txn = serial(state.project); }
export function commit() {
  if (txn === null || !state.project) return;
  if (serial(state.project) !== txn) { past.push(txn); future = []; }
  txn = null; lastKey = '';
  changed();
}
export function rollback() {
  if (txn === null) return;
  apply(JSON.parse(txn));
  txn = null;
  changed();
}
/** Within a drag: rebuild the project from how it was when the drag started. */
export function live(fn: (draft: Project) => void) {
  if (txn === null || !state.project) return;
  const draft = { ...JSON.parse(txn), id: state.project.id, version: state.project.version } as Project;
  fn(draft);
  normalize(draft, state.media);
  state.project = draft;
  emit();
}
/** The project as it was when the current drag started. */
export const txnBase = (): ProjectData | null => (txn ? JSON.parse(txn) : null);

export function undo() {
  if (!state.project || txn !== null || !past.length) return;
  future.push(serial(state.project));
  apply(JSON.parse(past.pop()!));
  lastKey = '';
  changed();
}
export function redo() {
  if (!state.project || txn !== null || !future.length) return;
  past.push(serial(state.project));
  apply(JSON.parse(future.pop()!));
  lastKey = '';
  changed();
}
export const canUndo = () => past.length > 0;
export const canRedo = () => future.length > 0;

// ---------------------------------------------------------------- saving

/*
 * Every change is first written to localStorage (so a reload can never lose it)
 * and then sent to the server.
 */
let savedJson = '';
let sentJson = '';
let saving: Promise<void> | null = null;
let timer: any = null;

/*
 * Each tab keeps its own backup, so that two tabs on one video cannot erase each other's.
 * A tab holds a lock for as long as it is open: a backup without a lock belongs to a tab
 * that is gone, and whoever opens the video next takes care of it.
 */
let tab = '';
async function claimTab(): Promise<void> {
  if (tab) return;
  const hold = (name: string) => new Promise<boolean>((got) => {
    if (!navigator.locks) return got(true);
    void navigator.locks.request(`cr:tab:${name}`, { ifAvailable: true }, (lock) => {
      got(!!lock);
      return lock ? new Promise(() => {}) : undefined;
    });
  });
  let name = '';
  try { name = sessionStorage.getItem('cr:tab') ?? ''; } catch {}
  // a duplicated tab starts with the same name; it needs its own
  if (!name || !(await hold(name))) { name = uid(); await hold(name); }
  try { sessionStorage.setItem('cr:tab', name); } catch {}
  tab = name;
}

const journalKey = (id: string) => `cr:journal:${id}:${tab}`;
const journalPrefix = (id: string) => `cr:journal:${id}`;

export function forgetBackups(id: string) {
  for (const key of Object.keys(localStorage)) if (key.startsWith(journalPrefix(id))) localStorage.removeItem(key);
}

/** Backups of this tab, and of tabs that have been closed. */
async function abandonedBackups(id: string): Promise<string[]> {
  const open = new Set(((await navigator.locks?.query())?.held ?? []).map((l) => l.name));
  const own = journalKey(id);
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(journalPrefix(id)) && (k === own || !open.has(`cr:tab:${k.slice(journalPrefix(id).length + 1)}`)))
    .sort((a, b) => Number(b === own) - Number(a === own));
}

function journal() {
  const p = state.project;
  if (!p) return;
  try {
    const json = serial(p);
    if (json === savedJson && !saving) localStorage.removeItem(journalKey(p.id));
    else localStorage.setItem(journalKey(p.id), JSON.stringify({ base: p.version, data: json, sent: sentJson }));
  } catch {}
}

function changed() {
  emit();
  // while dragging, only the end result is written
  if (txn !== null) return;
  journal();
  persistHistory();
  if (state.saveState === 'conflict') return;
  if (state.project && serial(state.project) !== savedJson) state.saveState = 'saving';
  clearTimeout(timer);
  timer = setTimeout(() => void save(), 350);
}

export function save(): Promise<void> {
  if (saving) return saving.then(() => (state.project && serial(state.project) !== savedJson && state.saveState === 'saving' ? save() : undefined));
  const p = state.project;
  if (!p || state.saveState === 'conflict') return Promise.resolve();
  const json = serial(p);
  if (json === savedJson) { state.saveState = 'saved'; journal(); emit(); return Promise.resolve(); }
  sentJson = json;
  journal();
  saving = api.saveProject(p.id, p.version, dataOf(p)).then(
    (res) => {
      if (state.project?.id !== p.id) return;
      savedJson = json;
      state.project = { ...state.project, version: res.version, updatedAt: res.updatedAt };
      state.saveState = serial(state.project) === savedJson ? 'saved' : 'saving';
    },
    (e: ApiError) => {
      if (e.status === 409) state.saveState = 'conflict';
      else if (e.status === 404) toast('This project was deleted elsewhere.', true);
      else {
        state.saveState = 'offline';
        if (e.status === 400) toast(`Could not save: ${e.message}`, true);
        clearTimeout(timer);
        timer = setTimeout(() => { state.saveState = 'saving'; void save(); }, 3000);
      }
    },
  ).finally(() => {
    saving = null;
    journal();
    emit();
    if (state.saveState === 'saving') { clearTimeout(timer); timer = setTimeout(() => void save(), 100); }
  });
  return saving;
}

/** Resolves a save conflict. */
export async function resolveConflict(keepMine: boolean) {
  const mine = state.project!;
  const theirs = await api.project(mine.id);
  if (keepMine) {
    savedJson = serial(theirs);
    state.project = { ...mine, version: theirs.version };
    state.saveState = 'saving';
    await save();
  } else {
    past.push(serial(mine));
    state.project = theirs;
    savedJson = serial(theirs);
    state.saveState = 'saved';
    journal();
  }
  await refreshMedia();
  emit();
}

// ---- undo history survives a reload ----
let dbp: Promise<IDBDatabase> | null = null;
function idb(): Promise<IDBDatabase> {
  return (dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('cutroom', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('history');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}
let historyTimer: any = null;
function persistHistory() {
  clearTimeout(historyTimer);
  historyTimer = setTimeout(flushHistory, 300);
}
export function flushHistory() {
  const p = state.project;
  if (!p) return;
  const value = { past: past.slice(-80), future: future.slice(-80), current: serial(p) };
  idb().then((db) => db.transaction('history', 'readwrite').objectStore('history').put(value, p.id)).catch(() => {});
}
function loadHistory(id: string): Promise<any> {
  return idb().then((db) => new Promise((resolve) => {
    const r = db.transaction('history').objectStore('history').get(id);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => resolve(null);
  })).catch(() => null);
}

// ---------------------------------------------------------------- projects and media

export async function refreshMedia() {
  const list = await api.media();
  state.media = new Map(list.map((m) => [m.id, m]));
  emit();
  schedulePoll();
}
let pollTimer: any = null;
function schedulePoll() {
  clearTimeout(pollTimer);
  if ([...state.media.values()].some((m) => m.status === 'processing')) {
    pollTimer = setTimeout(() => void refreshMedia().catch(schedulePoll), 800);
  }
}

export const newProjectData = (name: string, width = 1920, height = 1080, fps = 30): ProjectData => ({
  name, width, height, fps, clips: [], audio: [], titles: [],
});

export async function openProject(id: string) {
  await claimTab();
  if (state.project && state.saveState === 'saving') await save();
  await refreshMedia();
  let p = await api.project(id);
  txn = null; past = []; future = []; lastKey = '';
  savedJson = serial(p);
  sentJson = '';
  state.saveState = 'saved';

  // bring back changes that had not reached the server
  let restored: string | null = null;
  for (const key of await abandonedBackups(id)) {
    let pending: any = null;
    try { pending = JSON.parse(localStorage.getItem(key) ?? 'null'); } catch {}
    if (pending && pending.data !== savedJson) {
      const basedOnThis = pending.base === p.version || (pending.base === p.version - 1 && pending.sent === savedJson);
      if (basedOnThis && restored === null) restored = pending.data;
      else {
        try {
          const copy = JSON.parse(pending.data) as ProjectData;
          await api.createProject({ ...copy, name: `${copy.name} (recovered)` });
          toast('Unsaved changes from before were kept as a separate “recovered” project.');
        } catch { continue; } // keep the backup and try again next time
      }
    }
    // the restored state is written again, under this tab's name, before the old entry goes
    if (restored !== null && pending?.data === restored) {
      try { localStorage.setItem(journalKey(id), localStorage.getItem(key)!); } catch { continue; }
      if (key === journalKey(id)) continue;
    }
    try { localStorage.removeItem(key); } catch {}
  }
  const history = await loadHistory(id);
  state.project = restored !== null ? { ...p, ...JSON.parse(restored) } : p;
  if (history && history.current === serial(state.project!)) { past = history.past; future = history.future; }
  else if (history && history.current) {
    past = [...history.past, history.current];
    if (past[past.length - 1] === serial(state.project!)) past.pop();
  }
  state.selection = [];
  const url = `/?project=${id}`;
  if (location.pathname + location.search !== url) history_replace(url);
  try { localStorage.setItem('cr:last', id); } catch {}
  document.title = `${p.name} · Cutroom`;
  if (restored !== null) changed();
  emit();
}
const history_replace = (url: string) => window.history.replaceState(null, '', url);

export async function createProject(data: ProjectData) {
  const p = await api.createProject(data);
  await openProject(p.id);
}

/** Opens the project in the address bar, else the last one, else a new one. */
export async function boot() {
  const wanted = new URLSearchParams(location.search).get('project');
  if (wanted) {
    try { await openProject(wanted); return; }
    catch (e) {
      if ((e as ApiError).status !== 404) throw e;
      toast('That project does not exist any more.', true);
    }
  }
  let last: string | null = null;
  try { last = localStorage.getItem('cr:last'); } catch {}
  const all = await api.projects();
  const pick = all.find((p) => p.id === last) ?? [...all].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
  if (pick) await openProject(pick.id);
  else await createProject(newProjectData('My video'));
}

// ---- uploads ----
let uploading = 0;
const waiting: (() => void)[] = [];
const slot = () => new Promise<void>((resolve) => { if (uploading < 3) { uploading++; resolve(); } else waiting.push(resolve); });
const release = () => { const next = waiting.shift(); if (next) next(); else uploading--; };

export async function importFiles(files: (File | { blob: Blob; name: string })[]): Promise<Media[]> {
  const jobs = [...files].map(async (f) => {
    const blob = f instanceof File ? f : f.blob;
    const up: Upload = { key: uid(), name: f.name, progress: 0 };
    state.uploads = [...state.uploads, up];
    emit();
    await slot();
    try {
      if (blob.size > 2 * 1024 ** 3) throw new Error('Files can be at most 2 GB.');
      const m = await uploadFile(blob, f.name, (p) => { up.progress = p; emit(); });
      state.media.set(m.id, m);
      return m;
    } catch (e) {
      toast(`${f.name}: ${(e as Error).message}`, true);
      return null;
    } finally {
      release();
      state.uploads = state.uploads.filter((u) => u !== up);
      emit();
      schedulePoll();
    }
  });
  return (await Promise.all(jobs)).filter(Boolean) as Media[];
}

export type { Marker };
