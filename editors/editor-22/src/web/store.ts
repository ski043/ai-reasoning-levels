// Editor state. The project data is immutable; every change goes through
// edit(), which records undo history. Playback position lives in the
// transport, not here, so playing does not re-render the interface.
import { create } from 'zustand';
import { freeze, produce } from 'immer';
import type { MediaItem, Project, ProjectData } from '../shared/model.ts';
import { findRef, type Clipboard, type MediaLookup } from '../shared/ops.ts';

export type LeftTab = 'media' | 'text' | 'elements' | 'transitions' | 'looks' | 'audio' | 'captions' | 'transcript';

export type Modal =
  | { type: 'export' }
  | { type: 'projects' }
  | { type: 'shortcuts' }
  | { type: 'settings' }
  | { type: 'record'; mode: 'voice' | 'screen' | 'camera' }
  | { type: 'conflict'; server: Project }
  | { type: 'silence' };

export interface Upload {
  key: number;
  name: string;
  size: number;
  progress: number;
  error?: string;
  abort?: () => void;
}

export interface Toast {
  key: number;
  text: string;
  kind: 'info' | 'ok' | 'error';
  action?: { label: string; run: () => void };
}

export type SaveState = 'saved' | 'dirty' | 'saving' | 'offline' | 'conflict' | 'error';

interface Entry {
  data: ProjectData;
  label: string;
  selection: string[];
}

export interface Preferences {
  magnetic: boolean;
  snapping: boolean;
  skimming: boolean;
  timelineHeight: number;
  leftTab: LeftTab;
  safeZones: boolean;
  previewQuality: 'full' | 'half';
  captionStyle: string;
  captionLanguage: string;
  followPlayhead: boolean;
}

const PREF_KEY = 'cutwright:prefs';
const defaults: Preferences = {
  magnetic: true,
  snapping: true,
  skimming: false,
  timelineHeight: 320,
  leftTab: 'media',
  safeZones: false,
  previewQuality: 'full',
  captionStyle: 'karaoke',
  captionLanguage: 'auto',
  followPlayhead: true,
};

function loadPrefs(): Preferences {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') };
  } catch {
    return { ...defaults };
  }
}

export interface State {
  projectId: string | null;
  /** Version the server has for this project. */
  version: number;
  data: ProjectData | null;
  past: Entry[];
  future: Entry[];
  merge: { key: string; at: number } | null;
  /** Grows with every local change. */
  revision: number;
  savedRevision: number;
  saveState: SaveState;
  saveError: string | null;
  loading: boolean;
  loadError: string | null;

  media: Record<string, MediaItem>;
  mediaLoaded: boolean;
  uploads: Upload[];

  selection: string[];
  /** A transition selected in the timeline (id of the incoming clip). */
  transitionSelected: string | null;
  clipboard: Clipboard | null;
  pxPerSec: number;
  modal: Modal | null;
  toasts: Toast[];
  /** Set while a title's text is being typed on the canvas. */
  editingTitle: string | null;
  /** Progress of the export started in this window, for the Export button. */
  exportProgress: number | null;
  prefs: Preferences;
}

export const useStore = create<State>(() => ({
  projectId: null,
  version: 0,
  data: null,
  past: [],
  future: [],
  merge: null,
  revision: 0,
  savedRevision: 0,
  saveState: 'saved',
  saveError: null,
  loading: true,
  loadError: null,
  media: {},
  mediaLoaded: false,
  uploads: [],
  selection: [],
  transitionSelected: null,
  clipboard: null,
  pxPerSec: 60,
  modal: null,
  toasts: [],
  editingTitle: null,
  exportProgress: null,
  prefs: loadPrefs(),
}));

export const get = useStore.getState;
export const set = useStore.setState;

export function setPrefs(patch: Partial<Preferences>): void {
  set((s) => ({ prefs: { ...s.prefs, ...patch } }));
  localStorage.setItem(PREF_KEY, JSON.stringify(get().prefs));
}

export const mediaLookup: MediaLookup = (id) => {
  const m = get().media[id];
  return m ? { type: m.type, duration: m.duration, hasAudio: m.hasAudio } : undefined;
};

const HISTORY_LIMIT = 500;

export interface EditOptions {
  /** Edits with the same key collapse into one undo step (a drag, typing). */
  merge?: string;
  selection?: string[];
}

/** Applies a change to the project. Returns false if nothing changed. */
export function edit(label: string, recipe: (draft: ProjectData) => void, opts: EditOptions = {}): boolean {
  const s = get();
  if (!s.data) return false;
  const next = produce(s.data, recipe);
  const selection = opts.selection ?? s.selection;
  if (next === s.data) {
    if (opts.selection) set({ selection: prune(s.data, selection) });
    return false;
  }
  const now = performance.now();
  const merging =
    !!opts.merge && s.merge?.key === opts.merge && (opts.merge.startsWith('drag') || now - s.merge.at < 1500) && s.past.length > 0;
  const past = merging ? s.past : [...s.past.slice(-HISTORY_LIMIT + 1), { data: s.data, label, selection: s.selection }];
  set({
    data: next,
    past,
    future: [],
    merge: opts.merge ? { key: opts.merge, at: now } : null,
    revision: s.revision + 1,
    saveState: s.saveState === 'conflict' ? 'conflict' : 'dirty',
    selection: prune(next, selection),
  });
  return true;
}

/**
 * For drags: applies the recipe to `base`, the project as it was when the drag
 * began, so that moving the pointer back and forth never adds up. All calls
 * with the same key are one undo step.
 */
export function editFrom(base: ProjectData, label: string, recipe: (draft: ProjectData) => void, key: string, selection?: string[]): void {
  const s = get();
  if (!s.data) return;
  const next = produce(base, recipe);
  const merging = s.merge?.key === key && s.past.length > 0;
  if (next === s.data || (next === base && !merging)) return;
  const past = merging ? s.past : [...s.past.slice(-HISTORY_LIMIT + 1), { data: base, label, selection: s.selection }];
  set({
    data: next,
    past,
    future: [],
    merge: { key, at: performance.now() },
    revision: s.revision + 1,
    saveState: s.saveState === 'conflict' ? 'conflict' : 'dirty',
    selection: prune(next, selection ?? s.selection),
  });
}

/** Finishes a drag. One that ended where it began leaves no undo step. */
export function endDrag(base: ProjectData): void {
  const s = get();
  const unchanged = s.merge && s.past.at(-1)?.data === base && s.data === base;
  set({ merge: null, past: unchanged ? s.past.slice(0, -1) : s.past });
}

/** Ends a drag or typing run so the next edit starts a new undo step. */
export function endMerge(): void {
  set({ merge: null });
}

function prune(data: ProjectData, ids: string[]): string[] {
  const kept = ids.filter((id) => findRef(data, id));
  return kept.length === ids.length ? ids : kept;
}

export function undo(): string | null {
  const s = get();
  const entry = s.past.at(-1);
  if (!entry || !s.data) return null;
  set({
    data: entry.data,
    past: s.past.slice(0, -1),
    future: [...s.future, { data: s.data, label: entry.label, selection: s.selection }],
    merge: null,
    revision: s.revision + 1,
    saveState: s.saveState === 'conflict' ? 'conflict' : 'dirty',
    selection: prune(entry.data, entry.selection),
    transitionSelected: null,
    editingTitle: null,
  });
  return entry.label;
}

export function redo(): string | null {
  const s = get();
  const entry = s.future.at(-1);
  if (!entry || !s.data) return null;
  set({
    data: entry.data,
    future: s.future.slice(0, -1),
    past: [...s.past, { data: s.data, label: entry.label, selection: s.selection }],
    merge: null,
    revision: s.revision + 1,
    saveState: s.saveState === 'conflict' ? 'conflict' : 'dirty',
    selection: prune(entry.data, entry.selection),
    transitionSelected: null,
    editingTitle: null,
  });
  return entry.label;
}

export function select(ids: string[], mode: 'replace' | 'toggle' | 'add' = 'replace'): void {
  const s = get();
  let next: string[];
  if (mode === 'replace') next = ids;
  else if (mode === 'add') next = [...new Set([...s.selection, ...ids])];
  else {
    const current = new Set(s.selection);
    for (const id of ids) {
      if (current.has(id)) current.delete(id);
      else current.add(id);
    }
    next = [...current];
  }
  set({ selection: next, transitionSelected: null, editingTitle: null });
}

/** A deleted file must not come back through undo, redo or paste. */
export function forgetMedia(mediaId: string): void {
  const uses = (list?: { mediaId: string }[]) => !!list?.some((c) => c.mediaId === mediaId);
  const strip = (data: ProjectData): ProjectData => {
    if (!uses(data.clips) && !uses(data.overlays) && !uses(data.audio)) return data;
    return produce(data, (d) => {
      d.clips = d.clips.filter((c) => c.mediaId !== mediaId);
      d.audio = d.audio.filter((c) => c.mediaId !== mediaId);
      if (d.overlays) d.overlays = d.overlays.filter((c) => c.mediaId !== mediaId);
    });
  };
  const s = get();
  if (!s.data) return;
  // Steps that only added or removed that file would now do nothing: drop them.
  const clean = (entries: Entry[]) => {
    const out: Entry[] = [];
    let next = JSON.stringify(s.data);
    for (let i = entries.length - 1; i >= 0; i--) {
      const data = strip(entries[i].data);
      const text = JSON.stringify(data);
      if (text !== next) out.unshift({ ...entries[i], data });
      next = text;
    }
    return out;
  };
  const items = s.clipboard?.items.filter(({ item }) => !('mediaId' in item) || item.mediaId !== mediaId);
  set({ past: clean(s.past), future: clean(s.future), merge: null, clipboard: items?.length ? { items } : null });
}

/** Shows a fresh project, forgetting the undo history. */
export function openData(project: Project, saved: boolean): void {
  const { id, version, ...data } = project;
  set((s) => ({
    projectId: id,
    version,
    data: freeze(data as ProjectData, true),
    past: [],
    future: [],
    merge: null,
    revision: s.revision + 1,
    savedRevision: saved ? s.revision + 1 : s.revision,
    saveState: saved ? 'saved' : 'dirty',
    saveError: null,
    loading: false,
    loadError: null,
    selection: [],
    transitionSelected: null,
    editingTitle: null,
    modal: null,
  }));
}

let toastKey = 0;
export function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action']): void {
  const key = ++toastKey;
  set((s) => ({ toasts: [...s.toasts.slice(-3), { key, text, kind, action }] }));
  window.setTimeout(() => dismissToast(key), action ? 9000 : kind === 'error' ? 6000 : 3000);
}

export function dismissToast(key: number): void {
  set((s) => ({ toasts: s.toasts.filter((t) => t.key !== key) }));
}

export function setModal(modal: Modal | null): void {
  set({ modal });
}
