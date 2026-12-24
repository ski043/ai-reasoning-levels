import { useSyncExternalStore } from 'react';
import { produce, setAutoFreeze } from 'immer';
import type { MediaInfo, Project } from '../../shared/model.ts';
import { exactFps, usedMedia } from '../../shared/model.ts';
import { validateProject } from '../../shared/validate.ts';
import { ApiError, api, listen, uploadFile, type ExportItem } from './api.ts';
import { find, tidy } from './ops.ts';
import { Player } from './player/player.ts';

setAutoFreeze(true);

export interface Upload { id: string; name: string; progress: number; state: 'waiting' | 'sending' | 'checking' | 'failed'; error?: string; abort: AbortController; retry?: () => void }
export interface Toast { id: number; text: string; tone: 'info' | 'error' | 'good'; action?: { label: string; run: () => void } }
export interface UiState {
  tool: 'select' | 'blade' | 'trim'; snap: boolean; magnetic: boolean; attached: boolean; skim: boolean; zoom: number; panel: string; tab: string; dialog: string | null; loop: boolean; guides: boolean; quality: number; leftW: number; rightW: number; bottomH: number; volume: number;
}
export interface State {
  project: Project | null; media: Record<string, MediaInfo>; order: string[]; selection: string[]; past: { label: string; doc: Project }[]; future: { label: string; doc: Project }[];
  save: 'saved' | 'dirty' | 'saving' | 'offline' | 'error' | 'conflict'; saveError: string | null; uploads: Upload[]; toasts: Toast[]; exports: ExportItem[]; ui: UiState; range: [number, number] | null; source: { id: string; in: number; out: number } | null; cropping: string | null; editing: string | null; transition: string | null; loading: string | null;
}
const UI: UiState = { tool: 'select', snap: true, magnetic: true, attached: true, skim: false, zoom: 60, panel: 'media', tab: 'picture', dialog: null, loop: false, guides: false, quality: 1, leftW: 340, rightW: 320, bottomH: 380, volume: 1 };
const local = { get<T>(k: string): T | null { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } }, set(k: string, v: unknown): boolean { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }, del(k: string) { try { localStorage.removeItem(k); } catch { /* blocked */ } } };
const savedUi = local.get<Partial<UiState>>('offcut:ui') ?? {};

let state: State = { project: null, media: {}, order: [], selection: [], past: [], future: [], save: 'saved', saveError: null, uploads: [], toasts: [], exports: [], ui: { ...UI, ...savedUi, dialog: null, tool: 'select' }, range: null, source: null, cropping: null, editing: null, transition: null, loading: 'Opening' };
const subs = new Set<() => void>();
export const get = () => state;
export function set(p: Partial<State>) { state = { ...state, ...p }; for (const f of subs) f(); }
export function useStore<T>(sel: (s: State) => T): T { return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => sel(state)); }
export function setUi(p: Partial<UiState>) { set({ ui: { ...state.ui, ...p } }); const { dialog: _d, tool: _t, ...keep } = state.ui; local.set('offcut:ui', keep); if (p.loop !== undefined) player.loop = p.loop; if (p.volume !== undefined) player.sound.setVolume(p.volume); }
export const mediaOf = (id: string) => state.media[id];
export { local };

export const player = new Player(); player.loop = state.ui.loop; player.sound.volume = state.ui.volume;
(window as any).offcut = { player, get, version: 1 };

let toastId = 0;
export function toast(text: string, tone: Toast['tone'] = 'info', action?: Toast['action']) { const id = ++toastId; set({ toasts: [...state.toasts.slice(-3), { id, text, tone, action }] }); setTimeout(() => dropToast(id), tone === 'error' ? 9000 : 4500); }
export function dropToast(id: number) { if (state.toasts.some((t) => t.id === id)) set({ toasts: state.toasts.filter((t) => t.id !== id) }); }
export const fail = (e: unknown) => toast(e instanceof Error ? e.message : String(e), 'error');

// ---------- editing with undo ----------
let merge = { key: '', at: 0 }, gesture: Project | null = null, origin: Project | null = null;
function show(doc: Project) { player.load(doc, mediaOf); }
function apply(doc: Project, extra: Partial<State> = {}) { const sel = state.selection.filter((i) => find(doc, i)); set({ project: doc, ...extra, selection: extra.selection ?? (sel.length === state.selection.length ? state.selection : sel) }); show(doc); }

/** One undoable step. Steps with the same `key` in quick succession count as one. */
export function edit(label: string, f: (p: Project) => void, key = '', select?: string[]) {
  const base = state.project; if (!base) return; let doc: Project;
  try { doc = produce(base, (d) => { f(d); tidy(d, mediaOf); }); } catch (e) { console.error(e); return fail(e); }
  if (doc === base) { if (select) set({ selection: select }); return; } const now = Date.now(), same = key && merge.key === key && now - merge.at < 900 && state.past.length; merge = { key, at: now };
  apply(doc, { past: same ? state.past : [...state.past.slice(-299), { label, doc: base }], future: [], ...(select ? { selection: select } : {}) }); touched();
}
/** Live changes while the mouse is down; only the end result becomes an undo step. */
export const drag = {
  begin() { gesture = origin = state.project; },
  /** Changes what the drag starts from; undo still goes back to the state before the drag. */
  rebase(f: (p: Project) => void) { if (!gesture) return; gesture = produce(gesture, (d) => { f(d); }); apply(gesture); },
  move(f: (p: Project) => void) { if (!gesture) return; const doc = produce(gesture, (d) => { f(d); }); apply(doc); },
  end(label: string) { if (!gesture) return; const base = origin!; gesture = null; if (state.project === base) return; const doc = produce(state.project!, (d) => tidy(d, mediaOf)); merge = { key: '', at: 0 }; apply(doc, { past: [...state.past.slice(-299), { label, doc: base }], future: [] }); touched(); },
  cancel() { if (!gesture) return; const b = origin!; gesture = null; apply(b); },
  get active() { return !!gesture; }, get base() { return gesture; },
};
export function undo() { if (gesture) return drag.cancel(); const s = state.past.at(-1); if (!s || !state.project) return; merge.key = ''; apply(s.doc, { past: state.past.slice(0, -1), future: [...state.future, { label: s.label, doc: state.project }] }); touched(); }
export function redo() { const s = state.future.at(-1); if (!s || !state.project || gesture) return; merge.key = ''; apply(s.doc, { future: state.future.slice(0, -1), past: [...state.past, { label: s.label, doc: state.project }] }); touched(); }
export const select = (ids: string[]) => { if (ids.length !== state.selection.length || ids.some((x, i) => x !== state.selection[i])) set({ selection: ids, transition: null, cropping: null }); else if (state.transition) set({ transition: null }); };

// ---------- saving ----------
// Every change goes to the browser's storage at once and to the server a moment later.
let serverId: string | null = null, serverVersion = 0, serverDoc: Project | null = null, timer = 0, saving: Promise<void> | null = null, retry = 1000, seen = 0;
const same = (a: any, b: any) => { const c = (p: any) => { const { version: _v, id: _i, ...r } = p; return JSON.stringify(sortKeys(r)); }; return c(a) === c(b); };
const sortKeys = (v: any): any => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
const slot = (id: string) => `offcut:draft:${id}`;
function touched() { set({ save: state.save === 'conflict' ? 'conflict' : 'dirty' }); const p = state.project!; local.set(slot(serverId ?? 'new'), { base: serverVersion, at: Date.now(), doc: p }); schedule(350); }
function schedule(ms: number) { clearTimeout(timer); timer = window.setTimeout(() => void flush(), ms); }

export async function flush(): Promise<void> {
  clearTimeout(timer); if (saving) { await saving; return flush(); } const doc = state.project; if (!doc || doc === serverDoc || state.save === 'conflict') return;
  set({ save: 'saving' });
  saving = (async () => {
    try {
      if (!serverId) { const p = await api.create(doc); local.del(slot('new')); serverId = p.id; serverVersion = p.version; history.replaceState(null, '', `/?project=${p.id}`); local.set('offcut:last', p.id); set({ project: { ...state.project!, id: p.id } }); serverDoc = stripId(state.project!, doc) ? state.project : doc; }
      else { const r = await api.save({ ...doc, id: serverId, version: serverVersion }); serverVersion = r.version; serverDoc = doc; }
      retry = 1000; if (serverDoc === state.project) { local.del(slot(serverId!)); set({ save: 'saved', saveError: null }); } else { local.set(slot(serverId!), { base: serverVersion, at: Date.now(), doc: state.project }); set({ save: 'dirty' }); schedule(200); }
    } catch (e) {
      const s = e instanceof ApiError ? e.status : -1;
      if (s === 409) { const theirs = await api.project(serverId!).catch(() => null); if (theirs && same(theirs, doc)) { serverVersion = theirs.version; serverDoc = doc; set({ save: 'saved' }); local.del(slot(serverId!)); } else set({ save: 'conflict' }); }
      else if (s === 0) { set({ save: 'offline', saveError: 'The server cannot be reached. Your work is kept in this browser and saved as soon as it is back.' }); schedule((retry = Math.min(retry * 1.7, 15000))); }
      else if (s === 404) { serverId = null; serverVersion = 0; schedule(100); }
      else { set({ save: 'error', saveError: e instanceof Error ? e.message : String(e) }); console.error('save failed', e); schedule((retry = Math.min(retry * 2, 30000))); }
    }
  })(); try { await saving; } finally { saving = null; }
  if (seen > serverVersion && state.save === 'saved') void pull();
}
/** Did only the new id change since `doc` was sent? */
function stripId(now: Project, doc: Project): Project | null { const { id: _a, ...x } = now, { id: _b, ...y } = doc; return Object.keys(x).every((k) => (x as any)[k] === (y as any)[k]) ? doc : null; }
/** The project was changed in another window: take that version over. */
async function pull() { if (!serverId || saving || state.save !== 'saved') return; const p = await api.project(serverId).catch(() => null); if (!p || p.version <= serverVersion || state.save !== 'saved') return; await needMedia(p); serverVersion = p.version; const old = state.project!; serverDoc = p; apply(p, { past: [...state.past, { label: 'Change from another window', doc: old }], future: [] }); }

export async function resolveConflict(how: 'mine' | 'theirs' | 'copy') {
  const p = await api.project(serverId!).catch(() => null); const mine = state.project!;
  if (how === 'copy' || !p) { local.del(slot(serverId!)); serverId = null; serverVersion = 0; serverDoc = null; set({ save: 'dirty', project: { ...mine, name: p ? `${mine.name} (copy)` : mine.name } }); touched(); return flush(); }
  serverVersion = p.version; if (how === 'theirs') { await needMedia(p); serverDoc = p; local.del(slot(serverId!)); set({ save: 'saved' }); apply(p, { past: [...state.past, { label: 'Load other version', doc: mine }], future: [] }); } else { serverDoc = null; set({ save: 'dirty' }); touched(); await flush(); }
}

async function needMedia(p: Project) { if ([...usedMedia(p)].some((i) => !state.media[i])) await loadMedia(); }
async function loadMedia() { const l = await api.media(); set({ media: Object.fromEntries(l.map((m) => [m.id, m])), order: l.map((m) => m.id) }); }

export const blank = (o: Partial<Project> = {}): Project => ({ id: '', version: 0, name: 'Untitled video', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], overlays: [], graphics: [], markers: [], bin: [], autoFormat: true, ...o });

export async function openProject(id: string | null, fresh?: Project) {
  if (state.project && !fresh) await flush().catch(() => {}); player.pause(); set({ loading: 'Opening', selection: [], past: [], future: [], range: null, source: null, exports: [], transition: null, cropping: null, editing: null }); player.range = null; merge.key = ''; seen = 0;
  try {
    await loadMedia(); let doc: Project, dirty = false;
    if (id) {
      doc = await api.project(id); serverId = id; serverVersion = doc.version; serverDoc = doc; const d = local.get<{ base: number; doc: Project }>(slot(id));
      if (d && same(d.doc, doc)) local.del(slot(id));
      else if (d) { // work that did not reach the server before the page was closed
        const bad = validateProject(d.doc, mediaOf);
        if (!bad) { doc = { ...d.doc, id }; dirty = true; if (d.base !== serverVersion) { serverVersion = d.base; } else toast('Your last changes were brought back.', 'good'); }
      }
      history.replaceState(null, '', `/?project=${id}`); local.set('offcut:last', id);
    } else {
      serverId = null; serverVersion = 0; serverDoc = null; doc = fresh ?? blank(); const d = !fresh && local.get<{ doc: Project }>(slot('new')); if (d && !validateProject(d.doc, mediaOf)) { doc = d.doc; dirty = true; }
      history.replaceState(null, '', '/'); if (!dirty) serverDoc = doc;
    }
    player.time = 0; set({ project: doc, save: dirty ? 'dirty' : 'saved', loading: null }); show(doc); player.seek(0); document.title = `${doc.name} · Offcut`; if (dirty || fresh) { if (fresh) serverDoc = null; await flush(); } if (serverId) void api.exports(serverId).then((exports) => set({ exports })).catch(() => {});
  } catch (e) { if (id && e instanceof ApiError && e.status === 404) { toast('This project does not exist any more.', 'error'); return openProject(null); } set({ loading: null }); if (!state.project) { set({ loading: e instanceof Error ? e.message : 'The project could not be opened.' }); setTimeout(() => void openProject(id), 2500); } else fail(e); }
}

export function boot() {
  const id = new URLSearchParams(location.search).get('project'); const last = local.get<string>('offcut:last');
  void (async () => { if (id) return openProject(id); if (last && !local.get(slot('new'))) { const ok = await api.project(last).then(() => true, () => false); if (ok) return openProject(last); } return openProject(null); })();
  const onMedia = (m: MediaInfo) => { const old = state.media[m.id]; if (!old && !state.order.includes(m.id)) set({ order: [...state.order, m.id] }); set({ media: { ...state.media, [m.id]: m } }); if (state.project && old && (old.proxy?.state !== m.proxy?.state || old.sound !== m.sound)) show(state.project); };
  listen({
    media: onMedia, 'media-deleted': ({ id }) => { const { [id]: _g, ...rest } = state.media; if (!state.project || !usedMedia(state.project).has(id)) set({ media: rest, order: state.order.filter((x) => x !== id) }); },
    project: ({ id, version }) => { if (id === serverId) { seen = Math.max(seen, version); if (!saving && version > serverVersion) void pull(); } },
    export: (e: ExportItem) => { if (e.projectId !== serverId) return; const was = state.exports.find((x) => x.id === e.id); set({ exports: was ? state.exports.map((x) => (x.id === e.id ? e : x)) : [e, ...state.exports] }); if (was && was.status !== e.status && state.ui.dialog !== 'export') { if (e.status === 'done') toast(`"${e.name}" is ready.`, 'good', { label: 'Show', run: () => setUi({ dialog: 'export' }) }); if (e.status === 'failed') toast(e.error ?? 'The export failed.', 'error'); } },
  }, () => { void loadMedia().then(() => state.project && show(state.project)); if (serverId) { void api.exports(serverId).then((exports) => set({ exports })); if (state.save === 'offline') void flush(); else void api.project(serverId).then((p) => { seen = p.version; if (p.version > serverVersion) void pull(); }).catch(() => {}); } });
  const leave = () => { const p = state.project; if (!p || p === serverDoc || !serverId || saving || state.save === 'conflict') return; const b = { ...p, id: serverId, version: serverVersion }; if (JSON.stringify(b).length < 60000) void api.save(b, true).catch(() => {}); };
  addEventListener('pagehide', leave); document.addEventListener('visibilitychange', () => { if (document.hidden) void flush(); });
  addEventListener('beforeunload', (e) => { if (state.uploads.some((u) => u.state === 'sending' || u.state === 'waiting')) e.preventDefault(); });
}
export const projectId = () => serverId;
export async function ensureSaved(): Promise<string> { if (!serverId) { serverDoc = null; } await flush(); if (state.save !== 'saved' || !serverId) throw new Error(state.saveError ?? 'The project could not be saved yet.'); return serverId; }

// ---------- uploads ----------
let running = 0; const queue: (() => void)[] = [];
const slotFree = () => new Promise<void>((r) => { if (running < 3) { running++; r(); } else queue.push(() => { running++; r(); }); });
const release = () => { running--; queue.shift()?.(); };
export async function upload(file: Blob, name: string): Promise<MediaInfo | null> {
  const id = `u${++toastId}`, abort = new AbortController(), patch = (p: Partial<Upload>) => set({ uploads: state.uploads.map((u) => (u.id === id ? { ...u, ...p } : u)) });
  set({ uploads: [...state.uploads, { id, name, progress: 0, state: 'waiting', abort }] }); await slotFree();
  try {
    if (abort.signal.aborted) throw new ApiError(0, 'cancelled'); patch({ state: 'sending' });
    const m = await uploadFile(file, name, (p) => patch({ progress: p, state: p >= 1 ? 'checking' : 'sending' }), abort.signal);
    set({ media: { ...state.media, [m.id]: state.media[m.id] ?? m }, order: state.order.includes(m.id) ? state.order : [...state.order, m.id], uploads: state.uploads.filter((u) => u.id !== id) }); addToBin([m.id]); return m;
  } catch (e: any) { if (e.message === 'cancelled') set({ uploads: state.uploads.filter((u) => u.id !== id) }); else { patch({ state: 'failed', error: e.message, retry: () => { set({ uploads: state.uploads.filter((u) => u.id !== id) }); void upload(file, name); } }); toast(e.message, 'error'); } return null; } finally { release(); }
}
/** The project's own shelf of media. It is not an edit, so undo leaves it alone. */
export function addToBin(ids: string[]) { const p = state.project; if (!p) return; const have = new Set(p.bin ?? []), add = ids.filter((i) => !have.has(i)); if (!add.length) return; const put = (d: Project) => ({ ...d, bin: [...(d.bin ?? []), ...add] }); if (gesture) { gesture = put(gesture); origin = put(origin!); } set({ project: put(p), past: state.past.map((s) => ({ ...s, doc: put(s.doc) })), future: state.future.map((s) => ({ ...s, doc: put(s.doc) })) }); show(state.project!); touched(); }
export const fpsOf = () => (state.project ? exactFps(state.project.fps) : 30);
