import type { ExportDetails, ExportSettings } from '../../../shared/model/types.ts';
import { player } from '../engine/index.ts';
import { api, ApiError } from '../lib/api.ts';
import { sleep } from '../lib/util.ts';
import { store, toast } from './editor.ts';
import { flush } from './saving.ts';

/** Starts exports and follows them. The server does the work, also when this window is closed. */

const active = (e: ExportDetails): boolean => e.status === 'queued' || e.status === 'running';
export const isActive = active;

const known = new Set<string>();
let polling = false;

export async function loadExports(): Promise<void> {
  try {
    const list = await api.exports();
    for (const e of list) if (!active(e)) known.add(e.id);
    store.set({ exports: list });
    void poll();
  } catch { /* shown by the save state */ }
}

async function poll(): Promise<void> {
  if (polling) return;
  polling = true;
  try {
    while (store.get().exports.some(active)) {
      await sleep(400);
      try {
        const list = await api.exports();
        store.set({ exports: list });
        for (const e of list) {
          if (active(e) || known.has(e.id)) continue;
          known.add(e.id);
          if (e.status === 'done') toast(`“${e.name}” is ready.`, 'good', { label: 'Download', run: () => { window.location.href = `/api/exports/${e.id}/file?download`; } });
          if (e.status === 'failed') toast(`The export failed: ${e.error ?? 'unknown reason'}`, 'bad');
        }
      } catch { await sleep(1500); }
    }
  } finally { polling = false; }
}

/** Saves the project first, so the export contains what is on screen. */
export async function startExport(settings: ExportSettings): Promise<ExportDetails | null> {
  try {
    await flush();
    if (!store.get().stored) await flush();
    const { doc, save, saveError } = store.get();
    if (!doc.id || (save !== 'saved' && save !== 'dirty')) throw new ApiError(0, saveError || 'The project could not be saved, so it cannot be exported yet.');
    const job = await api.startExport(doc.id, settings);
    store.set((s) => ({ exports: [job, ...s.exports.filter((e) => e.id !== job.id)] }));
    void poll();
    return job;
  } catch (error) {
    toast((error as Error).message, 'bad');
    return null;
  }
}

export async function cancelExport(id: string): Promise<void> {
  try {
    const job = await api.cancelExport(id);
    known.add(id);
    store.set((s) => ({ exports: s.exports.map((e) => (e.id === id ? job : e)) }));
  } catch (error) { toast((error as Error).message, 'bad'); }
}

export async function discardExport(id: string): Promise<void> {
  try {
    await api.discardExport(id);
    store.set((s) => ({ exports: s.exports.filter((e) => e.id !== id) }));
  } catch (error) { toast((error as Error).message, 'bad'); }
}

// ---- the picture projects are recognised by ------------------------------------------------------

let coverTimer = 0;
let coverOf = '';

/** After a while without changes, the server gets a new small picture of the project. */
export function watchCover(): void {
  store.subscribe(() => {
    const { doc, save, stored } = store.get();
    const now = `${doc.id}:${doc.version}:${doc.clips.length}:${doc.clips[0]?.mediaId ?? ''}:${doc.width}x${doc.height}`;
    if (!stored || save !== 'saved' || now === coverOf) return;
    clearTimeout(coverTimer);
    coverTimer = window.setTimeout(async () => {
      const p = store.get().doc;
      if (!store.get().stored || player.state.get().playing || player.duration <= 0) return;
      coverOf = now;
      const blob = await player.still(Math.min(player.duration * 0.25, 3), 270, 'image/jpeg');
      if (blob && store.get().doc.id === p.id) await api.saveCover(p.id, blob).catch(() => undefined);
    }, 4000);
  });
}
