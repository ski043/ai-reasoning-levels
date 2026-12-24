import { useSyncExternalStore } from 'react';
import type { Caption, Media, Project } from '../../shared/types.ts';
import { api, ApiError, upload as put, type ExportInfo, type Info } from './api.ts';
import { find, lanes, refs, type ItemKey } from './ops.ts';
import { projectDuration } from '../../shared/timing.ts';

export interface Upload { id: string; name: string; progress: number; error?: string; abort(): void; file: Blob; then?: (m: Media) => void }
export interface Toast { id: number; text: string; bad?: boolean; action?: { label: string; run(): void } }
export interface State {
  ready: boolean; fatal?: string;
  project: Project; media: Map<string, Media>; info: Record<string, Info>;
  sel: ItemKey[]; past: Snap[]; future: Snap[];
  save: 'saved' | 'dirty' | 'saving' | 'offline' | 'conflict';
  uploads: Upload[]; toasts: Toast[]; exports: ExportInfo[];
  dialog: string | null; tab: string; itab: string; tool: 'select' | 'blade'; snap: boolean; magnet: boolean; zoom: number;
  range: { from: number; to: number } | null; source: { id: string; from: number; to: number } | null; editing: ItemKey | null;
  safe: boolean; quality: number; menu: { x: number; y: number; items: MenuItem[] } | null; mediaSel: string[];
}
export type MenuItem = { label: string; run?: () => void; key?: string; bad?: boolean; off?: boolean } | null;
interface Snap { project: Project; sel: ItemKey[]; label: string }

const pref = (k: string, d: any) => { try { const v = localStorage.getItem('offcut:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
export const setPref = (k: string, v: any) => { try { localStorage.setItem('offcut:' + k, JSON.stringify(v)); } catch { /* storage may be blocked */ } };
export { pref };
export const blank = (o: Partial<Project> = {}): Project => ({ id: '', version: 0, name: 'Untitled video', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...o });

let state: State = {
  ready: false, project: blank(), media: new Map(), info: {}, sel: [], past: [], future: [], save: 'saved', uploads: [], toasts: [], exports: [],
  dialog: null, tab: 'media', itab: 'basic', tool: 'select', snap: pref('snap', true), magnet: pref('magnet', true), zoom: 60, range: null, source: null, editing: null, safe: false, quality: pref('quality', 1), menu: null, mediaSel: [],
};
const subs = new Set<() => void>();
export const get = () => state;
export function set(p: Partial<State>) { state = { ...state, ...p }; subs.forEach((f) => f()); }
export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const use = <T,>(f: (s: State) => T): T => useSyncExternalStore(subscribe, () => f(state));

let toastId = 0;
export function toast(text: string, o: Partial<Toast> = {}) {
  const t = { id: ++toastId, text, ...o }; set({ toasts: [...state.toasts.slice(-3), t] });
  setTimeout(() => set({ toasts: state.toasts.filter((x) => x !== t) }), o.bad || o.action ? 9000 : 3500);
}
export const oops = (e: unknown) => { if (!(e instanceof ApiError && e.status === -1)) toast((e as Error).message, { bad: true }); };

// ---- changes and undo
let merge = '', mergeAt = 0;
/** Applies a change. Changes with the same `group` in quick succession become one undo step. */
export function edit(label: string, f: (p: Project) => Project, o: { group?: string; sel?: ItemKey[] } = {}) {
  const p = f(state.project); if (p === state.project) { if (o.sel) set({ sel: o.sel }); return; }
  const now = performance.now(), same = o.group && o.group === merge && now - mergeAt < 900 && state.past.length;
  merge = o.group ?? ''; mergeAt = now;
  const sel = (o.sel ?? state.sel).filter((k) => find(p, k));
  set({ project: p, sel, past: same ? state.past : [...state.past.slice(-299), { project: state.project, sel: state.sel, label }], future: same ? state.future : [] , save: state.save === 'conflict' || state.save === 'offline' ? state.save : 'dirty' });
  changed();
}
/** A drag: every step starts from the project as it was when the drag began. */
export function drag(label: string) {
  const p0 = state.project, sel0 = state.sel; let on = false;
  return {
    p0, step(p: Project, sel?: ItemKey[]) {
      if (p === state.project) return;
      set({ project: p, sel: sel ?? state.sel, past: on ? state.past : [...state.past.slice(-299), { project: p0, sel: sel0, label }], future: [], save: state.save === 'conflict' ? 'conflict' : 'dirty' }); on = true; merge = ''; changed();
    },
    cancel() { if (on) { set({ project: p0, sel: sel0, past: state.past.slice(0, -1) }); changed(); } on = false; },
  };
}
/** Drops items whose file has been deleted for good; the server would refuse them. */
function present(p: Project): Project {
  const has = (c: { mediaId: string }) => state.media.has(c.mediaId), gone = [...p.clips, ...p.audio, ...(p.overlays ?? [])].filter((c) => !has(c)).length; if (!gone) return p;
  toast(`${gone === 1 ? 'One clip was' : `${gone} clips were`} left out, because the file was deleted.`, { bad: true });
  return { ...p, clips: p.clips.filter(has), audio: p.audio.filter(has), ...(p.overlays ? { overlays: p.overlays.filter(has) } : {}) };
}
function travel(from: 'past' | 'future', to: 'past' | 'future') {
  const s = state[from][state[from].length - 1]; if (!s) return; merge = '';
  const cur = { project: state.project, sel: state.sel, label: s.label };
  set({ project: { ...present(s.project), id: state.project.id, version: state.project.version }, sel: s.sel, [from]: state[from].slice(0, -1), [to]: [...state[to], cur], editing: null, save: state.save === 'conflict' ? 'conflict' : 'dirty' } as any); changed();
}
export const undo = () => travel('past', 'future');
export const redo = () => travel('future', 'past');
export const select = (sel: ItemKey[]) => { if (sel.length !== state.sel.length || sel.some((k, i) => k !== state.sel[i])) set({ sel, editing: null }); };

// ---- saving. Every change goes to this browser at once and to the server a moment later.
const draftKey = (id: string) => 'offcut:draft:' + (id || 'new');
let rev = 0, savedRev = 0, busy = false, timer = 0, draftTimer = 0, retry = 1000;
const content = (p: Project) => { const { version: _v, id: _i, modifiedAt: _m, ...d } = p; return JSON.stringify(d); };
function draft() {
  clearTimeout(draftTimer); draftTimer = 0; if (rev === savedRev) return;
  try { localStorage.setItem(draftKey(state.project.id), JSON.stringify({ base: state.project.version, project: state.project, at: Date.now() })); } catch { /* full or blocked: the server copy follows shortly */ }
}
function changed() { rev++; if (!draftTimer) draftTimer = window.setTimeout(draft, 120); clearTimeout(timer); timer = window.setTimeout(save, state.project.id ? 500 : 40); }
/** Is there a new project that never reached the server? */
export const hasNewDraft = () => { try { return !!localStorage.getItem(draftKey('')); } catch { return false; } };
export async function save(): Promise<void> {
  if (busy || state.save === 'conflict' || rev === savedRev) return;
  busy = true; const at = rev, sent = state.project, key = draftKey(sent.id); if (state.save !== 'offline') set({ save: 'saving' });
  try {
    const body = { ...sent, modifiedAt: Date.now() };
    const r = sent.id ? await api<Project>('PUT', 'projects/' + sent.id, body) : await api<Project>('POST', 'projects', body);
    savedRev = at; retry = 1000;
    if (!sent.id) { history.replaceState(null, '', '?project=' + r.id + location.hash); setPref('last', r.id); }
    set({ project: { ...state.project, id: r.id, version: r.version }, save: rev === at ? 'saved' : 'dirty' });
    try { localStorage.removeItem(key); } catch { /* blocked */ } if (rev !== at) draft();
  } catch (e) {
    const x = e as ApiError;
    if (x.status === 409) set({ save: 'conflict', dialog: 'conflict' });
    else if (x.status === 404) { set({ project: { ...state.project, id: '', version: 0 } }); toast('This project was deleted elsewhere. It is being saved as a new one.'); retry = 200; }
    else { set({ save: 'offline' }); if (x.status === 400) toast('Saving failed: ' + x.message, { bad: true }); }
    draft(); clearTimeout(timer); if (x.status !== 409) { timer = window.setTimeout(save, retry); retry = Math.min(15000, retry * 2); }
    busy = false; return;
  }
  busy = false; if (rev !== savedRev) { clearTimeout(timer); timer = window.setTimeout(save, 300); }
}
/** Resolves when the server has everything. */
export async function flush() { for (let i = 0; i < 100 && (rev !== savedRev || !state.project.id); i++) { if (!state.project.id && rev === savedRev) rev++; await save(); if (state.save === 'conflict') throw new Error('This project was changed in another window.'); await new Promise((r) => setTimeout(r, 60)); } if (rev !== savedRev) throw new Error('The project could not be saved.'); }
export async function resolveConflict(mine: boolean) {
  const cur = await api<Project>('GET', 'projects/' + state.project.id);
  if (mine) { set({ project: { ...state.project, version: cur.version }, save: 'dirty', dialog: null }); rev++; await save(); }
  else { try { localStorage.removeItem(draftKey(cur.id)); } catch { /* blocked */ } savedRev = rev; set({ project: lanes(cur), save: 'saved', dialog: null, past: [], future: [], sel: [] }); }
}
addEventListener('pagehide', draft); document.addEventListener('visibilitychange', () => { if (document.hidden) { draft(); void save(); } });
addEventListener('online', () => void save());
addEventListener('focus', () => { if (state.ready) void refreshMedia().then(watchMedia, () => {}); }); // others may have added files
addEventListener('beforeunload', (e) => { draft(); if (state.uploads.some((u) => !u.error)) e.preventDefault(); });

export async function open(id: string | null) {
  try { if (rev !== savedRev && state.save !== 'conflict') await flush(); } catch (e) { oops(e); return; }
  let p: Project | null = null; let restored = false;
  await refreshMedia();
  if (id) try { p = await api<Project>('GET', 'projects/' + id); } catch (e) { if ((e as ApiError).status !== 404) throw e; toast('This project does not exist any more.', { bad: true }); }
  let d: any = null; try { d = JSON.parse(localStorage.getItem(draftKey(p?.id ?? '')) ?? 'null'); } catch { /* damaged draft */ }
  rev = savedRev = 0; let conflict = false;
  if (d?.project && (p || !id)) {
    if (p && (content(d.project) === content(p))) { /* the save arrived after all */ }
    else if (!p || d.base === p.version) { p = { ...d.project, id: p?.id ?? '', version: p?.version ?? 0 }; restored = true; }
    else { p = { ...d.project, id: p.id, version: d.base }; conflict = true; }
  }
  if (p && (restored || conflict)) p = present(p);
  p ??= blank();
  history.replaceState(null, '', (p.id ? '?project=' + p.id : location.pathname) + location.hash); if (p.id) setPref('last', p.id);
  set({ project: lanes(p), sel: [], past: [], future: [], save: conflict ? 'conflict' : 'saved', dialog: conflict ? 'conflict' : null, ready: true, range: null, source: null, exports: [], editing: null });
  if (restored) { rev++; void save(); } if (conflict) rev++;
  void refreshExports();
}
export async function fresh(o: Partial<Project> = {}, now = false) {
  try { if (rev !== savedRev && state.save !== 'conflict') await flush(); } catch (e) { oops(e); return; }
  try { localStorage.removeItem(draftKey('')); } catch { /* blocked */ }
  rev = savedRev = 0; history.replaceState(null, '', location.pathname + location.hash);
  set({ project: blank(o), sel: [], past: [], future: [], save: 'saved', dialog: null, range: null, source: null, exports: [], editing: null }); if (now) { rev++; await save(); }
}

// ---- media
const sameMap = (a: Map<string, Media>, l: Media[]) => a.size === l.length && l.every((m) => a.has(m.id));
export async function refreshMedia() {
  const [m, i] = await Promise.all([api<{ media: Media[] }>('GET', 'media'), api<{ info: Record<string, Info> }>('GET', 'media-info')]);
  set({ ...(sameMap(state.media, m.media) ? {} : { media: new Map(m.media.map((x) => [x.id, x])) }), ...(JSON.stringify(i.info) === JSON.stringify(state.info) ? {} : { info: i.info }) });
}
let polling = false;
export async function watchMedia() {
  if (polling) return; polling = true;
  while (Object.values(state.info).some((i) => i.status === 'working')) { await new Promise((r) => setTimeout(r, 500)); await refreshMedia().catch(() => {}); }
  polling = false;
}
export function addMedia(m: Media) { set({ media: new Map([...state.media, [m.id, m]]) }); return refreshMedia().then(watchMedia); }
const queue: Upload[] = []; let active = 0;
export function uploadFiles(files: { file: Blob; name: string }[], then?: (m: Media) => void) {
  const us = files.map(({ file, name }): Upload => ({ id: crypto.randomUUID?.() ?? String(Math.random()), name, progress: 0, file, then, abort() { const i = queue.findIndex((x) => x.id === this.id); if (i >= 0) queue.splice(i, 1); set({ uploads: state.uploads.filter((x) => x.id !== this.id) }); } }));
  set({ uploads: [...state.uploads, ...us] }); queue.push(...us); while (active < 3 && queue.length) void next();
}
export function retryUpload(u: Upload) {
  const n = { ...u, error: undefined, progress: 0 }; set({ uploads: state.uploads.map((x) => (x.id === u.id ? n : x)) }); queue.push(n); while (active < 3 && queue.length) void next();
}
async function next(): Promise<void> {
  const u = queue.shift(); if (!u) return; active++;
  const up = (o: Partial<Upload>) => set({ uploads: state.uploads.map((x) => (x.id === u.id ? { ...x, ...o } : x)) });
  const x = put(u.file, u.name, (progress) => up({ progress })); up({ abort: x.abort });
  try { const m = await x.done; set({ uploads: state.uploads.filter((y) => y.id !== u.id) }); await addMedia1(m); u.then?.(m); }
  catch (e) { if ((e as ApiError).status === -1) set({ uploads: state.uploads.filter((y) => y.id !== u.id) }); else up({ error: (e as Error).message }); }
  active--; if (queue.length) void next();
}
async function addMedia1(m: Media) { set({ media: new Map([...state.media, [m.id, m]]) }); await refreshMedia().catch(() => {}); void watchMedia(); }

// ---- exports
let watching = false;
export async function refreshExports() {
  const id = state.project.id; if (!id) return;
  const r = await api<{ exports: ExportInfo[] }>('GET', `projects/${id}/exports`).catch(() => null); if (!r || state.project.id !== id) return;
  const before = state.exports; set({ exports: r.exports });
  for (const e of r.exports) { const o = before.find((x) => x.id === e.id); if (o && o.status !== e.status && state.dialog !== 'export') { if (e.status === 'done') toast('Your video is ready.', { action: { label: 'Show', run: () => set({ dialog: 'export' }) } }); if (e.status === 'failed') toast('The export failed: ' + e.error, { bad: true }); } }
  if (!watching && r.exports.some((e) => e.status === 'queued' || e.status === 'running')) { watching = true; setTimeout(() => { watching = false; void refreshExports(); }, 400); }
}
export const duration = () => projectDuration(state.project);
export const picked = () => state.sel.map((k) => find(state.project, k)!).filter(Boolean);
export const allKeys = () => refs(state.project).map((r) => r.key);
export type { Caption };
