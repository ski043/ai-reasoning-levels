// Uploading files into the library.
import { create } from 'zustand';
import { api, ApiError } from '../api.ts';
import { useEditor } from '../state/store.ts';
import { importSrtFile } from './srt.ts';
import { rememberRecordedAt } from './library/order.ts';
import { addToLibrary } from './library/projectFiles.ts';
import type { MediaItem } from '../../../shared/types.ts';

export interface Upload {
  id: number;
  name: string;
  size: number;
  progress: number;
  abort(): void;
}

/** a file that did not make it, listed until it is tried again or taken off the list */
export interface FailedUpload {
  id: number;
  name: string;
  error: string;
  /** null when trying again could only fail the same way */
  again: (() => void) | null;
  dismiss(): void;
}

export const useUploads = create<{ uploads: Upload[]; failed: FailedUpload[] }>()(() => ({ uploads: [], failed: [] }));

const MAX_BYTES = 2 * 1024 ** 3;
const PARALLEL = 3;
let nextId = 0;
let running = 0;
const waiting: (() => void)[] = [];

async function slot(): Promise<() => void> {
  if (running >= PARALLEL) await new Promise<void>((r) => waiting.push(r));
  else running++;
  return () => {
    const next = waiting.shift();
    if (next) next();
    else running--;
  };
}

const patch = (id: number, p: Partial<Upload>) =>
  useUploads.setState((s) => ({ uploads: s.uploads.map((u) => (u.id === id ? { ...u, ...p } : u)) }));
const drop = (id: number) => useUploads.setState((s) => ({ uploads: s.uploads.filter((u) => u.id !== id) }));

/** resolves when the server has finished working on a media item */
export async function waitForMedia(id: string): Promise<MediaItem> {
  let misses = 0;
  for (;;) {
    let item: MediaItem;
    try {
      item = await api.getMedia(id);
      misses = 0;
    } catch (e) {
      // the server may be restarting: only a definite answer ends the wait
      if ((e instanceof ApiError && e.status > 0 && e.status < 500) || ++misses > 90) throw e;
      await new Promise((r) => setTimeout(r, Math.min(400 * 2 ** misses, 4000)));
      continue;
    }
    if (item.status !== 'processing') {
      useEditor.getState().addMediaItem(item);
      if (item.status === 'failed') throw new Error(item.error || `“${item.name}” could not be processed`);
      return item;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
}

/**
 * Uploads one file, with its row in the upload list; throws when that fails. The file joins
 * the video `into`, by default the one that is open now.
 */
export async function uploadFile(file: File, into = useEditor.getState().project?.id): Promise<MediaItem> {
  if (file.size === 0) throw new Refused('The file is empty.');
  if (file.size > MAX_BYTES) throw new Refused('The file is larger than 2 GB.');
  const id = ++nextId;
  let cancelled = false;
  useUploads.setState((s) => ({
    uploads: [...s.uploads, { id, name: file.name, size: file.size, progress: 0, abort: () => {
      cancelled = true;
      drop(id);
    } }],
  }));
  const release = await slot();
  let arrived = false;
  try {
    if (cancelled) throw new Cancelled();
    const job = api.upload(file, file.name, (progress) => patch(id, { progress }));
    patch(id, {
      abort: () => {
        cancelled = true;
        job.abort();
      },
    });
    let item = await job.done;
    arrived = true;
    useEditor.getState().addMediaItem(item);
    rememberRecordedAt(item.id, file.lastModified);
    addToLibrary(into, [item.id]);
    drop(id);
    // without a duration it cannot be put on the timeline yet
    if (item.type !== 'image' && !item.duration) item = await waitForMedia(item.id);
    return item;
  } catch (e) {
    if (cancelled) throw new Cancelled();
    // the server has it: its card in the library says what is wrong with it
    throw arrived ? new Refused(e instanceof Error ? e.message : 'could not be imported') : e;
  } finally {
    release();
    drop(id);
  }
}

class Cancelled extends Error {
  constructor() {
    super('Upload cancelled');
  }
}

/** sending the same file again would change nothing */
class Refused extends Error {}

/** `later` gets the item when a second attempt brings it in */
async function uploadOne(file: File, into: string | undefined, later?: (item: MediaItem) => void): Promise<MediaItem | null> {
  try {
    return await uploadFile(file, into);
  } catch (e) {
    if (e instanceof Cancelled) return null;
    const error = e instanceof Error ? e.message : 'could not be imported';
    const id = ++nextId;
    const dismiss = () => useUploads.setState((s) => ({ failed: s.failed.filter((f) => f.id !== id) }));
    const refused = e instanceof Refused || (e instanceof ApiError && [400, 413, 415, 422].includes(e.status));
    const again = () => {
      dismiss();
      void uploadOne(file, into, later).then((item) => item && later?.(item));
    };
    useUploads.setState((s) => ({ failed: [...s.failed, { id, name: file.name, error, again: refused ? null : again, dismiss }] }));
    useEditor.getState().toast(`${file.name}: ${error}`, 'error');
    return null;
  }
}

/**
 * Upload files into the library. `onEach` is called for every imported item, in the
 * order the files were given. Caption files (.srt) are added as captions.
 */
export function importFiles(files: Iterable<File>, onEach?: (item: MediaItem) => void): Promise<MediaItem[]> {
  const list = [...files].filter((f) => !f.name.startsWith('.'));
  for (const file of list.filter((f) => /\.srt$/i.test(f.name))) void importSrtFile(file);
  const into = useEditor.getState().project?.id;
  const jobs = list.filter((f) => !/\.srt$/i.test(f.name)).map((f) => uploadOne(f, into, onEach));
  const items: MediaItem[] = [];
  let chain = Promise.resolve();
  for (const job of jobs) {
    chain = chain.then(async () => {
      const item = await job;
      if (!item) return;
      items.push(item);
      try {
        onEach?.(item);
      } catch (e) {
        console.error(e);
      }
    });
  }
  return chain.then(() => items);
}

/** all files of a drop, including those inside dropped folders */
export async function filesFromDrop(data: DataTransfer): Promise<File[]> {
  const entries = [...data.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  const plain = [...data.files];
  if (!entries.some((e) => e.isDirectory)) return plain;
  const out: File[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      out.push(await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej)));
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
      if (!batch.length) break;
      for (const child of batch.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) await walk(child);
    }
  };
  for (const e of entries) await walk(e).catch(() => {});
  return out.filter((f) => /^(video|audio|image)\//.test(f.type) || /\.(mp4|mov|m4v|mkv|webm|avi|mp3|wav|m4a|aac|flac|ogg|jpe?g|png|gif|webp|heic|bmp|tiff?|srt)$/i.test(f.name));
}

/** the system file picker */
export function pickFiles(accept = 'video/*,audio/*,image/*,.mkv,.mov,.heic,.srt', multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.click();
  });
}

export async function chooseAndImport(onEach?: (item: MediaItem) => void) {
  const files = await pickFiles();
  if (files.length) await importFiles(files, onEach);
}
