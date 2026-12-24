// The state of the editor. Components read it with useEditor(selector); other code uses the plain functions below.
// The project is never changed in place: every change is a new object that shares everything untouched.
import { create } from 'zustand';
import type { MediaLookup } from '@shared/timing';
import type { AnimProp, ExportJob, MediaItem, Project } from '@shared/types';
import { allItems, findItem, findItems, hasEdge, isTrackLocked, normaliseProject, newId, withLinked, type Clipboard, type Ctx, type Edit, type EdgeRef, type StyleSource } from '../edit/ops';
import { isTextEntry } from '../ui/lib/focus';
import { typingMoves } from '../ui/lib/typing';
import { catchUp, replacePresent, type Arrival, type Former } from './history';

export interface Selection {
  /** Selected items. Selecting something else (a transition, keyframe or marker) empties or keeps them as it makes sense. */
  ids: string[];
  /** The one the inspector and the viewer show handles for. */
  primary: string | null;
  /** Id of the clip whose transition is selected. */
  transition: string | null;
  keyframe: { itemId: string; prop: AnimProp; t: number } | null;
  marker: string | null;
  /** The edge or cut that comma, period and E move. With an edge its item is selected as well, with a cut nothing else. */
  edge: EdgeRef | null;
}
export const EMPTY_SELECTION: Selection = { ids: [], primary: null, transition: null, keyframe: null, marker: null, edge: null };

export interface HistoryEntry {
  /** What was done, for people: "Split", "Change volume". */
  label: string;
  project: Project;
  /** Selection the user had in this state. */
  selection: Selection;
  /** ms since 1970 */
  at: number;
  coalesce?: string;
  /** Files this step deleted. Undo brings them back, redo deletes them again. */
  deletedMedia?: string[];
  /** Counts the steps in the order they were made here. */
  nr: number;
  /** How often changes of other people had come in when `project` was made; see history.ts. */
  turn: number;
  older?: Former[];
  /** What came in since then and is not in `project` yet. */
  missed?: Arrival[];
}
export const MAX_HISTORY = 500;

export type SaveStatus = 'saved' | 'saving' | 'unsaved' | 'offline' | 'conflict';
export interface SaveState {
  state: SaveStatus;
  /** Why it could not be saved, for people. */
  message: string | null;
  /** ms since 1970 of the last time the server confirmed a save */
  savedAt: number | null;
  /** With state 'conflict': the project was changed somewhere else, or deleted. */
  conflict: 'changed' | 'deleted' | null;
  /** What was changed here and there in different ways, for people: "Volume of “beach.mp4”". Missing when nobody can tell. */
  contradictions?: string[];
}

/** Remembered in this browser. */
export interface UiSettings {
  snapping: boolean;
  magnet: boolean;
  /** Selecting an item also selects what is linked to it. */
  linked: boolean;
  /** The timeline scrolls along while playing. */
  follow: boolean;
  /** Pixels per second on the timeline. */
  zoom: number;
  /** Open panel of the library, null when closed. */
  panel: string | null;
  /** Seconds a new picture or title lasts. */
  imageLength: number;
  titleLength: number;
}
const DEFAULT_UI: UiSettings = { snapping: true, magnet: true, linked: true, follow: true, zoom: 40, panel: 'media', imageLength: 4, titleLength: 4 };
/** Two days fit into a window. How small a project can really be shown follows from its length: lowestZoom() of the timeline. */
export const MIN_ZOOM = 0.005;
export const MAX_ZOOM = 1500;

export type Tool = 'select' | 'blade' | 'slip';

/** `processing`: all bytes are sent, the server looks into the file. Cancelled uploads leave the list, finished ones when their whole batch is through. */
export type UploadStatus = 'queued' | 'uploading' | 'processing' | 'done' | 'failed';
export interface Upload {
  id: string; name: string;
  /** Bytes. */ size: number; loaded: number;
  status: UploadStatus; error: string | null; mediaId: string | null;
  /** It failed for a reason that can pass, such as a lost connection or a full disk. */
  canRetry?: boolean;
}

export interface Notice {
  id: string; kind: 'info' | 'error'; text: string;
  action?: { label: string; run: () => void };
  /** A new notice with the same key replaces the old one. */
  key?: string;
}

/** What a change may return: the new project, or also what to select. */
export type Change = (project: Project, ctx: Ctx) => Project | Edit;
export interface CommitOptions {
  /** Changes with the same key in quick succession become one undo step: typing, arrow keys. */
  coalesce?: string;
  /** How long "quick" is, in ms. Default 1000. */
  within?: number;
  /** Select these items afterwards. */
  select?: string[];
  /**
   * For what arrives by itself after a while: an upload, a picture from the server, captions. Give what moment() said when it
   * was begun. If the person has done anything since then, or is writing, only the project changes and never the selection.
   * Wait for quiet() first, so a drag that is going on does not break off.
   */
  late?: Moment;
}
/** When something was begun: how much the person had done by then, and in which project. */
export interface Moment { deeds: number; project: string | undefined }
interface Gesture { label: string; start: Project; selection: Selection; /** Only for looking at something: whatever ends it, the project is as before. */ temporary?: boolean }

export interface EditorState {
  /** What openProject is doing. */
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  /** The live connection to the server is up. */
  connected: boolean;
  project: Project | null;
  media: Record<string, MediaItem>;
  /** The media list has arrived at least once. */
  mediaLoaded: boolean;
  /** Order of the media list, oldest first. */
  mediaOrder: string[];
  selection: Selection;
  /** Entry 0 is the project as opened; `historyIndex` is the present one. */
  history: HistoryEntry[];
  historyIndex: number;
  gesture: Gesture | null;
  save: SaveState;
  clipboard: Clipboard | null;
  /** For "Paste attributes". */
  copiedStyle: StyleSource | null;
  ui: UiSettings;
  /** In and out points, in seconds. */
  range: { start: number; end: number } | null;
  tool: Tool;
  uploads: Upload[];
  /** Of all projects. */
  exports: Record<string, ExportJob>;
  notices: Notice[];
}

const inBrowser = typeof window !== 'undefined';

function readUi(): UiSettings {
  try {
    const saved = JSON.parse(localStorage.getItem('rushes.editor') ?? '{}') as Record<string, unknown>;
    const fits = Object.entries(saved).filter(([k, v]) => k in DEFAULT_UI && (typeof v === typeof DEFAULT_UI[k as keyof UiSettings] || (k === 'panel' && v === null)));
    return { ...DEFAULT_UI, ...Object.fromEntries(fits) };
  } catch { return DEFAULT_UI; }
}

const initial = (): EditorState => ({
  status: 'idle', error: null, connected: true, project: null, media: {}, mediaLoaded: false, mediaOrder: [], selection: EMPTY_SELECTION, history: [], historyIndex: -1, gesture: null,
  save: { state: 'saved', message: null, savedAt: null, conflict: null }, clipboard: null, copiedStyle: null, ui: readUi(), range: null, tool: 'select', uploads: [], exports: {}, notices: [],
});

export const useEditor = create<EditorState>()(initial);
const { getState: get, setState: set } = useEditor;

/** For tests. */
export const resetEditor = (): void => set(initial(), true);

// ---------------------------------------------------------------- reading

export const getProject = (): Project | null => get().project;
export const getMedia = (id: string): MediaItem | undefined => get().media[id];
/** Always reads the present media, so it can be kept. */
export const mediaLookup: MediaLookup = getMedia;
export const mediaList = (s: Pick<EditorState, 'media' | 'mediaOrder'> = get()): MediaItem[] => s.mediaOrder.map((id) => s.media[id]).filter((m) => m !== undefined);
export const editCtx = (): Ctx => { const { magnet, imageLength, titleLength } = get().ui; return { media: mediaLookup, magnet, imageLength, titleLength }; };
export const getSelectedItems = () => { const { project, selection } = get(); return project ? findItems(project, selection.ids) : []; };
export const getPrimaryItem = () => { const { project, selection } = get(); return project && selection.primary ? findItem(project, selection.primary) : undefined; };
/** The project without a running drag: this is what gets saved. */
export const committedProject = (s: EditorState = get()): Project | null => s.history[s.historyIndex]?.project ?? null;
export const canUndo = (s: EditorState = get()): boolean => s.historyIndex > 0;
export const canRedo = (s: EditorState = get()): boolean => s.historyIndex < s.history.length - 1;

// ---------------------------------------------------------------- what the person does

/** Counts every key, press and drop, and every change of the selection, the tool and the project that did not arrive by itself. */
let deeds = 0, arriving = false;
useEditor.subscribe((s, before) => { if (!arriving && (s.selection !== before.selection || s.tool !== before.tool || s.gesture !== before.gesture || s.history !== before.history)) deeds++; });
if (inBrowser) for (const type of ['keydown', 'pointerdown', 'click', 'input', 'drop']) window.addEventListener(type, (e) => { if (!(e as KeyboardEvent).repeat) deeds++; }, { capture: true, passive: true });

/** To be kept when something is begun that takes a while; see `late` of commit(). */
export const moment = (): Moment => ({ deeds, project: get().project?.id });
function byItself<T>(change: () => T): T {
  arriving = true;
  try { return change(); } finally { arriving = false; }
}
/** What is written depends on what is selected, in the picture as in the inspector. Only a search does not. */
const isWriting = (): boolean => inBrowser && isTextEntry(document.activeElement) && !document.activeElement!.matches('[type="search"]');

// ---------------------------------------------------------------- selection

/** Leaves out what no longer exists. Returns the same object when nothing is missing. */
function prune(sel: Selection, p: Project): Selection {
  const ids = sel.ids.every((id) => findItem(p, id)) ? sel.ids : sel.ids.filter((id) => findItem(p, id));
  const primary = sel.primary && ids.includes(sel.primary) ? sel.primary : ids.at(-1) ?? null;
  const transition = sel.transition && p.clips.some((c) => c.id === sel.transition && c.transition) ? sel.transition : null;
  const marker = sel.marker && p.markers?.some((m) => m.id === sel.marker) ? sel.marker : null;
  const k = sel.keyframe, item = k && findItem(p, k.itemId)?.item;
  const list = item && 'keyframes' in item ? item.keyframes?.[k.prop] : undefined;
  const keyframe = k && list?.some((x) => Math.abs(x.t - k.t) < 1e-3) ? k : null;
  const edge = sel.edge && hasEdge(p, sel.edge) ? sel.edge : null;
  if (ids === sel.ids && primary === sel.primary && transition === sel.transition && marker === sel.marker && keyframe === sel.keyframe && edge === sel.edge) return sel;
  return { ids, primary, transition, keyframe, marker, edge };
}

export interface SelectOptions { mode?: 'replace' | 'add' | 'toggle'; primary?: string; /** Also select linked items. Default: the setting. */ linked?: boolean }

/** Selects items. Items on locked tracks cannot be selected. */
export function select(ids: Iterable<string>, o: SelectOptions = {}): void {
  const { project: p, selection, ui } = get();
  if (!p) return;
  const asked = [...ids], wanted = (o.linked ?? ui.linked ? withLinked(p, asked) : asked).filter((id) => { const x = findItem(p, id); return x && !isTrackLocked(p, x.track); });
  const before = o.mode === 'add' || o.mode === 'toggle' ? selection.ids : [];
  const removing = o.mode === 'toggle' && asked.every((id) => before.includes(id));
  const next = removing ? before.filter((id) => !wanted.includes(id)) : [...new Set([...before, ...wanted])];
  const primary = o.primary ?? (removing ? selection.primary : asked.at(-1)) ?? null;
  set({ selection: prune({ ...EMPTY_SELECTION, ids: next, primary }, p) });
}
export const clearSelection = (): void => { if (get().selection !== EMPTY_SELECTION) set({ selection: EMPTY_SELECTION }); };
export const selectAll = (): void => { const { project } = get(); if (project) select(allItems(project).map((x) => x.id)); };
export const selectTransition = (clipId: string): void => set({ selection: { ...EMPTY_SELECTION, transition: clipId } });
export const selectMarker = (id: string): void => set({ selection: { ...EMPTY_SELECTION, marker: id } });
/** Selects an edge of an item, or with 'cut' the cut at its start. Nothing happens on locked tracks. */
export function selectEdge(id: string, edge: EdgeRef['edge']): void {
  const { project: p } = get(), x = p && findItem(p, id), ref: EdgeRef = { id, edge };
  if (!x || isTrackLocked(p, x.track) || !hasEdge(p, ref)) return;
  if (edge === 'cut') { set({ selection: { ...EMPTY_SELECTION, edge: ref } }); return; }
  select([id]);
  set((s) => ({ selection: { ...s.selection, edge: ref } }));
}
/** The item stays selected, so its curves stay visible. */
export const selectKeyframe = (itemId: string, prop: AnimProp, t: number): void =>
  set((s) => ({ selection: { ...EMPTY_SELECTION, ids: s.selection.ids.includes(itemId) ? s.selection.ids : [itemId], primary: itemId, keyframe: { itemId, prop, t } } }));

// ---------------------------------------------------------------- changing the project

const unpack = (r: Project | Edit): { project: Project; select?: string[] } => ('project' in r ? r : { project: r });
/** What operations say about their result. Of a drag only what the last step said counts. */
let said: string[] = [];
const listening = (): Ctx => { said = []; return { ...editCtx(), tell: (text) => { if (!said.includes(text)) said.push(text); } }; };
function passOn(): void {
  if (said.length) notify({ kind: 'info', text: said.join(' '), key: 'edit' });
  said = [];
}
const chosen = (ids: string[], before: Selection, p: Project): Selection => prune({ ...EMPTY_SELECTION, ids, primary: ids.includes(before.primary ?? '') ? before.primary : ids.at(-1) ?? null }, p);

/**
 * Completes every step that is made here before it goes into the history, such as the volume of music that follows the
 * speech. Gets the states before and after the step and returns the second one, or a changed copy. null: nothing does.
 */
export const completeSteps = (fn: ((before: Project, after: Project) => Project) | null): void => { complete = fn; };
let complete: ((before: Project, after: Project) => Project) | null = null;
/** The same for the present step when something was not known in time. Undo still leads to the state before it. */
export function completePresent(change: (p: Project) => Project): void {
  const s = get(), present = s.history[s.historyIndex], project = present && !s.gesture ? change(present.project) : null;
  if (project && project !== present.project) byItself(() => set({ project, history: s.history.with(s.historyIndex, { ...present, project, nr: ++steps }) }));
}

let steps = 0;
/** `nr` of the present step. */
export const presentStep = (s: EditorState = get()): number => s.history[s.historyIndex]?.nr ?? 0;
/**
 * What can be redone once the present step has been changed: nothing, except when that took typing back. The step then gets
 * its old text again, and a field that goes away together with its title takes its own memory of what was typed with it.
 */
function typedAhead({ history, historyIndex: i }: EditorState): HistoryEntry[] {
  const moves = typingMoves();
  if (moves !== 'undo') return moves ? history.slice(i + 2) : [];
  const { older: _, missed: __, ...typed } = history[i];
  return [{ ...typed, label: 'Type text' }, ...history.slice(i + 1)];
}
/** Puts a new state on top of the history. What could be redone is gone then. */
function push(entry: Omit<HistoryEntry, 'at' | 'selection' | 'nr' | 'turn' | 'older' | 'missed'>, selection: Selection, merge: boolean): void {
  const s = get(), i = s.historyIndex, last = s.history[i], at = Date.now();
  // The step before needs the present one to follow what others did, and that is about to be replaced.
  const kept = (merge ? catchUp(s.history, i, i - 1, mediaLookup) : s.history).slice(0, i + 1);
  if (merge) kept.pop();
  // The state before remembers what is selected right now, so undo brings that back.
  else if (last) kept[kept.length - 1] = { ...last, selection: s.gesture?.selection ?? s.selection };
  const ahead = merge ? typedAhead(s) : [], history = [...kept, { ...entry, selection, at, nr: ++steps, turn: last?.turn ?? 0 }, ...ahead].slice(-MAX_HISTORY);
  set({ project: entry.project, selection, history, historyIndex: history.length - 1 - ahead.length, gesture: null });
}

/**
 * Makes one change with one undo step. `label` says what happened ("Split", "Change volume").
 * Returns false when the change did nothing.
 */
export function commit(label: string, change: Change, o: CommitOptions = {}): boolean {
  if (o.late) { const { late, ...rest } = o; return byItself(() => put(label, change, rest, late.deeds !== deeds || isWriting())); }
  return put(label, change, o, false);
}
function put(label: string, change: Change, o: Omit<CommitOptions, 'late'>, keepsSelection: boolean): boolean {
  if (get().gesture) end();
  const s = get();
  if (!s.project) return false;
  const { project: made, select: ids } = unpack(change(s.project, listening()));
  const project = made === s.project ? made : complete?.(s.project, made) ?? made;
  const wanted = keepsSelection ? undefined : o.select ?? ids;
  const selection = wanted ? chosen(wanted, s.selection, project) : prune(s.selection, project);
  if (project === s.project) { if (wanted) set({ selection }); return false; }
  const last = s.history[s.historyIndex];
  const merge = !!o.coalesce && s.historyIndex > 0 && last.coalesce === o.coalesce && Date.now() - last.at < (o.within ?? 1000);
  push({ label, project, ...(o.coalesce ? { coalesce: o.coalesce } : {}) }, selection, merge);
  passOn();
  return true;
}

/**
 * Starts a drag. All updates until end() are one undo step. With `temporary` nothing is kept: a preview of a font or a
 * comparison ends by itself as soon as anything else changes the project.
 */
export function begin(label: string, o: { temporary?: boolean } = {}): void {
  if (get().gesture) end();
  const { project, selection } = get();
  if (project) set({ gesture: { label, start: project, selection, ...(o.temporary ? { temporary: true } : {}) } });
}
/** Shows a step of the drag. `change` always gets the project as it was at the start, so nothing adds up. */
export function update(change: Change): void {
  const { gesture, selection } = get();
  if (!gesture) return;
  const { project, select: ids } = unpack(change(gesture.start, listening()));
  set({ project, selection: ids ? chosen(ids, selection, project) : prune(selection, project) });
}
export function end(): void {
  const { gesture, project, selection } = get();
  if (!gesture || !project) return;
  if (gesture.temporary) cancel();
  else if (project === gesture.start) set({ gesture: null });
  else { push({ label: gesture.label, project: complete?.(gesture.start, project) ?? project }, selection, false); passOn(); }
}
/** Puts everything back as it was before begin(). */
export function cancel(): void {
  const { gesture, selection } = get();
  if (gesture) set({ project: gesture.start, selection: gesture.temporary ? prune(selection, gesture.start) : gesture.selection, gesture: null });
}

/** Goes to any state in the history. */
export function jumpTo(index: number): void {
  if (get().gesture) cancel();
  const s = get();
  if (!s.history[index] || index === s.historyIndex) return;
  const history = [...catchUp(s.history, s.historyIndex, index, mediaLookup)], entry = history[index];
  history[s.historyIndex] = { ...history[s.historyIndex], selection: s.selection };
  set({ history, historyIndex: index, project: entry.project, selection: prune(entry.selection, entry.project) });
}
/** Takes back a drag that is going on, otherwise the last step. A temporary gesture only shows something and does not count. */
export const undo = (): void => { if (isDragging()) cancel(); else jumpTo(get().historyIndex - 1); };
export const redo = (): void => { if (!isDragging()) jumpTo(get().historyIndex + 1); };
const isDragging = (): boolean => { const { gesture } = get(); return !!gesture && !gesture.temporary; };

/** Adds a step that changes no project data but can be undone: files that were deleted. */
export const pushDeletedMedia = (label: string, ids: string[]): void => {
  const { project, selection } = get();
  if (project) push({ label, project, deletedMedia: ids }, selection, false);
};
/** Marks the present step as one that also deletes files. */
export const markDeletedMedia = (ids: string[]): void => set((s) => ({ history: s.history.map((h, i) => (i === s.historyIndex ? { ...h, deletedMedia: ids } : h)) }));
/** This file could not be deleted, so no step claims it any more. */
export const unmarkDeletedMedia = (id: string): void => set((s) => ({ history: s.history.map((h) => (h.deletedMedia?.includes(id) ? { ...h, deletedMedia: h.deletedMedia.filter((x) => x !== id) } : h)) }));

/** Shows a project from the server with a new history. */
export function loadProject(raw: Project): Project {
  const project = normaliseProject(raw);
  set({ project, selection: EMPTY_SELECTION, history: [{ label: 'Opened', project, selection: EMPTY_SELECTION, at: Date.now(), nr: ++steps, turn: 0 }], historyIndex: 0, gesture: null, range: null, status: 'ready', error: null });
  return project;
}
/** Shows another state of the same project, for instance from another tab. The step can be undone; equal ones in a row are one step. */
export function replaceProject(raw: Project, label: string): Project {
  if (get().gesture) cancel();
  const s = get(), project = normaliseProject(raw), coalesce = `replace:${label}`;
  push({ label, project, coalesce }, prune(s.selection, project), s.historyIndex > 0 && s.history[s.historyIndex].coalesce === coalesce);
  return project;
}
/**
 * Shows the present state together with what others changed. That is no step of its own: undo goes on with what was done here.
 * `arrival` says what they changed when there are own steps that they did not have. Not during a drag.
 */
export function takeIn(raw: Project, arrival?: Arrival): Project {
  const s = get(), project = normaliseProject(raw);
  byItself(() => set({ project, history: replacePresent(s.history, s.historyIndex, project, mediaLookup, arrival), selection: prune(s.selection, project) }));
  return project;
}
/** Goes on with the same work and its history as another project. */
export function continueAs(id: string, name: string): Project {
  if (get().gesture) end();
  const s = get(), as = <T extends { project: Project }>(x: T): T => ({ ...x, project: { ...x.project, id, name } });
  const history = s.history.map((h) => ({ ...as(h), ...(h.older ? { older: h.older.map(as) } : {}) })), { project } = history[s.historyIndex];
  set({ history, project });
  return project;
}
/** Nothing is open any more. */
export const unloadProject = (error: string | null = null): void =>
  set({ project: null, selection: EMPTY_SELECTION, history: [], historyIndex: -1, gesture: null, range: null, status: error ? 'error' : 'idle', error, save: initial().save });

// ---------------------------------------------------------------- the rest

export function setUi(patch: Partial<UiSettings>): void {
  const ui = { ...get().ui, ...patch };
  ui.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, ui.zoom));
  set({ ui });
  try { if (inBrowser) localStorage.setItem('rushes.editor', JSON.stringify(ui)); } catch { /* storage full or blocked: the setting still holds until the page closes */ }
}
export const setTool = (tool: Tool): void => set({ tool });
export const setRange = (range: { start: number; end: number } | null): void => set({ range: range && range.end > range.start ? range : null });

export const setMedia = (list: MediaItem[]): void => set({ media: Object.fromEntries(list.map((m) => [m.id, m])), mediaOrder: list.map((m) => m.id), mediaLoaded: true });
/** Adds or updates a file; a new one goes before `before`, or to the end. */
export function putMedia(item: MediaItem, before?: string | null): void {
  set((s) => {
    const media = { ...s.media, [item.id]: item };
    if (before === undefined && s.media[item.id]) return { media };
    const order = s.mediaOrder.filter((id) => id !== item.id), at = before ? order.indexOf(before) : -1;
    order.splice(at < 0 ? order.length : at, 0, item.id);
    return { media, mediaOrder: order };
  });
}
/** Takes in a file from an answer. Events may have been faster and know more about it already. */
export const addMediaItem = (item: MediaItem, before?: string | null): void => putMedia(getMedia(item.id) ?? item, before);
export const dropMedia = (ids: string[]): void => set((s) => {
  const gone = new Set(ids);
  if (!s.mediaOrder.some((id) => gone.has(id))) return s;
  return { media: Object.fromEntries(Object.entries(s.media).filter(([id]) => !gone.has(id))), mediaOrder: s.mediaOrder.filter((id) => !gone.has(id)) };
});

const stage = (j: ExportJob) => (j.status === 'queued' ? 0 : j.status === 'running' ? 1 + j.progress : 3);
export const isExportOver = (j: ExportJob): boolean => stage(j) === 3;
/** Answers and events can overtake each other; an export never goes back. */
export const putExport = (job: ExportJob): void => set((s) => {
  const known = s.exports[job.id];
  return known && stage(known) > stage(job) ? s : { exports: { ...s.exports, [job.id]: job } };
});
export const dropExport = (id: string): void => set((s) => {
  if (!s.exports[id]) return s;
  const { [id]: _, ...exports } = s.exports;
  return { exports };
});
export const setExports = (jobs: ExportJob[]): void => set({ exports: Object.fromEntries(jobs.map((j) => [j.id, j])) });

/** Tells people something. The UI shows notices as toasts and takes them away. */
export function notify(notice: Omit<Notice, 'id'>): string {
  const id = newId();
  set((s) => ({ notices: [...s.notices.filter((n) => !notice.key || n.key !== notice.key), { ...notice, id }] }));
  return id;
}
export const dismissNotice = (id: string): void => set((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));

if (inBrowser) {
  // Another tab changed a setting; the zoom stays each tab's own.
  window.addEventListener('storage', (e) => { if (e.key === 'rushes.editor') set((s) => ({ ui: { ...readUi(), zoom: s.ui.zoom, panel: s.ui.panel } })); });
}
