import { useSyncExternalStore } from 'react';
import type { MediaItem, Project } from '../../shared/types.ts';
import { api, ApiError, type LibItem } from './api.ts';
import { blankProject, getItem, LISTS, items, keyOf } from './ops.ts';

export type Panel = 'media' | 'audio' | 'text' | 'captions' | 'elements' | 'looks' | 'transitions';
export interface Upload { id: string; name: string; progress: number; error?: string; abort: () => void }
export interface Toast { id: number; text: string; kind: 'info' | 'error' | 'ok'; action?: { label: string; run: () => void } }
export interface State {
  project: Project; sel: string[]; save: 'saved' | 'dirty' | 'saving' | 'offline' | 'conflict' | 'new';
  library: LibItem[]; libraryReady: boolean; uploads: Upload[]; panel: Panel; dialog: null | { kind: string; [k: string]: any };
  pps: number; snap: boolean; magnet: boolean; loop: boolean; toasts: Toast[]; canUndo: boolean; canRedo: boolean; undoLabel: string; safe: boolean; editingTitle: string | null; quality: number; opened: number; leaving: string[];
}
const pref = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem('offcut.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } };
export const setPref = (k: string, v: unknown) => { try { localStorage.setItem('offcut.' + k, JSON.stringify(v)); } catch { /* storage is optional */ } };

let state: State = {
  project: { id: '', version: 0, ...blankProject() } as Project, sel: [], save: 'new', library: [], libraryReady: false, uploads: [], panel: 'media', dialog: null,
  pps: 60, snap: pref('snap', true), magnet: pref('magnet', true), loop: false, toasts: [], canUndo: false, canRedo: false, undoLabel: '', safe: false, editingTitle: null, quality: pref('quality', 1), opened: 0, leaving: [],
};
const subs = new Set<() => void>();
export const get = () => state;
export function set(s: Partial<State>) { state = { ...state, ...s }; for (const f of subs) f(); }
export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useStore<T>(sel: (s: State) => T): T { return useSyncExternalStore(subscribe, () => sel(state)); }

export const mediaById = (id: string): LibItem | undefined => state.library.find((m) => m.id === id);
export const isImage = (id: string) => mediaById(id)?.type === 'image';
export const lookup = (id: string): MediaItem | undefined => mediaById(id);

/** Take files out of the library. The server deletes them a few seconds later, so it can be undone. */
export function deleteFiles(ids: string[]) {
  ids = ids.filter((id) => !state.leaving.includes(id)); const used = new Set([...state.project.clips, ...(state.project.overlays || []), ...state.project.audio].map((c) => c.mediaId)), go = ids.filter((id) => !used.has(id));
  if (go.length < ids.length) toast(ids.length > 1 ? 'Files that are used in this project were kept.' : 'This file is used in this project. Remove its clips first.', 'error');
  if (!go.length) return; const back = () => set({ leaving: state.leaving.filter((id) => !go.includes(id)) }); set({ leaving: [...state.leaving, ...go] });
  const t = setTimeout(async () => { for (const id of go) try { await api.deleteMedia(id); } catch (e) { fail(e); } await refreshLibrary(); back(); }, 7000);
  toast(go.length > 1 ? `${go.length} files deleted` : `“${mediaById(go[0])?.name}” was deleted`, 'info', { label: 'Undo', run: () => { clearTimeout(t); back(); } });
}

let tid = 0;
export function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action']) {
  const t = { id: ++tid, text, kind, action }; set({ toasts: [...state.toasts.filter((x) => x.text !== text).slice(-3), t] });
  setTimeout(() => set({ toasts: state.toasts.filter((x) => x.id !== t.id) }), kind === 'error' || action ? 8000 : 3200);
}
export const fail = (e: any) => { if (e?.status !== -1) toast(e?.message || String(e), 'error'); };

// ---- undo --------------------------------------------------------------
interface Step { p: Project; sel: string[]; label: string }
let undoStack: Step[] = [], redoStack: Step[] = [], lastMerge = '', lastAt = 0;
const marks = () => ({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0, undoLabel: undoStack.at(-1)?.label || '' });
const cleanSel = (p: Project, sel: string[]) => sel.filter((k) => (k.startsWith('transition:') ? p.clips.find((c) => c.id === k.slice(11))?.transition : getItem(p, k)));

/** Every change goes through here. Same `merge` key in quick succession = one undo step. */
export function edit(label: string, f: (p: Project) => Project, opt: { merge?: string; sel?: string[] } = {}) {
  const p = f(state.project); if (p === state.project) { if (opt.sel) set({ sel: opt.sel }); return; }
  const now = Date.now();
  if (!(opt.merge && opt.merge === lastMerge && now - lastAt < 1200)) { undoStack.push({ p: state.project, sel: state.sel, label }); if (undoStack.length > 300) undoStack.shift(); }
  lastMerge = opt.merge || ''; lastAt = now; redoStack = [];
  set({ project: p, sel: cleanSel(p, opt.sel || state.sel), ...marks() }); changed();
}
/** A drag: many previews, one undo step. */
export function gesture(label: string) {
  const base = state.project, sel = state.sel; let last = base;
  return {
    base,
    update(p: Project, s?: string[]) { last = p; set({ project: p, ...(s ? { sel: s } : {}) }); },
    commit() { if (last === base) return; undoStack.push({ p: base, sel, label }); redoStack = []; lastMerge = ''; set(marks()); changed(); },
    cancel() { set({ project: base, sel }); },
  };
}
function travel(from: Step[], to: Step[]) {
  const s = from.pop(); if (!s) return; lastMerge = '';
  to.push({ p: state.project, sel: state.sel, label: s.label });
  set({ project: { ...s.p, id: state.project.id, version: state.project.version }, sel: cleanSel(s.p, s.sel), ...marks() }); changed();
}
export const undo = () => travel(undoStack, redoStack);
export const redo = () => travel(redoStack, undoStack);

// ---- saving ------------------------------------------------------------
// Each change is written to this browser at once and to the server a moment later.
let timer: any = null, saving: Promise<void> | null = null, savedDoc: Project | null = null, retry = 1000, baseVersion = 0;
const draftKey = (id: string) => 'offcut.draft.' + (id || 'new');
const bodyOf = (p: Project) => { const { id: _i, version: _v, ...b } = p; return b; };
const canon = (v: any): any => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, canon(v[k])])) : v;
const same = (a: Project, b: Project) => JSON.stringify(canon(bodyOf(a))) === JSON.stringify(canon(bodyOf(b)));
function writeDraft() { const p = state.project; try { localStorage.setItem(draftKey(p.id), JSON.stringify({ base: baseVersion, at: Date.now(), p: bodyOf(p) })); } catch { /* full or blocked: the server copy follows in a moment */ } }
const dropDraft = (id: string) => { try { localStorage.removeItem(draftKey(id)); } catch { /* ignore */ } };

function changed() { if (state.save === 'conflict') { writeDraft(); return; } writeDraft(); set({ save: 'dirty' }); clearTimeout(timer); timer = setTimeout(() => void flush(), 500); }
export async function flush(): Promise<void> {
  clearTimeout(timer);
  if (saving) { await saving; if (state.project !== savedDoc && state.save === 'dirty') return flush(); return; }
  if (state.project === savedDoc || state.save === 'conflict' || state.save === 'new') return; // an untouched new project is not stored
  saving = (async () => {
    const doc = state.project; set({ save: 'saving' });
    try {
      if (!doc.id) {
        const r = await api.create(bodyOf(doc)); dropDraft(''); baseVersion = r.version;
        const cur = { ...state.project, id: r.id, version: r.version }; const untouched = state.project === doc; set({ project: cur }); if (untouched) savedDoc = cur;
        history.replaceState(null, '', '/?project=' + encodeURIComponent(r.id)); setPref('last', r.id);
      } else {
        const r = await api.save({ ...doc, version: baseVersion }); baseVersion = r.version; savedDoc = doc;
      }
      retry = 1000;
      if (state.project === savedDoc) { dropDraft(state.project.id); set({ save: 'saved' }); } else { writeDraft(); set({ save: 'dirty' }); timer = setTimeout(() => void flush(), 300); }
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 409) { set({ save: 'conflict', dialog: { kind: 'conflict' } }); }
      else if (e instanceof ApiError && e.status === 404) { set({ save: 'conflict', dialog: { kind: 'conflict', gone: true } }); }
      else { set({ save: 'offline' }); if (e.status === 400) toast('Not saved: ' + e.message, 'error'); timer = setTimeout(() => void flush(), retry); retry = Math.min(15000, retry * 2); }
    }
  })();
  try { await saving; } finally { saving = null; }
}
export async function resolveConflict(how: 'mine' | 'theirs' | 'copy') {
  const p = state.project;
  if (how === 'theirs') { dropDraft(p.id); const r = await api.project(p.id); load(r); }
  else if (how === 'mine') { const r = await api.project(p.id); baseVersion = r.version; savedDoc = null; set({ save: 'dirty' }); await flush(); }
  else { dropDraft(p.id); const r = await api.create({ ...bodyOf(p), name: p.name + ' (copy)' }); load(r); history.replaceState(null, '', '/?project=' + encodeURIComponent(r.id)); setPref('last', r.id); }
  set({ dialog: null });
}
export function load(p: Project) {
  undoStack = []; redoStack = []; baseVersion = p.version; savedDoc = p; lastMerge = '';
  set({ project: p, sel: [], save: p.id ? 'saved' : 'new', editingTitle: null, opened: state.opened + 1, ...marks() });
}
/** Open a project, and bring back changes this browser had not sent yet. */
export async function openProject(id: string, push = false) {
  const r = await api.project(id); load(r); setPref('last', id);
  if (push) history.pushState(null, '', '/?project=' + encodeURIComponent(id));
  let d: any = null; try { d = JSON.parse(localStorage.getItem(draftKey(id)) || 'null'); } catch { /* ignore */ }
  if (!d) return;
  const mine = { ...d.p, id, version: r.version } as Project;
  if (same(mine, r)) { dropDraft(id); return; }
  if (d.base === r.version) { set({ project: mine }); changed(); toast('Your last changes were restored.', 'ok'); }
  else { baseVersion = d.base; set({ project: mine, save: 'conflict', dialog: { kind: 'conflict' } }); }
}
export function newProject(o: Partial<Project> = {}, push = true) {
  load({ id: '', version: 0, ...blankProject(), ...o } as Project); if (push) history.pushState(null, '', '/?new');
}
export function restoreNewDraft() { try { const d = JSON.parse(localStorage.getItem(draftKey('')) || 'null'); if (d) { set({ project: { ...d.p, id: '', version: 0 } }); changed(); } } catch { /* ignore */ } }
addEventListener('pagehide', () => {
  const p = state.project; if (p === savedDoc || !p.id || state.save === 'conflict' || saving) return;
  writeDraft(); const b = { ...p, version: baseVersion }; if (JSON.stringify(b).length < 60000) void api.save(b, true).catch(() => {});
});
addEventListener('online', () => void flush());
document.addEventListener('visibilitychange', () => { if (document.hidden) void flush(); });
export const hasUnsaved = () => state.project !== savedDoc && state.save !== 'new';

// ---- library -----------------------------------------------------------
let polling: any = null;
export async function refreshLibrary() {
  clearTimeout(polling);
  try { const l = await api.library(); if (JSON.stringify(l) !== JSON.stringify(state.library)) set({ library: l }); if (!state.libraryReady) set({ libraryReady: true }); }
  catch (e) { if (!state.libraryReady) fail(e); }
  const busy = state.library.some((m) => (m.hasAudio && !m.info.peaks && !m.info.failed?.peaks) || (m.type !== 'audio' && !m.info.thumbs && !m.info.failed?.thumbs) || (m.type === 'video' && !m.info.proxy && !m.info.failed?.proxy));
  polling = setTimeout(refreshLibrary, busy ? 700 : 8000);
}
const queue: (() => Promise<void>)[] = []; let active = 0;
function pump() { while (active < 3 && queue.length) { active++; void queue.shift()!().finally(() => { active--; pump(); }); } }
/** Upload files; each resolves to its library item, or null if it could not be used. */
export function uploadFiles(files: { blob: Blob; name: string }[]): Promise<(LibItem | null)[]> {
  return Promise.all(files.map(({ blob, name }) => new Promise<LibItem | null>((resolve) => {
    const id = 'u' + ++tid; let stop = false;
    const upd = (o: Partial<Upload>) => set({ uploads: state.uploads.map((u) => (u.id === id ? { ...u, ...o } : u)) }), drop = () => set({ uploads: state.uploads.filter((u) => u.id !== id) });
    set({ uploads: [...state.uploads, { id, name, progress: 0, abort: () => { stop = true; drop(); resolve(null); } }] });
    queue.push(async () => {
      if (stop) return;
      const u = api.upload(blob, name, (p) => upd({ progress: p })); upd({ abort: () => u.abort() });
      try { const m = await u.done; await refreshLibrary(); drop(); resolve(mediaById(m.id) || null); }
      catch (e: any) { if (e.status === -1) drop(); else { upd({ error: e.message, abort: drop }); toast(`${name}: ${e.message}`, 'error'); } resolve(null); }
    });
    pump();
  })));
}
export const allKeys = (p: Project) => LISTS.flatMap((l) => items(p, l).map((x) => keyOf(l, x.id)));
