// Follows the export started in this window until it ends, even when the dialog
// is closed.
import type { ExportInfo, ExportQuality } from '../shared/model.ts';
import { api, urls } from './api.ts';
import { get, set, setModal, toast } from './store.ts';
import { saveNow } from './sync.ts';

export function downloadExport(e: { id: string }): void {
  const a = document.createElement('a');
  a.href = urls.exportFile(e.id);
  a.download = '';
  a.click();
}

let watching = '';

async function watch(id: string): Promise<void> {
  watching = id;
  let misses = 0;
  while (watching === id) {
    await new Promise((r) => setTimeout(r, 600));
    let info: ExportInfo;
    try {
      info = await api.exportInfo(id);
      misses = 0;
    } catch {
      if (++misses > 200) break;
      continue;
    }
    if (info.status === 'queued' || info.status === 'running') {
      set({ exportProgress: info.progress });
      continue;
    }
    if (info.status === 'done' && get().modal?.type !== 'export') {
      toast('Your video is ready.', 'ok', { label: 'Download', run: () => downloadExport(info) });
    } else if (info.status === 'failed') {
      toast(info.error ?? 'The export failed.', 'error', { label: 'Details', run: () => setModal({ type: 'export' }) });
    }
    break;
  }
  if (watching === id) set({ exportProgress: null });
}

export async function startExport(quality: ExportQuality): Promise<ExportInfo> {
  // The server renders its saved copy, so save first.
  await saveNow();
  const state = get();
  if (state.revision !== state.savedRevision) throw new Error('Your latest changes are not saved yet. Check the connection and try again.');
  const info = await api.startExport(state.projectId!, quality);
  set({ exportProgress: 0 });
  void watch(info.id);
  return info;
}

/** After a reload, pick up an export that is still running. */
export async function resumeExportWatch(projectId: string): Promise<void> {
  try {
    const running = (await api.exports(projectId)).find((e) => e.status === 'running' || e.status === 'queued');
    // Without one, leave a watch that another project started alone.
    if (!running || running.id === watching) return;
    set({ exportProgress: running.progress });
    void watch(running.id);
  } catch {
    // Not important.
  }
}
