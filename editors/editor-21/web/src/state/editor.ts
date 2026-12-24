// The editor's state: the open project with its undo history, the media library and the selection.

import { produce } from 'immer';
import { create } from 'zustand';
import type { MediaMap } from '../../../shared/evaluate.ts';
import type { MediaItem, Project } from '../../../shared/model.ts';
import { projectDuration } from '../../../shared/model.ts';
import * as ops from '../../../shared/ops.ts';

export interface HistoryEntry {
  project: Project;
  label: string;
}

export type LibraryTab = 'media' | 'audio' | 'text' | 'elements' | 'transitions' | 'looks' | 'captions';
export type SaveState = 'saved' | 'saving' | 'unsaved' | 'offline' | 'conflict';

export interface ViewState {
  /** Timeline pixels per second. */
  zoom: number;
  magnetic: boolean;
  snapping: boolean;
  safeArea: boolean;
  loop: boolean;
  tab: LibraryTab;
  timelineHeight: number;
}

interface State {
  project: Project | null;
  media: MediaItem[];
  mediaMap: MediaMap;
  selection: ops.Ref[];
  past: HistoryEntry[];
  future: HistoryEntry[];
  gesture: { base: Project; label: string; selection: ops.Ref[] } | null;
  coalesce: { key: string; at: number } | null;
  saveState: SaveState;
  view: ViewState;

  setView: (v: Partial<ViewState>) => void;
  setMedia: (media: MediaItem[]) => void;
  open: (project: Project, history?: { past: HistoryEntry[]; future: HistoryEntry[] }) => void;
  /** One undoable change. Changes with the same key in quick succession undo together. */
  edit: <T>(label: string, recipe: (draft: Project) => T, key?: string) => T | undefined;
  /** A drag: every update is applied to the project as it was when the drag began. */
  gestureStart: (label: string) => void;
  gestureUpdate: (recipe: (draft: Project) => void) => void;
  gestureEnd: () => void;
  gestureCancel: () => void;
  undo: () => void;
  redo: () => void;
  select: (refs: ops.Ref[]) => void;
  toggleSelect: (ref: ops.Ref) => void;
}

const HISTORY = 200;
const VIEW_KEY = 'kerf.view';

const defaults: ViewState = { zoom: 80, magnetic: true, snapping: true, safeArea: false, loop: false, tab: 'media', timelineHeight: 320 };

function storedView(): ViewState {
  try {
    return { ...defaults, ...(JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}') as Partial<ViewState>) };
  } catch {
    return defaults;
  }
}

/** Selected things that still exist. */
function existing(project: Project, refs: ops.Ref[]): ops.Ref[] {
  const out = refs.filter((r) => ops.findItem(project, r));
  return out.length === refs.length ? refs : out;
}

/** The newer project's content with the server identity of the current one. */
function withIdentity(content: Project, current: Project): Project {
  return { ...content, id: current.id, version: current.version, createdAt: current.createdAt, updatedAt: current.updatedAt };
}

export const useEditor = create<State>((set, get) => ({
  project: null,
  media: [],
  mediaMap: new Map(),
  selection: [],
  past: [],
  future: [],
  gesture: null,
  coalesce: null,
  saveState: 'saved',
  view: storedView(),

  setView(v) {
    const view = { ...get().view, ...v };
    localStorage.setItem(VIEW_KEY, JSON.stringify(view));
    set({ view });
  },

  setMedia(media) {
    const mediaMap: MediaMap = new Map(media.map((m) => [m.id, m]));
    ops.rememberImages(mediaMap);
    set({ media, mediaMap });
  },

  open(project, history) {
    set({ project, past: history?.past ?? [], future: history?.future ?? [], selection: [], gesture: null, coalesce: null, saveState: 'saved' });
  },

  edit(label, recipe, key) {
    const { project, past, coalesce, selection } = get();
    if (!project || get().gesture) return undefined;
    let result: unknown;
    const next = produce(project, (draft) => {
      result = recipe(draft as Project);
    });
    if (next === project) return result as never;
    const now = Date.now();
    const merge = key !== undefined && coalesce?.key === key && now - coalesce.at < 900 && past.length > 0;
    set({
      project: next,
      past: merge ? past : [...past.slice(-(HISTORY - 1)), { project, label }],
      future: [],
      coalesce: key === undefined ? null : { key, at: now },
      selection: existing(next, selection),
    });
    return result as never;
  },

  gestureStart(label) {
    const { project, selection } = get();
    if (project) set({ gesture: { base: project, label, selection }, coalesce: null });
  },

  gestureUpdate(recipe) {
    const { gesture } = get();
    if (!gesture) return;
    set({ project: produce(gesture.base, (draft) => void recipe(draft as Project)) });
  },

  gestureEnd() {
    const { gesture, project, past, selection } = get();
    if (!gesture || !project) return;
    if (project === gesture.base || JSON.stringify(project) === JSON.stringify(gesture.base)) {
      set({ gesture: null, project: gesture.base });
      return;
    }
    set({
      gesture: null,
      past: [...past.slice(-(HISTORY - 1)), { project: gesture.base, label: gesture.label }],
      future: [],
      selection: existing(project, selection),
    });
  },

  gestureCancel() {
    const { gesture } = get();
    if (gesture) set({ gesture: null, project: gesture.base, selection: gesture.selection });
  },

  undo() {
    const { project, past, future, selection, gesture } = get();
    const entry = past[past.length - 1];
    if (!project || !entry || gesture) return;
    const next = withIdentity(entry.project, project);
    set({ project: next, past: past.slice(0, -1), future: [{ project, label: entry.label }, ...future], selection: existing(next, selection), coalesce: null });
  },

  redo() {
    const { project, past, future, selection, gesture } = get();
    const entry = future[0];
    if (!project || !entry || gesture) return;
    const next = withIdentity(entry.project, project);
    set({ project: next, past: [...past, { project, label: entry.label }], future: future.slice(1), selection: existing(next, selection), coalesce: null });
  },

  select(refs) {
    set({ selection: refs, coalesce: null });
  },

  toggleSelect(ref) {
    const { selection } = get();
    const has = selection.some((r) => r.kind === ref.kind && r.id === ref.id);
    set({ selection: has ? selection.filter((r) => !(r.kind === ref.kind && r.id === ref.id)) : [...selection, ref] });
  },
}));

export const isSelected = (selection: ops.Ref[], kind: ops.ItemKind, id: string) => selection.some((r) => r.kind === kind && r.id === id);

export const editOptions = (): ops.EditOptions => ({ magnetic: useEditor.getState().view.magnetic });

export const durationNow = () => {
  const p = useEditor.getState().project;
  return p ? projectDuration(p) : 0;
};
