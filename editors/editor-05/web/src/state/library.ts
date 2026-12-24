import type { MediaItem } from '../../../shared/model/types.ts';
import { api, ApiError, upload } from '../lib/api.ts';
import { newId } from '../lib/id.ts';
import { leftTapes, type Tape } from '../lib/tape.ts';
import { store, toast, type Upload } from './editor.ts';

/** Importing files: a few at a time, with progress, and again after a lost connection. */

const AT_ONCE = 2;
const waiting: (() => Promise<void>)[] = [];
const running = new Map<string, () => void>();
let busy = 0;

const change = (id: string, patch: Partial<Upload>): void => store.set((s) => ({ uploads: s.uploads.map((u) => (u.id === id ? { ...u, ...patch } : u)) }));
const drop = (id: string): void => store.set((s) => ({ uploads: s.uploads.filter((u) => u.id !== id) }));

function next(): void {
  while (busy < AT_ONCE && waiting.length > 0) {
    busy++;
    void waiting.shift()!().finally(() => { busy--; next(); });
  }
}

export function addMedia(item: MediaItem): void {
  store.set((s) => ({ media: new Map(s.media).set(item.id, item) }));
}

/** Vector graphics become a large picture, because every other part works with pixels. */
async function fromSvg(file: File): Promise<{ data: Blob; name: string }> {
  const text = await file.text();
  const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  if (root.nodeName !== 'svg') throw new ApiError(400, 'This SVG file is damaged.');
  const box = root.getAttribute('viewBox')?.split(/[\s,]+/).map(Number);
  const size = (key: string) => { const v = root.getAttribute(key); return v && !v.includes('%') ? Number.parseFloat(v) : 0; };
  const w = size('width') || box?.[2] || 512;
  const h = size('height') || box?.[3] || 512;
  const k = 2048 / Math.max(w, h);
  root.setAttribute('width', String(Math.round(w * k)));
  root.setAttribute('height', String(Math.round(h * k)));
  if (!box) root.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!data) throw new Error('empty');
    return { data, name: file.name.replace(/\.svg$/i, '') + '.png' };
  } catch {
    throw new ApiError(400, 'This SVG file cannot be drawn.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Files that are on their way, so that a page that was closed too early can tell which ones are missing. */
const NOTE = 'kerf:importing';
const cutOff: [string, number][] = (() => { try { const list = JSON.parse(sessionStorage.getItem(NOTE) ?? '[]') as [string, number][]; sessionStorage.removeItem(NOTE); return list; } catch { return []; } })();
const note = (): void => { try { sessionStorage.setItem(NOTE, JSON.stringify(store.get().uploads.filter((u) => u.state !== 'failed' && !taped.has(u.id)).map((u) => [u.name, u.size]))); } catch { /* private window */ } };
export function tellCutOff(): void {
  const known = [...store.get().media.values()];
  const missing = cutOff.splice(0).filter(([name, size]) => !known.some((m) => m.name === name && m.details?.size === size));
  if (missing.length > 0) toast(`${missing.length === 1 ? `“${missing[0][0]}” was` : `${missing.length} files were`} still being imported when the page was closed. Please import ${missing.length === 1 ? 'it' : 'them'} again.`, 'info', undefined, 12);
}

/** Recordings are also kept in the browser until they are here. */
const taped = new Set<string>();
let unsent = true;
/** A recording that could not be sent stays in the browser, and is tried again later. */
export function keepForLater(tape: Tape): void {
  tape.release();
  unsent = true;
}
/** Fetches recordings that never arrived, because the page was closed or the server was away. */
export async function fetchTapes(): Promise<void> {
  if (!unsent) return;
  unsent = false;
  const arrived: string[] = [];
  for (const tape of await leftTapes().catch(() => [])) {
    try {
      if (tape.data.size > 0) { const item = await upload(tape.data, tape.name, () => undefined).done; addMedia(item); arrived.push(item.name); }
      await tape.forget();
    } catch (error) {
      // Of some nothing but a beginning is left, which is no file.
      if ((error as ApiError).status === 400) await tape.forget();
      else keepForLater(tape);
    }
  }
  if (arrived.length > 0) toast(`${arrived.length === 1 ? `The recording “${arrived[0]}”` : `${arrived.length} recordings`} had not reached the server yet. ${arrived.length === 1 ? 'It is' : 'They are'} in your library now.`, 'good', undefined, 12);
}

/** Uploads files. Resolves with what was imported, in the order of the files. */
export async function importFiles(files: readonly (File | { data: Blob; name: string; tape?: Tape })[]): Promise<MediaItem[]> {
  const jobs = files.map((file) => new Promise<MediaItem | null>((resolve) => {
    const id = newId('u');
    const name = file.name || 'Untitled';
    const size = 'data' in file ? file.data.size : file.size;
    const preview = !('data' in file) && file.type.startsWith('image/') && file.size < 20e6 ? URL.createObjectURL(file) : undefined;
    const tape = 'data' in file ? file.tape : undefined;
    if (tape) taped.add(id);
    store.set((s) => ({ uploads: [...s.uploads, { id, name, size, progress: 0, state: 'waiting', preview }] }));
    note();
    let cancelled = false;
    running.set(id, () => { cancelled = true; });
    waiting.push(async () => {
      let item: MediaItem | null = null;
      for (let attempt = 0; !cancelled && !item; attempt++) {
        change(id, { state: 'sending', progress: 0, error: undefined });
        try {
          const source = 'data' in file ? file : /\.svg$/i.test(name) || file.type === 'image/svg+xml' ? await fromSvg(file) : { data: file as Blob, name };
          const job = upload(source.data, source.name, (progress) => change(id, { progress, state: progress >= 1 ? 'checking' : 'sending' }));
          running.set(id, () => { cancelled = true; job.abort(); });
          item = await job.done;
        } catch (error) {
          const problem = error as ApiError;
          if (cancelled || problem.status === -1) break;
          if (problem.offline && attempt < 20) {
            change(id, { state: 'waiting', error: 'Waiting for the server…' });
            await new Promise((r) => setTimeout(r, Math.min(8000, 1000 * 1.6 ** attempt)));
            continue;
          }
          change(id, { state: 'failed', error: problem.message });
          break;
        }
      }
      running.delete(id);
      if (preview) setTimeout(() => URL.revokeObjectURL(preview), 5000);
      if (item) { addMedia(item); drop(id); void tape?.forget(); } else if (cancelled) drop(id);
      taped.delete(id);
      note();
      resolve(item);
    });
  }));
  next();
  const done = (await Promise.all(jobs)).filter((m): m is MediaItem => !!m);
  const failed = files.length - done.length;
  if (failed > 0 && store.get().uploads.some((u) => u.state === 'failed')) {
    const bad = store.get().uploads.filter((u) => u.state === 'failed');
    toast(bad.length === 1 ? `“${bad[0].name}” was not imported: ${bad[0].error}` : `${bad.length} files were not imported. The media panel shows why.`, 'bad');
  }
  return done;
}

export function cancelUpload(id: string): void {
  running.get(id)?.();
  drop(id);
}

export function chooseFiles(accept = 'video/*,audio/*,image/*,.mkv,.mov,.heic,.heif,.m4a,.flac,.avi,.mts,.m2ts,.ts,.webm,.svg', multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    document.body.append(input);
    const done = (files: File[]) => { input.remove(); resolve(files); };
    input.onchange = () => done([...(input.files ?? [])]);
    input.addEventListener('cancel', () => done([]));
    input.click();
  });
}

export async function renameMedia(id: string, name: string): Promise<void> {
  try { addMedia(await api.renameMedia(id, name)); } catch (error) { toast((error as Error).message, 'bad'); }
}

export async function deleteMedia(id: string): Promise<boolean> {
  try {
    await api.deleteMedia(id);
    store.set((s) => { const media = new Map(s.media); media.delete(id); return { media }; });
    return true;
  } catch (error) {
    toast((error as Error).message, 'bad');
    return false;
  }
}

/** Files of a drop, also the ones inside of folders. */
export async function droppedFiles(data: DataTransfer): Promise<File[]> {
  const entries = [...data.items].map((i) => (i.kind === 'file' ? i.webkitGetAsEntry?.() ?? null : null));
  const plain = [...data.files];
  if (!entries.some((e) => e?.isDirectory)) return plain;
  const files: File[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.name.startsWith('.')) return;
    if (entry.isFile) { files.push(await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no))); return; }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const part = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
      if (part.length === 0) break;
      for (const child of part) await walk(child);
    }
  };
  for (const entry of entries) if (entry) await walk(entry).catch(() => undefined);
  return files;
}
