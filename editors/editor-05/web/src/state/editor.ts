import type { Clip, ExportDetails, MediaItem, Project, Saved } from '../../../shared/model/types.ts';
import { heardOf } from '../../../shared/timeline/clip.ts';
import { touchedLock } from '../edit/locks.ts';
import { followSounds } from '../edit/marks.ts';
import { mergeProjects } from '../edit/merge.ts';
import { entryOf, trackName, withoutLost, type Item, type Row } from '../edit/model.ts';
import { normalize, settle, type Copied, type Mode } from '../edit/ops.ts';
import { newId } from '../lib/id.ts';
import { shallow, Store, useStore } from '../lib/store.ts';

/** The whole state of the editor, and the undo history. */

export type Tool = 'select' | 'trim' | 'blade' | 'hand';
export type PanelId = 'media' | 'audio' | 'script' | 'text' | 'captions' | 'shapes' | 'transitions' | 'effects' | 'looks';
export type SavePhase = 'new' | 'saved' | 'dirty' | 'saving' | 'offline' | 'conflict' | 'error';

export interface Upload {
  id: string;
  name: string;
  size: number;
  progress: number;
  state: 'waiting' | 'sending' | 'checking' | 'failed';
  error?: string;
  /** Picture made in the browser while the file is on its way. */
  preview?: string;
}

export interface Toast {
  id: string;
  kind: 'info' | 'good' | 'bad';
  text: string;
  action?: { label: string; run: () => void };
}

export type Dialog =
  | { kind: 'export' }
  | { kind: 'projects' }
  | { kind: 'shortcuts' }
  | { kind: 'commands' }
  | { kind: 'history' }
  | { kind: 'settings' }
  | { kind: 'conflict'; theirs: Project }
  | { kind: 'record'; what: 'voice' | 'camera' | 'screen' }
  | { kind: 'silence'; id: string }
  | { kind: 'replace'; items: readonly string[] }
  | { kind: 'transcribe' }
  | { kind: 'name'; title: string; text: string; value: string; action: string; run: (name: string) => void }
  | { kind: 'confirm'; title: string; text: string; action: string; danger?: boolean; run: () => void };

/** What somebody is about to mark in the picture, so that it is followed. */
export type Marking =
  /** These items go along with it, or the area of this effect. */
  | { kind: 'follow'; items: readonly string[] }
  | { kind: 'area'; item: string; effect: string }
  /** It is hidden, kept in its place, or only followed. Without a clip, that is the one under the mark. */
  | { kind: 'hide' | 'hold' | 'title' | 'add'; item: string | null }
  /** The camera comes closer to it. */
  | { kind: 'zoom' }
  /** It had been lost, or mixed up with something else. */
  | { kind: 'again'; thing: string };

export interface Step {
  label: string;
  before: Project;
  after: Project;
  selectedBefore: ReadonlySet<string>;
  selectedAfter: ReadonlySet<string>;
  at: number;
  key?: string;
}

export interface State {
  phase: 'loading' | 'ready' | 'missing' | 'error';
  problem: string;
  doc: Project;
  /** False until the project exists on the server. */
  stored: boolean;
  media: ReadonlyMap<string, MediaItem>;
  uploads: readonly Upload[];
  past: readonly Step[];
  future: readonly Step[];
  save: SavePhase;
  saveError: string;

  selection: ReadonlySet<string>;
  /** Selected transition, named after the clip it leads into. */
  cut: string | null;
  panel: PanelId;
  panelOpen: boolean;
  tool: Tool;
  magnet: boolean;
  link: boolean;
  snap: boolean;
  skim: boolean;
  loop: boolean;
  /** Timeline scale in pixels per second. */
  zoom: number;
  /** Height of the tracks. */
  rows: 's' | 'm' | 'l';
  range: { from: number | null; to: number | null };
  clipboard: readonly Copied[];
  dialog: Dialog | null;
  toasts: readonly Toast[];
  exports: readonly ExportDetails[];
  /** Designs, looks and caption styles for all projects. */
  saved: readonly Saved[];
  /** Title that is being typed in the picture. */
  typing: string | null;
  /** Key the user is on in the inspector, so the viewer can show its handles. */
  handles: 'box' | 'crop' | 'mask' | 'zoom' | 'none' | `area:${string}`;
  /** Clip whose background colour is being picked in the picture. */
  picking: string | null;
  marking: Marking | null;
  viewerZoom: number | 'fit';
  guides: boolean;
  /** Small pictures of all cameras below the viewer, where a scene has several. */
  cameras: boolean;
  /** The server can turn speech into text. */
  speech: boolean;
  /** File from the library that the viewer shows instead of the project, and the part of it to use. */
  source: { id: string; from: number; to: number } | null;
}

export const blankProject = (): Project => ({ id: '', version: 0, name: 'Untitled video', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [] });

const kept = (): Partial<State> => {
  try {
    const saved = JSON.parse(localStorage.getItem('kerf:view') ?? '{}') as Partial<State>;
    const pick: Partial<State> = {};
    for (const key of ['magnet', 'link', 'snap', 'skim', 'guides', 'cameras'] as const) if (typeof saved[key] === 'boolean') pick[key] = saved[key];
    if (saved.rows && 'sml'.includes(saved.rows)) pick.rows = saved.rows;
    return pick;
  } catch { return {}; }
};

export const store = new Store<State>({
  phase: 'loading', problem: '', doc: blankProject(), stored: false, media: new Map(), uploads: [], past: [], future: [], save: 'new', saveError: '',
  selection: new Set(), cut: null, panel: 'media', panelOpen: true, tool: 'select', magnet: true, link: true, snap: true, skim: false, loop: false, zoom: 60, rows: 'm', range: { from: null, to: null },
  clipboard: [], dialog: null, toasts: [], exports: [], saved: [], typing: null, handles: 'box', picking: null, marking: null, viewerZoom: 'fit', guides: false, cameras: true, speech: false, source: null, ...kept(),
});

store.subscribe(() => {
  const { magnet, link, snap, skim, guides, cameras, rows } = store.get();
  try { localStorage.setItem('kerf:view', JSON.stringify({ magnet, link, snap, skim, guides, cameras, rows })); } catch { /* private window */ }
});

export const useEditor = <S>(select: (s: State) => S): S => useStore(store, select);
export const useEditorShallow = <S>(select: (s: State) => S): S => useStore(store, select, shallow);

export const doc = (): Project => store.get().doc;
export const mediaOf = (id: string): MediaItem | undefined => store.get().media.get(id);
/** The file whose sound is heard with an item. For parts of a scene this can be another one than the file that is seen. */
export const heardIn = (item: Item): MediaItem | undefined => ('mediaId' in item ? mediaOf(heardOf(item).mediaId) : undefined);
export const mode = (): Mode => ({ magnet: store.get().magnet, link: store.get().link });

// ---- changes and undo -------------------------------------------------------------

const MOST_STEPS = 400;
const TOGETHER = 900;

/** `held` is the locked track that would not let something happen. */
let gesture: { base: Project; selection: ReadonlySet<string>; cut: string | null; held?: Row } | null = null;
export const isDragging = (): boolean => gesture !== null;

const existing = (p: Project, ids: ReadonlySet<string>): ReadonlySet<string> => {
  const left = [...ids].filter((id) => entryOf(p, id));
  return left.length === ids.size ? ids : new Set(left);
};

function push(label: string, before: Project, after: Project, selectedBefore: ReadonlySet<string>, selectedAfter: ReadonlySet<string>, key?: string): void {
  store.set((s) => {
    const last = s.past.at(-1);
    const now = Date.now();
    const step: Step = key && last?.key === key && now - last.at < TOGETHER && s.future.length === 0
      ? { ...last, after, selectedAfter, at: now }
      : { label, before, after, selectedBefore, selectedAfter, at: now, key };
    const past = step.before === last?.before ? [...s.past.slice(0, -1), step] : [...s.past.slice(-MOST_STEPS), step];
    return { doc: after, past, future: [], selection: selectedAfter, cut: s.cut && entryOf(after, s.cut) ? s.cut : null };
  });
}

export interface EditOptions {
  /** Changes with the same key that follow quickly become one undo step. */
  key?: string;
  select?: Iterable<string>;
  /** Changes the whole project, so it also counts for what lies on locked tracks. */
  evenLocked?: boolean;
}

const tellLocked = (row: Row): void => toast(`The track “${trackName(row)}” is locked, so nothing was changed.`);

const changed = (p: Project, change: (p: Project) => Project): Project => followSounds(p, normalize(change(p), mediaOf));

/** The only way to change the project outside of a drag. Returns false if a locked track was in the way. */
export function edit(label: string, change: (p: Project) => Project, options: EditOptions = {}): boolean {
  const s = store.get();
  const after = changed(s.doc, change);
  const held = options.evenLocked ? null : touchedLock(s.doc, after);
  if (held) { tellLocked(held); return false; }
  const selected = existing(after, options.select ? new Set(options.select) : s.selection);
  if (after === s.doc) {
    if (selected !== s.selection) store.set({ selection: selected });
    return true;
  }
  push(label, s.doc, after, s.selection, selected, options.key);
  return true;
}

/** During a drag the project changes all the time, but it becomes a single undo step. */
export function beginDrag(): void {
  const { doc: base, selection, cut } = store.get();
  gesture = { base, selection, cut };
}

export function drag(change: (base: Project) => Project, select?: Iterable<string>): void {
  if (!gesture) return;
  let next = changed(gesture.base, change);
  const held = touchedLock(gesture.base, next);
  gesture.held = held ?? undefined;
  if (held) next = gesture.base;
  store.set({ doc: next, ...(select ? { selection: existing(next, new Set(select)) } : {}) });
}

export function endDrag(label: string, select?: Iterable<string>): void {
  if (!gesture) return;
  const { base, selection, held } = gesture;
  gesture = null;
  const s = store.get();
  if (JSON.stringify(s.doc) === JSON.stringify(base)) {
    store.set({ doc: base });
    if (held) tellLocked(held);
    return;
  }
  push(label, base, s.doc, selection, existing(s.doc, select ? new Set(select) : s.selection));
}

export function cancelDrag(): void {
  if (!gesture) return;
  const { base, selection, cut } = gesture;
  gesture = null;
  store.set({ doc: base, selection, cut });
}

/** Files that were deleted meanwhile do not come back, and neither can what needs them. */
export function present(p: Project): Project {
  const left = withoutLost(p, (id) => !!mediaOf(id));
  if (left !== p) toast('A file was deleted in the meantime, so what was made from it cannot come back.', 'bad');
  return left;
}

export function undo(): void {
  if (gesture) { cancelDrag(); return; }
  const { past, future } = store.get();
  const step = past.at(-1);
  if (!step) return;
  const before = present(step.before);
  store.set({ doc: before, past: past.slice(0, -1), future: [step, ...future], selection: existing(before, step.selectedBefore), cut: null, typing: null });
}

export function redo(): void {
  if (gesture) return;
  const { past, future } = store.get();
  const step = future[0];
  if (!step) return;
  const after = present(step.after);
  store.set({ doc: after, past: [...past, { ...step, key: undefined }], future: future.slice(1), selection: existing(after, step.selectedAfter), cut: null, typing: null });
}

/**
 * Takes over what somebody else changed. It also goes into all steps that can
 * be undone, so undo only takes back what was done in this window.
 */
export function absorb(next: Project): void {
  const { doc: old, past, future } = store.get();
  const known = new Map<Project, Project>([[old, next]]);
  const under = (p: Project): Project => {
    let q = known.get(p);
    if (!q) known.set(p, q = settle(mergeProjects(old, p, next)));
    return q;
  };
  const moved = (step: Step): Step => ({ ...step, before: under(step.before), after: under(step.after) });
  store.set((s) => ({ doc: next, past: past.map(moved), future: future.map(moved), selection: existing(next, s.selection), cut: s.cut && entryOf(next, s.cut) ? s.cut : null }));
}

/** Shows a project that was just loaded. Older steps do not fit to it. */
export function openDoc(p: Project, stored: boolean): void {
  gesture = null;
  store.set({ doc: settle(p), stored, past: [], future: [], selection: new Set(), cut: null, typing: null, marking: null, range: { from: null, to: null } });
}

/** Shows a file from the library in the viewer, to pick a part of it. */
export function openSource(id: string): void {
  const media = mediaOf(id);
  if (!media) return;
  store.set((s) => ({ source: s.source?.id === id ? s.source : { id, from: 0, to: media.duration ?? 5 }, typing: null, marking: null }));
}

// ---- selection ------------------------------------------------------------------------

export function select(ids: Iterable<string>, add = false): void {
  const { selection } = store.get();
  const next = new Set(add ? selection : []);
  for (const id of ids) {
    if (add && selection.has(id)) next.delete(id);
    else next.add(id);
  }
  store.set({ selection: next, cut: null, handles: 'box', picking: null, marking: null });
}
export const selectCut = (id: string | null): void => store.set({ cut: id, selection: new Set(), handles: 'box', picking: null, marking: null });

export const selectedClip = (s: State): Clip | null => {
  if (s.selection.size !== 1) return null;
  const e = entryOf(s.doc, [...s.selection][0]);
  return e && (e.list === 'clips' || e.list === 'overlays') ? (e.item as Clip) : null;
};

// ---- messages ----------------------------------------------------------------------------

export function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action'], seconds = action ? 8 : kind === 'bad' ? 7 : 3.5): void {
  const id = newId('m');
  store.set((s) => ({ toasts: [...s.toasts.filter((t) => t.text !== text).slice(-3), { id, kind, text, action }] }));
  setTimeout(() => dismiss(id), seconds * 1000);
}
export const dismiss = (id: string): void => store.set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
export const openDialog = (dialog: Dialog): void => store.set({ dialog });
export const closeDialog = (): void => store.set({ dialog: null });
