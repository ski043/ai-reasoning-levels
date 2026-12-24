/** The state of the editor and everything that changes it. */
import { api, uploadFile } from '../api.ts';
import { Store, useStoreValue } from './store.ts';
import { Saver, recover, type SaveState } from './persist.ts';
import * as ops from './ops.ts';
import type { Ref } from './ops.ts';
import { endOf, projectDuration } from '../../../shared/timeline.ts';
import type { Clip, Media, Overlay, Project, ProjectData } from '../../../shared/types.ts';
import type { MediaLookup } from '../../../shared/scene.ts';

export type Tab = 'media' | 'audio' | 'text' | 'captions' | 'transitions' | 'looks' | 'elements' | 'assist';
export interface Upload { id: string; name: string; progress: number; error: string | null; abort: () => void }
export interface Notice { id: number; text: string; kind: 'info' | 'error' }

export interface EditorState {
  project: Project | null;
  loading: string | null;
  media: Record<string, Media>;
  mediaLoaded: boolean;
  uploads: Upload[];
  selection: Ref[];
  /** A junction on the main track whose transition is being edited. */
  transitionClip: string | null;
  playing: boolean;
  saveState: SaveState;
  saveMessage: string | null;
  conflict: Project | null;
  canUndo: boolean;
  canRedo: boolean;
  tool: 'select' | 'blade';
  magnetic: boolean;
  snapping: boolean;
  skimming: boolean;
  loop: boolean;
  safeZones: boolean;
  pps: number;
  tab: Tab;
  rangeIn: number | null;
  rangeOut: number | null;
  notices: Notice[];
  dialog: 'export' | 'projects' | 'shortcuts' | 'record-voice' | 'record-screen' | null;
  sourceMedia: string | null;
}

const prefs = (() => {
  try { return JSON.parse(localStorage.getItem('kerf.prefs') ?? '{}'); } catch { return {}; }
})();

export const store = new Store<EditorState>({
  project: null, loading: 'Opening your project…', media: {}, mediaLoaded: false, uploads: [], selection: [], transitionClip: null,
  playing: false, saveState: 'saved', saveMessage: null, conflict: null, canUndo: false, canRedo: false,
  tool: 'select', magnetic: prefs.magnetic ?? true, snapping: prefs.snapping ?? true, skimming: prefs.skimming ?? false,
  loop: false, safeZones: false, pps: prefs.pps ?? 60, tab: 'media', rangeIn: null, rangeOut: null,
  notices: [], dialog: null, sourceMedia: null,
});
export const useEditor = <T,>(select: (s: EditorState) => T) => useStoreValue(store, select);

export function setPref(patch: Partial<Pick<EditorState, 'magnetic' | 'snapping' | 'skimming' | 'pps'>>): void {
  store.set(patch);
  const { magnetic, snapping, skimming, pps } = store.state;
  localStorage.setItem('kerf.prefs', JSON.stringify({ magnetic, snapping, skimming, pps }));
}

// ------------------------------------------------------------ playhead

/** The playhead moves 60 times a second, so it lives outside the React state. */
export const transport = {
  time: 0,
  /** A temporary position shown while hovering over the timeline. */
  skim: null as number | null,
  listeners: new Set<() => void>(),
  subscribe(l: () => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; },
  emit() { for (const l of this.listeners) l(); },
  set(time: number) {
    this.time = Math.max(0, time);
    this.emit();
  },
  setSkim(t: number | null) {
    if (this.skim === t) return;
    this.skim = t;
    this.emit();
  },
};

export const duration = () => (store.state.project ? projectDuration(store.state.project) : 0);

/** Move the playhead to a frame. */
export function seek(t: number): void {
  const fps = store.state.project?.fps ?? 30;
  transport.set(Math.round(Math.max(0, Math.min(t, duration())) * fps) / fps);
}

export const lookup: MediaLookup = (id) => store.state.media[id];

// ------------------------------------------------------------ notices

let noticeId = 0;
export function notify(text: string, kind: Notice['kind'] = 'info'): void {
  const id = ++noticeId;
  store.set((s) => ({ notices: [...s.notices.slice(-3), { id, text, kind }] }));
  setTimeout(() => store.set((s) => ({ notices: s.notices.filter((n) => n.id !== id) })), kind === 'error' ? 8000 : 4000);
}

// ------------------------------------------------------------ history and saving

let past: ProjectData[] = [];
let future: ProjectData[] = [];
let lastKey: string | null = null;
let lastAt = 0;

export const saver = new Saver({
  onState: (saveState, message) => {
    if (saveState === 'error' && message) notify(message, 'error');
    store.set({ saveState, saveMessage: message ?? null });
  },
  onVersion: (id, version) => {
    const p = store.state.project;
    if (p?.id === id) store.set({ project: { ...p, version } });
  },
  onConflict: (theirs) => store.set({ conflict: theirs }),
});

const dataOf = (p: Project): ProjectData => {
  const { id: _i, version: _v, ...data } = p;
  return data;
};

const isImage = (id: string) => store.state.media[id]?.type === 'image';

function apply(data: ProjectData): void {
  const p = store.state.project!;
  const project: Project = { ...data, id: p.id, version: p.version };
  // Drop selected things that no longer exist.
  const selection = store.state.selection.filter((r) => ops.find(project, r));
  store.set({ project, selection: selection.length === store.state.selection.length ? store.state.selection : selection, canUndo: past.length > 0, canRedo: future.length > 0 });
  saver.change(project);
  if (transport.time > projectDuration(project)) seek(projectDuration(project));
}

/**
 * Change the project. Changes with the same `key` in quick succession (a drag, a
 * slider) become one step for undo.
 */
export function edit(change: (p: ProjectData) => ProjectData, key?: string): void {
  const p = store.state.project;
  if (!p) return;
  const before = dataOf(p);
  let after = change(before);
  if (after === before) return;
  after = ops.normalizeImages(after, isImage);
  const now = Date.now();
  // A drag stays one step however long it is held; other changes with a key group only while they keep coming.
  if (!key || key !== lastKey || (now - lastAt > 1500 && !key.startsWith('drag:'))) {
    past.push(before);
    if (past.length > 300) past.shift();
  }
  lastKey = key ?? null;
  lastAt = now;
  future = [];
  apply(after);
}

let gestures = 0;
export const dragKey = () => `drag:${++gestures}`;

/** End a group of changes, so the next one is its own undo step. */
export function commit(): void {
  lastKey = null;
}

export function undo(): void {
  const p = store.state.project;
  const prev = past.pop();
  if (!p || !prev) return;
  future.push(dataOf(p));
  lastKey = null;
  apply(prev);
}

export function redo(): void {
  const p = store.state.project;
  const next = future.pop();
  if (!p || !next) return;
  past.push(dataOf(p));
  lastKey = null;
  apply(next);
}

export function resolveConflict(keepMine: boolean): void {
  const theirs = store.state.conflict;
  const mine = store.state.project;
  if (!theirs || !mine) return;
  if (keepMine) {
    saver.keepMine(theirs);
    store.set({ conflict: null });
  } else {
    past.push(dataOf(mine));
    saver.attach(theirs);
    store.set({ project: theirs, conflict: null, canUndo: true, selection: [] });
    localStorage.removeItem(`kerf.draft.${theirs.id}`);
  }
}

// ------------------------------------------------------------ projects

export const emptyProject = (name = 'Untitled video', width = 1920, height = 1080, fps = 30): ProjectData => ({
  name, width, height, fps, clips: [], audio: [], titles: [],
});

async function show(server: Project): Promise<void> {
  const { project, recovered, discarded } = recover(server);
  past = [];
  future = [];
  lastKey = null;
  saver.attach(server);
  if (discarded) {
    const { id: _i, version: _v, ...data } = discarded;
    past.push(data);
    notify('This project changed elsewhere. Undo brings back your unsaved version.');
  }
  store.set({ project, loading: null, selection: [], transitionClip: null, rangeIn: null, rangeOut: null, canUndo: past.length > 0, canRedo: false, conflict: null, playing: false });
  transport.set(Math.min(Number(sessionStorage.getItem(`kerf.time.${project.id}`)) || 0, projectDuration(project)));
  localStorage.setItem('kerf.last', project.id);
  const url = `/?project=${project.id}`;
  if (location.pathname + location.search !== url) history.replaceState(null, '', url);
  if (recovered) saver.change(project);
}

export async function openProject(id: string): Promise<void> {
  await saver.flush();
  store.set({ loading: 'Opening your project…', playing: false });
  try {
    await show(await api.getProject(id));
  } catch (err) {
    notify((err as Error).message, 'error');
    await openLatest();
  }
}

export async function newProject(data: ProjectData = emptyProject()): Promise<void> {
  await saver.flush();
  await show(await api.createProject(data));
}

async function openLatest(): Promise<void> {
  const projects = await api.listProjects();
  const last = localStorage.getItem('kerf.last');
  const pick = projects.find((p) => p.id === last)
    ?? [...projects].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0];
  if (pick) await show(await api.getProject(pick.id));
  else await show(await api.createProject(emptyProject()));
}

let started = false;
export async function start(): Promise<void> {
  if (started) return;
  started = true;
  for (;;) {
    try {
      await refreshMedia();
      const id = new URLSearchParams(location.search).get('project');
      if (id) await openProject(id);
      else await openLatest();
      return;
    } catch {
      store.set({ loading: 'Waiting for the server…' });
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

addEventListener('pagehide', () => {
  saver.leave();
  if (store.state.project) sessionStorage.setItem(`kerf.time.${store.state.project.id}`, String(transport.time));
});
addEventListener('online', () => void saver.flush());

// ------------------------------------------------------------ media

let pollTimer: ReturnType<typeof setTimeout> | null = null;

export async function refreshMedia(): Promise<void> {
  const list = await api.listMedia();
  const media: Record<string, Media> = {};
  for (const m of list) {
    const old = store.state.media[m.id];
    media[m.id] = old && JSON.stringify(old) === JSON.stringify(m) ? old : m;
  }
  store.set({ media, mediaLoaded: true });
  if (list.some((m) => m.status === 'processing')) schedulePoll();
}

function schedulePoll(): void {
  if (pollTimer) return;
  pollTimer = setTimeout(async () => {
    pollTimer = null;
    try { await refreshMedia(); } catch { schedulePoll(); }
  }, 700);
}

export function registerMedia(m: Media): void {
  store.set((s) => ({ media: { ...s.media, [m.id]: m } }));
  if (m.status === 'processing') schedulePoll();
}

/** Make a new, empty project take the shape of its first video. */
function adoptFormat(p: ProjectData, m: Media): ProjectData {
  if (p.clips.length || (p.overlays?.length ?? 0) || m.type !== 'video' || !m.width || !m.height) return p;
  const ratio = m.width / m.height;
  const even = (n: number) => Math.round(n / 2) * 2;
  const long = Math.min(3840, Math.max(1280, even(Math.max(m.width, m.height))));
  const [width, height] = ratio >= 1 ? [long, even(long / ratio)] : [even(long * ratio), long];
  const common = [24000 / 1001, 24, 25, 30000 / 1001, 30, 50, 60000 / 1001, 60];
  const fps = common.reduce((best, f) => (Math.abs(f - (m.fps ?? 30)) < Math.abs(best - (m.fps ?? 30)) ? f : best), 30);
  return { ...p, width, height, fps: Math.round(fps * 1000) / 1000 };
}

export interface Placement { target?: 'main' | 'overlay' | 'audio'; at?: number; range?: [number, number]; track?: number }

export function addToTimeline(mediaId: string, where: Placement = {}): void {
  const m = store.state.media[mediaId];
  if (!m) return;
  const target = m.type === 'audio' ? 'audio' : where.target ?? 'main';
  const at = where.at ?? transport.time;
  let made: Ref | null = null;
  edit((p) => {
    const item = ops.newMediaItem(m, at, where.range);
    if (target === 'audio') {
      if (!m.hasAudio) return p;
      made = { kind: 'audio', id: item.id };
      // Music sits underneath speech by default.
      const music = m.type === 'audio' && (m.duration ?? 0) > 20;
      // Long music stops with the video instead of running on over a black screen.
      const videoEnd = ops.mainEnd(p);
      if (music && !where.range && videoEnd - item.start > 1 && item.start + item.out > videoEnd) item.out = Math.round((videoEnd - item.start) * 1000) / 1000;
      return ops.addAudio(p, { ...item, volume: music ? 0.5 : 1, duck: music, fadeOut: music ? 1.5 : 0, track: where.track });
    }
    const base = adoptFormat(p, m);
    if (target === 'overlay') {
      made = { kind: 'overlay', id: item.id };
      return ops.addOverlay(base, { ...item, track: where.track, transform: { scale: 0.4, x: 0.26, y: -0.26 } } as Overlay);
    }
    made = { kind: 'clip', id: item.id };
    const clip: Clip = item;
    if (where.at === undefined) {
      // Without a chosen place, add at the end of the main track.
      return { ...base, clips: [...base.clips, { ...clip, start: ops.mainEnd(base) }] };
    }
    return ops.insertClip(base, clip, at, store.state.magnetic);
  });
  if (made) {
    store.set({ selection: [made], transitionClip: null });
    const item = ops.find(store.state.project!, made);
    if (item && where.at === undefined && target === 'main') seek(item.start);
  }
}

const ACCEPT = /^(video|audio|image)\//;
const EXTENSIONS = /\.(mp4|mov|m4v|mkv|webm|avi|mts|m2ts|mpg|mpeg|wmv|flv|3gp|gif|mp3|wav|m4a|aac|flac|ogg|opus|aif|aiff|wma|png|jpe?g|webp|heic|heif|avif|bmp|tiff?|svg)$/i;

export async function importFiles(files: Iterable<File>, place?: Placement | 'append'): Promise<void> {
  const list = [...files];
  let at = place && place !== 'append' ? place.at : undefined;
  const results: Array<Promise<Media | null>> = [];
  let chain: Promise<unknown> = Promise.resolve();
  for (const file of list) {
    if (!ACCEPT.test(file.type) && !EXTENSIONS.test(file.name)) {
      notify(`${file.name} is not a video, sound or image`, 'error');
      continue;
    }
    const id = ops.uid('u');
    const update = (patch: Partial<Upload>) => store.set((s) => ({ uploads: s.uploads.map((u) => (u.id === id ? { ...u, ...patch } : u)) }));
    const task = uploadFile(file, file.name, (progress) => update({ progress }));
    store.set((s) => ({ uploads: [...s.uploads, { id, name: file.name, progress: 0, error: null, abort: task.abort }] }));
    const done = task.done.then(
      (m) => {
        registerMedia(m);
        store.set((s) => ({ uploads: s.uploads.filter((u) => u.id !== id) }));
        return m;
      },
      (err: Error) => {
        store.set((s) => ({ uploads: s.uploads.filter((u) => u.id !== id) }));
        notify(`${file.name}: ${err.message}`, 'error');
        return null;
      },
    );
    results.push(done);
    if (place) {
      // Place them in the order they were chosen, whichever finishes first.
      chain = chain.then(async () => {
        const m = await done;
        if (!m) return;
        if (place === 'append') addToTimeline(m.id);
        else {
          addToTimeline(m.id, { ...place, at });
          const made = store.state.selection[0];
          const item = made && ops.find(store.state.project!, made);
          if (item && at !== undefined) at = ops.stopOf(item);
        }
      });
    }
  }
  await Promise.all([...results, chain]);
}

export async function removeMedia(id: string): Promise<void> {
  try {
    await saver.flush();
    await api.deleteMedia(id);
    store.set((s) => {
      const media = { ...s.media };
      delete media[id];
      return { media };
    });
  } catch (err) {
    notify((err as Error).message, 'error');
  }
}

// ------------------------------------------------------------ actions used by menus and keys

export function select(refs: Ref[]): void {
  store.set({ selection: refs, transitionClip: null });
}

export function deleteSelection(ripple = store.state.magnetic): void {
  const { selection, transitionClip, rangeIn, rangeOut } = store.state;
  if (transitionClip) {
    edit((p) => ops.patch(p, { kind: 'clip', id: transitionClip }, { transition: null }));
    store.set({ transitionClip: null });
    return;
  }
  if (!selection.length) {
    if (rangeIn !== null && rangeOut !== null && rangeOut > rangeIn) {
      edit((p) => ops.cutRange(p, rangeIn, rangeOut));
      store.set({ rangeIn: null, rangeOut: null });
      seek(rangeIn);
    }
    return;
  }
  edit((p) => ops.remove(p, selection, ripple));
  store.set({ selection: [] });
}

/** Cut at the playhead: the selected items under it, or else whatever is on the main track. */
export function splitAtPlayhead(): void {
  const p = store.state.project;
  if (!p) return;
  const t = transport.time;
  const under = (r: Ref) => {
    const i = ops.find(p, r);
    return !!i && i.start < t - 1e-4 && ops.stopOf(i) > t + 1e-4;
  };
  let targets = store.state.selection.filter(under);
  if (!targets.length) {
    const clip = p.clips.find((c) => c.start < t - 1e-4 && endOf(c) > t + 1e-4);
    if (clip) targets = [{ kind: 'clip', id: clip.id }];
    else targets = ops.KINDS.flatMap((kind) => ops.listOf(p, kind).map((i) => ({ kind, id: i.id }))).filter(under);
  }
  if (!targets.length) return;
  const made: Ref[] = [];
  edit((d) => {
    let out = d;
    for (const ref of targets) {
      const r = ops.splitItem(out, ref, t);
      out = r.project;
      if (r.second) made.push({ kind: ref.kind, id: r.second });
    }
    return out;
  });
  if (made.length) select(made);
}

let clipboard: ops.Clipboard | null = null;

export function copySelection(): void {
  const p = store.state.project;
  if (p) clipboard = ops.copyItems(p, store.state.selection) ?? clipboard;
}

export function pasteClipboard(): void {
  if (!clipboard) return;
  let refs: Ref[] = [];
  edit((p) => {
    const r = ops.paste(p, clipboard!, transport.time, store.state.magnetic);
    refs = r.refs;
    return r.project;
  });
  select(refs);
}

export function pasteEffects(): void {
  if (!clipboard) return notify('Copy a clip or title first, then paste its effects onto others');
  edit((p) => ops.pasteStyle(p, clipboard!, store.state.selection));
  commit();
}

export function duplicateSelection(): void {
  const { selection, magnetic } = store.state;
  if (!selection.length) return;
  let refs: Ref[] = [];
  edit((p) => {
    const r = ops.duplicate(p, selection, magnetic);
    refs = r.refs;
    return r.project;
  });
  select(refs);
}

export function addMarker(): void {
  const t = transport.time;
  edit((p) => {
    const markers = p.markers ?? [];
    if (markers.some((m) => Math.abs(m.t - t) < 0.5 / p.fps)) return { ...p, markers: markers.filter((m) => Math.abs(m.t - t) >= 0.5 / p.fps) };
    return { ...p, markers: [...markers, { id: ops.uid('k'), t, label: `Chapter ${markers.length + 1}`, color: '#ffb020' }].sort((a, b) => a.t - b.t) };
  });
}

export async function freezeFrame(ref: Ref): Promise<void> {
  const p = store.state.project;
  if (!p) return;
  const item = ops.find(p, ref) as Clip | undefined;
  const m = item && store.state.media[item.mediaId];
  if (!item || m?.type !== 'video') return;
  const t = transport.time;
  if (t < item.start || t > endOf(item)) { notify('Put the playhead over the clip first'); return; }
  const src = item.reverse ? item.out - (t - item.start) * (item.speed ?? 1) : item.in + (t - item.start) * (item.speed ?? 1);
  try {
    const still = await api.freeze(m.id, Math.max(0, Math.min(src, m.duration ?? src)));
    registerMedia(still);
    edit((d) => {
      const clip: Clip = { ...ops.newMediaItem(still, t, [0, 2]), transform: item.transform, fit: item.fit, color: item.color };
      if (ref.kind !== 'clip') return ops.addOverlay(d, clip as Overlay);
      const split = ops.splitItem(d, ref, t);
      const at = split.second ? t : t - item.start < 0.5 * (endOf(item) - item.start) ? item.start : endOf(item);
      const shifted = ops.shiftAfter(split.project, at, 2);
      return ops.separateMain({ ...shifted, clips: [...shifted.clips, { ...clip, start: at }] });
    });
  } catch (err) {
    notify((err as Error).message, 'error');
  }
}

export function toggleDialog(dialog: EditorState['dialog']): void {
  store.set({ dialog, playing: false });
}
