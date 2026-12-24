// Importing files: three at a time, in the order they were given, with progress, cancel and retry.
import type { MediaItem } from '@shared/types';
import { newId } from '../edit/ops';
import { api, ApiError, isCancelled, isTemporary, messageOf } from './api';
import { addMediaItem, useEditor, type Upload } from './store';

const PARALLEL = 3;

export interface ImportOptions {
  /** Called for each usable file as soon as it and all files before it are through, so the order is kept. `index` is its place among them. */
  onReady?: (item: MediaItem, index: number) => void;
}
interface Batch extends ImportOptions { /** The one that was open when it began. */ project: string | undefined; jobs: Job[]; /** So many from the start are through. */ passed: number; resolve: (items: MediaItem[]) => void }
interface Job { id: string; file: File; index: number; batch: Batch; state: 'open' | 'done' | 'failed' | 'cancelled'; item: MediaItem | null; stop: AbortController | null; /** Failed only because the server was away. */ interrupted: boolean }

/** Everything in the upload list, by id. */
const jobs = new Map<string, Job>();
let queue: Job[] = [];
let running = 0;

const setUploads = (fn: (list: Upload[]) => Upload[]) => useEditor.setState((s) => ({ uploads: fn(s.uploads) }));
const patch = (id: string, p: Partial<Upload>) => setUploads((list) => list.map((u) => (u.id === id ? { ...u, ...p } : u)));
const drop = (ids: string[]) => { ids.forEach((id) => jobs.delete(id)); setUploads((list) => list.filter((u) => !ids.includes(u.id))); };

let aside = (files: File[]): File[] => files;
/** `fn` takes out what is no media, such as a saved project, wherever the files come in, and returns the rest. */
export const setAside = (fn: typeof aside): void => { aside = fn; };

/** Uploads files. Resolves with the usable ones, in order, when all are through; failed ones stay in the list for a retry. */
export function importFiles(files: Iterable<File>, o: ImportOptions = {}): Promise<MediaItem[]> {
  const list = aside([...files]);
  if (!list.length) return Promise.resolve([]);
  return new Promise((resolve) => {
    const batch: Batch = { ...o, project: useEditor.getState().project?.id, jobs: [], passed: 0, resolve };
    batch.jobs = list.map((file, index) => ({ id: newId(), file, index, batch, state: 'open', item: null, stop: null, interrupted: false }));
    for (const j of batch.jobs) jobs.set(j.id, j);
    setUploads((before) => [...before, ...batch.jobs.map(({ id, file }): Upload => ({ id, name: file.name, size: file.size, loaded: 0, status: 'queued', error: null, mediaId: null }))]);
    queue.push(...batch.jobs);
    pump();
  });
}

function pump(): void {
  while (running < PARALLEL && queue.length) {
    const job = queue.shift()!;
    running++;
    void transfer(job).finally(() => { running--; pump(); });
  }
}

async function transfer(job: Job): Promise<void> {
  const { id, file } = job;
  if (!file.size) return fail(job, 'This file is empty.');
  job.stop = new AbortController();
  patch(id, { status: 'uploading' });
  try {
    const item = await api.upload(file, { project: job.batch.project, signal: job.stop.signal, onProgress: (loaded) => patch(id, loaded >= file.size ? { loaded: file.size, status: 'processing' } : { loaded }) });
    job.item = item;
    job.state = 'done';
    const later = job.batch.jobs.slice(job.index + 1).find((j) => j.item && useEditor.getState().media[j.item.id]);
    addMediaItem(item, later?.item?.id ?? null);
    patch(id, { status: 'done', loaded: file.size, mediaId: item.id });
    through(job);
  } catch (e) {
    if (isCancelled(e)) return;
    job.interrupted = e instanceof ApiError && e.status === 0;
    fail(job, messageOf(e), isTemporary(e));
  }
}

function fail(job: Job, error: string, canRetry = false): void {
  job.state = 'failed';
  patch(job.id, { status: 'failed', error, canRetry });
  through(job);
}

/** Hands over what is complete from the start of the batch. A file that worked on a later try is handed over at once. */
function through(job: Job): void {
  const { batch } = job;
  if (job.index < batch.passed) {
    if (job.item) { batch.onReady?.(job.item, job.index); drop([job.id]); }
    return;
  }
  while (batch.passed < batch.jobs.length && batch.jobs[batch.passed].state !== 'open') {
    const { item, index } = batch.jobs[batch.passed++];
    if (item) batch.onReady?.(item, index);
  }
  if (batch.passed < batch.jobs.length) return;
  drop(batch.jobs.filter((j) => j.state === 'done').map((j) => j.id));
  batch.resolve(batch.jobs.flatMap((j) => j.item ?? []));
}

/** Stops an upload, or takes a failed one out of the list. */
export function cancelUpload(id: string): void {
  const job = jobs.get(id);
  if (!job || job.state === 'done') return;
  const wasOpen = job.state === 'open';
  job.state = 'cancelled';
  queue = queue.filter((j) => j !== job);
  job.stop?.abort();
  drop([id]);
  if (wasOpen) through(job);
}
export function cancelAllUploads(): void { for (const id of [...jobs.keys()]) cancelUpload(id); }

export function retryUpload(id: string): void {
  const job = jobs.get(id);
  if (job?.state !== 'failed') return;
  job.state = 'open';
  job.interrupted = false;
  patch(id, { status: 'queued', error: null, loaded: 0 });
  queue.push(job);
  pump();
}
/** The server is back: goes on with what its absence interrupted. */
export function retryInterrupted(): void { for (const j of [...jobs.values()]) if (j.interrupted) retryUpload(j.id); }

/** Where a file stands in the upload list. */
export const uploadOf = (file: File): string | undefined => [...jobs.values()].find((j) => j.file === file)?.id;

const isActive = (u: Upload) => u.status !== 'done' && u.status !== 'failed';
export const isUploading = (): boolean => useEditor.getState().uploads.some(isActive);
/** Progress of everything that is on its way, null when nothing is. */
export function uploadProgress(uploads: Upload[] = useEditor.getState().uploads): { files: number; left: number; part: number } | null {
  if (!uploads.some(isActive)) return null;
  const counted = uploads.filter((u) => u.status !== 'failed'), total = counted.reduce((n, u) => n + u.size, 0);
  return { files: counted.length, left: counted.filter(isActive).length, part: total ? counted.reduce((n, u) => n + u.loaded, 0) / total : 0 };
}

// ---------------------------------------------------------------- where files come from

const EXTENSIONS = /\.(mp4|m4v|mov|mkv|webm|avi|mts|m2ts|ts|mpg|mpeg|wmv|flv|3gp|ogv|mxf|mp3|wav|m4a|aac|flac|ogg|oga|opus|aif|aiff|wma|jpe?g|png|gif|webp|avif|heic|heif|bmp|tiff?|svg)$/i;
/** For `<input type="file" accept>`. */
export const ACCEPT = 'video/*,audio/*,image/*,.mkv,.mts,.m2ts,.mxf,.flac,.opus,.heic,.heif,.avif,.srt,.vtt';
export const isSubtitleFile = (f: File): boolean => /\.(srt|vtt)$/i.test(f.name);
const isUsable = (f: File) => /^(video|audio|image)\//.test(f.type) || EXTENSIONS.test(f.name) || isSubtitleFile(f);

const readAll = async (dir: FileSystemDirectoryEntry): Promise<File[]> => {
  const reader = dir.createReader(), entries: FileSystemEntry[] = [];
  // Each call returns only some of them.
  for (;;) {
    const some = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!some.length) break;
    entries.push(...some);
  }
  const shown = entries.filter((e) => !e.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const files = await Promise.all(shown.map((e) => (e.isDirectory
    ? readAll(e as FileSystemDirectoryEntry)
    : new Promise<File[]>((resolve) => (e as FileSystemFileEntry).file((f) => resolve(isUsable(f) ? [f] : []), () => resolve([]))))));
  return files.flat();
};

/** Files of a drop, with everything usable in dropped folders. Must be called right in the event handler. */
export function filesFromDrop(data: DataTransfer): Promise<File[]> {
  const parts = [...data.items].filter((i) => i.kind === 'file').map((i) => {
    const entry = i.webkitGetAsEntry?.(), file = i.getAsFile();
    return entry?.isDirectory ? readAll(entry as FileSystemDirectoryEntry).catch(() => []) : Promise.resolve(file ? [file] : []);
  });
  return Promise.all(parts).then((x) => x.flat());
}

/** Pictures that are nowhere else than here until they are on the server. */
const onlyCopies = new WeakSet<File>();
/** Files of a paste. Pictures from the clipboard are all called "image.png", so they get a name with the time. */
export function filesFromPaste(data: DataTransfer | null, now = new Date()): File[] {
  const files = [...(data?.files ?? [])], stamp = `${now.toLocaleDateString('sv-SE')} ${now.toLocaleTimeString('sv-SE').replace(/:/g, '.')}`;
  return files.map((f) => {
    if (!/^image\.\w+$/.test(f.name)) return f;
    const picture = new File([f], `Pasted image ${stamp}${f.name.slice(5)}`, { type: f.type });
    onlyCopies.add(picture);
    return picture;
  });
}

/** Leaving now would stop an upload, or lose a pasted picture whose upload has failed. */
const isAtRisk = () => isUploading() || [...jobs.values()].some((j) => j.state === 'failed' && onlyCopies.has(j.file));
if (typeof window !== 'undefined') window.addEventListener('beforeunload', (e) => { if (isAtRisk()) e.preventDefault(); });
