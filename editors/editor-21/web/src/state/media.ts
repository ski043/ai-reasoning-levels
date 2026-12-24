// The media library: uploads in flight, and polling while the server prepares files.

import { create } from 'zustand';
import type { MediaItem } from '../../../shared/model.ts';
import { api } from '../api.ts';
import { useEditor } from './editor.ts';
import { toast } from './toasts.ts';

export interface Upload {
  key: number;
  name: string;
  progress: number;
  size: number;
  abort: () => void;
}

export const useUploads = create<{ list: Upload[] }>(() => ({ list: [] }));

let polling: ReturnType<typeof setTimeout> | null = null;
let nextKey = 1;

export async function refreshMedia(): Promise<void> {
  const media = await api.listMedia();
  const old = useEditor.getState().media;
  if (JSON.stringify(old) !== JSON.stringify(media)) useEditor.getState().setMedia(media);
  if (polling) clearTimeout(polling);
  polling = null;
  if (media.some((m) => m.status === 'processing')) polling = setTimeout(() => void refreshMedia().catch(() => {}), 500);
}

export interface Uploading {
  name: string;
  done: Promise<MediaItem | null>;
}

/** Upload files one or two at a time, showing progress; resolves with what the server accepted. */
export function uploadFiles(files: { blob: Blob; name: string }[]): Uploading[] {
  return files.map(({ blob, name }) => {
    const key = nextKey++;
    const update = (patch: Partial<Upload>) => useUploads.setState((s) => ({ list: s.list.map((u) => (u.key === key ? { ...u, ...patch } : u)) }));
    let aborted = false;
    let abort = () => {
      aborted = true;
    };
    useUploads.setState((s) => ({ list: [...s.list, { key, name, progress: 0, size: blob.size, abort: () => abort() }] }));
    const done = slot(async () => {
      if (aborted) return null;
      const upload = api.upload(blob, name, (progress) => update({ progress }));
      abort = upload.abort;
      const item = await upload.promise;
      await refreshMedia();
      return item;
    })
      .catch((e: Error) => {
        if (e.message !== 'Upload cancelled.') toast(`${name}: ${e.message}`, 'error', 7000);
        return null;
      })
      .finally(() => useUploads.setState((s) => ({ list: s.list.filter((u) => u.key !== key) })));
    return { name, done };
  });
}

let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(job: () => Promise<T>): Promise<T> {
  if (active >= 2) await new Promise<void>((r) => waiting.push(r));
  else active++;
  try {
    return await job();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

export async function removeMedia(item: MediaItem): Promise<void> {
  try {
    await api.deleteMedia(item.id);
  } catch (e) {
    toast((e as Error).message, 'error', 7000);
  }
  await refreshMedia();
}
