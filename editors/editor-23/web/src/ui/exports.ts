// Export jobs, polled while any of them is still working: those of the open project, and
// those started from this tab, which are followed to their end wherever the user goes.
import { create } from 'zustand';
import { api } from '../api.ts';
import type { ListedExport } from '../api.ts';
import { useEditor } from '../state/store.ts';
import { filesOf } from '../../../shared/audio/items.ts';
import type { ExportInfo, ExportOptions, MediaItem, ProjectData } from '../../../shared/types.ts';
import { loadPref, savePref } from './prefs.ts';
import { safeFileName } from './srt.ts';

interface ExportsState {
  projectId: string | null;
  /** exports of the open project */
  list: ExportInfo[];
  /** exports started here for other projects */
  others: ExportInfo[];
  /** an export ended while this tab was not being looked at */
  unseen: 'done' | 'failed' | null;
  /** send a browser notification when an export is done */
  notify: boolean;
}

export const useExports = create<ExportsState>()(() => ({
  projectId: null, list: [], others: [], unseen: null, notify: loadPref('exportNotify', false),
}));

export const isActive = (e: ExportInfo) => e.status === 'queued' || e.status === 'running';

/** how far along everything that is rendering is, or null when nothing is */
export function overall(jobs: ExportInfo[]): { progress: number; eta: number | null } | null {
  const active = jobs.filter(isActive);
  if (!active.length) return null;
  const etas = active.flatMap((e) => (typeof e.eta === 'number' ? [e.eta] : []));
  return { progress: active.reduce((s, e) => s + e.progress, 0) / active.length, eta: etas.length ? Math.max(...etas) : null };
}

/** "about 2 min left"; empty while the server cannot tell yet */
export function timeLeft(eta: number | null | undefined): string {
  if (eta === null || eta === undefined || !Number.isFinite(eta)) return '';
  if (eta < 8) return 'almost done';
  if (eta < 55) return `about ${Math.round(eta / 5) * 5} s left`;
  if (eta < 3570) return `about ${Math.max(1, Math.round(eta / 60))} min left`;
  const minutes = Math.round(eta / 60);
  return `about ${Math.floor(minutes / 60)} h ${minutes % 60} min left`;
}

// ------------------------------------------------------------------ what this tab started

const WATCH = 'rs:exports:watch';
function watched(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(WATCH) ?? '[]');
  } catch {
    return [];
  }
}
function watch(ids: string[]) {
  try {
    sessionStorage.setItem(WATCH, JSON.stringify(ids.slice(-20)));
  } catch {
    /* blocked storage: no notice after a reload */
  }
}

// ------------------------------------------------------------------ notices

export const canNotify = () => typeof Notification !== 'undefined';

/** switching it on asks the browser for permission; returns whether it is on now */
export async function setNotify(on: boolean): Promise<boolean> {
  if (on && canNotify() && Notification.permission !== 'granted') {
    if ((await Notification.requestPermission()) !== 'granted') {
      useEditor.getState().toast('The browser does not allow notifications from this page. You can change that in the address bar.', 'error');
      on = false;
    }
  }
  savePref('exportNotify', on);
  useExports.setState({ notify: on });
  return on;
}

const away = () => document.hidden || !document.hasFocus();

function announce(e: ExportInfo, ownJob: boolean) {
  const done = e.status === 'done';
  const text = done ? `Export finished: ${fileNameOf(e)}` : `Export failed: ${e.error ?? 'unknown error'}`;
  useEditor.getState().toast(text, done ? 'success' : 'error');
  if (!ownJob || !away()) return;
  useExports.setState({ unseen: done ? 'done' : 'failed' });
  if (!useExports.getState().notify || !canNotify() || Notification.permission !== 'granted') return;
  try {
    const note = new Notification(done ? 'Your video is ready' : 'The export failed', { body: done ? fileNameOf(e) : (e.error ?? ''), tag: e.id });
    note.onclick = () => {
      window.focus();
      note.close();
    };
  } catch {
    /* some browsers only allow notifications from a service worker */
  }
}

const seen = () => {
  if (!away() && useExports.getState().unseen) useExports.setState({ unseen: null });
};
addEventListener('focus', seen);
document.addEventListener('visibilitychange', seen);

// ------------------------------------------------------------------ polling

let timer: ReturnType<typeof setTimeout> | undefined;
let ticket = 0;

export async function refreshExports(projectId = useExports.getState().projectId): Promise<void> {
  if (!projectId) return;
  clearTimeout(timer);
  const mine = ++ticket;
  if (useExports.getState().projectId !== projectId) useExports.setState({ projectId, list: [] });
  try {
    const list = await api.listExports(projectId);
    const elsewhere = watched().filter((id) => !list.some((e) => e.id === id));
    const others = (await Promise.all(elsewhere.map((id) => api.getExport(id).catch(() => null)))).filter((e): e is ExportInfo => !!e);
    if (mine !== ticket) return;
    const before = useExports.getState();
    const active = new Set([...before.list, ...before.others].filter(isActive).map((e) => e.id));
    useExports.setState({ list, others });
    const own = new Set(watched());
    for (const e of [...list, ...others]) {
      if (isActive(e)) continue;
      // one of this tab's is told about even if it ended between two looks
      if ((active.has(e.id) || own.has(e.id)) && (e.status === 'done' || e.status === 'failed')) announce(e, own.has(e.id));
      own.delete(e.id);
    }
    watch([...own]);
    if ([...list, ...others].some(isActive)) timer = setTimeout(() => void refreshExports(projectId), 600);
  } catch {
    if (mine === ticket) timer = setTimeout(() => void refreshExports(projectId), 3000);
  }
}

/** the name the server gives the download */
export function fileNameOf(e: ListedExport): string {
  return safeFileName((e.name ?? e.projectName ?? useEditor.getState().project?.name ?? 'video').replace(/\.mp4$/i, '')) + '.mp4';
}

/** how many things in the video need a file that is not there any more */
export function missingCount(p: ProjectData, media: Record<string, MediaItem>): number {
  const items = [...p.clips, ...(p.overlays ?? []), ...p.audio];
  const lost = items.filter((c) => filesOf(c).some((id) => !media[id])).length;
  return lost + (p.watermark && !media[p.watermark.mediaId] ? 1 : 0);
}

export async function startExport(options: ExportOptions): Promise<boolean> {
  const editor = useEditor.getState();
  if (!editor.project) return false;
  // the server holds such items aside, so the video it rendered would be without them
  if (missingCount(editor.project, editor.media)) {
    editor.toast('Replace or remove what is marked as missing before exporting.', 'error');
    return false;
  }
  await editor.flush();
  const { saveStatus, saveError, project } = useEditor.getState();
  if (saveStatus === 'conflict') {
    editor.toast('Resolve the save conflict before exporting.', 'error');
    return false;
  }
  if (saveStatus !== 'saved') {
    editor.toast(saveError ?? 'Your latest changes could not be saved, so the export was not started.', 'error');
    return false;
  }
  try {
    const job = await api.startExport(project!.id, options);
    watch([...watched(), job.id]);
    useExports.setState((s) => ({ projectId: project!.id, list: [job, ...s.list.filter((e) => e.id !== job.id)], unseen: null }));
    void refreshExports(project!.id);
    return true;
  } catch (e) {
    editor.toast(e instanceof Error ? e.message : 'The export could not be started.', 'error');
    return false;
  }
}

async function act(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (e) {
    useEditor.getState().toast(e instanceof Error ? e.message : 'That did not work.', 'error');
  }
  await refreshExports();
}

export const cancelExport = (id: string) => act(() => api.cancelExport(id));
export const removeExport = (id: string) => act(() => api.removeExport(id));
