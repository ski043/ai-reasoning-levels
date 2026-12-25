// What was recorded here (screen, camera, voice) exists nowhere else until the server has
// it. So the pieces go into the browser's database while the recording runs, and a finished
// take stays there until the upload is through: after a crash or a reload it can still be
// added, downloaded or deleted.
import { create } from 'zustand';
import * as ops from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { clipEnd } from '../../../../shared/timeline.ts';
import type { Clip, MediaItem } from '../../../../shared/types.ts';
import { api } from '../../api.ts';
import { pipTransform } from '../pip.ts';
import { uploadFile, waitForMedia } from '../upload.ts';
import { takeFile } from './capture.ts';
import { retryMedia } from './mediaActions.ts';
import { addToLibrary } from './projectFiles.ts';

export interface TakeFile {
  file: File;
  role: 'voice' | 'screen' | 'camera';
  /** set once the server has it */
  mediaId?: string;
  /** which part of a long recording, from 0; files of the same part belong side by side */
  part?: number;
}

export interface Take {
  id: string;
  files: TakeFile[];
  /** the project it was recorded for, and where a voice-over belongs on its timeline */
  projectId: string;
  at: number;
  /** null while it is being saved */
  error: string | null;
  /** the page went away while it was being recorded */
  unfinished?: boolean;
  /** the server has it, but the video it belongs to was not open to put it in */
  elsewhere?: boolean;
}

/** a recording that is still running, as the database knows it */
interface LiveTake {
  id: string;
  projectId: string;
  at: number;
  startedAt: number;
  files: { role: TakeFile['role']; label: string; type: string; part?: number }[];
}

interface Piece {
  session: string;
  role: TakeFile['role'];
  /** counts up over the whole recording */
  n: number;
  blob: Blob;
  part?: number;
}

export const useTakes = create<{ takes: Take[] }>()(() => ({ takes: [] }));

const patch = (id: string, p: Partial<Take>) =>
  useTakes.setState((s) => ({ takes: s.takes.map((t) => (t.id === id ? { ...t, ...p } : t)) }));
const show = (take: Take) => useTakes.setState((s) => (s.takes.some((t) => t.id === take.id) ? s : { takes: [...s.takes, take] }));

// ------------------------------------------------------------------ the browser database

/** one transaction on the named stores; resolves once it is on disk */
function db<T = undefined>(stores: string[], mode: IDBTransactionMode, run: (store: (name: string) => IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('reelsmith', 2);
    open.onupgradeneeded = () => {
      const have = open.result.objectStoreNames;
      if (!have.contains('takes')) open.result.createObjectStore('takes', { keyPath: 'id' });
      if (!have.contains('live')) open.result.createObjectStore('live', { keyPath: 'id' });
      if (!have.contains('pieces')) open.result.createObjectStore('pieces', { keyPath: ['session', 'role', 'n'] });
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const base = open.result;
      const tx = base.transaction(stores, mode);
      const request = run((name) => tx.objectStore(name));
      tx.oncomplete = () => {
        base.close();
        resolve(request?.result as T);
      };
      tx.onabort = tx.onerror = () => {
        base.close();
        reject(tx.error);
      };
    };
  });
}

/** best effort: without the database the take still lives in memory */
const persist = (take: Take) => db(['takes'], 'readwrite', (s) => void s('takes').put(take)).then(() => true, () => false);

const piecesOf = (id: string) => IDBKeyRange.bound([id], [id, []]);

const dropLive = (id: string) =>
  db(['live', 'pieces'], 'readwrite', (s) => {
    s('live').delete(id);
    s('pieces').delete(piecesOf(id));
  }).catch(() => {});

// ------------------------------------------------------------------ one tab per take

const holds = new Map<string, () => void>();

/** claims a take for this tab until it is gone; false when another tab has it */
function claim(id: string): Promise<boolean> {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise((resolve) => {
    void navigator.locks.request(`reelsmith-take-${id}`, { ifAvailable: true }, (lock) => {
      resolve(!!lock);
      if (lock) return new Promise<void>((release) => holds.set(id, release));
    });
  });
}

function release(id: string) {
  holds.get(id)?.();
  holds.delete(id);
}

function forget(id: string) {
  useTakes.setState((s) => ({ takes: s.takes.filter((t) => t.id !== id) }));
  void db(['takes'], 'readwrite', (s) => void s('takes').delete(id)).catch(() => {});
  void dropLive(id);
  release(id);
}

// ------------------------------------------------------------------ while recording

export interface Recording {
  id: string;
  /** takes the pieces of one stream (and of one part of it) as they are recorded */
  sink(role: TakeFile['role'], label: string, part?: number): (piece: Blob) => void;
  /** no more pieces; resolves when those there are have been written */
  close(): Promise<void>;
  /** thrown away on purpose */
  discard(): Promise<void>;
  /** it went wrong: what was stored comes back as an unfinished recording */
  abandon(): Promise<void>;
}

export function startRecording(projectId: string, at: number): Recording {
  const live: LiveTake = { id: crypto.randomUUID(), projectId, at, startedAt: Date.now(), files: [] };
  // held by this tab for as long as it records, so that no other tab offers it as lost
  void claim(live.id);
  let open = true;
  const writes: Promise<unknown>[] = [];
  const close = async () => {
    open = false;
    await Promise.all(writes);
  };
  let n = 0;
  return {
    id: live.id,
    sink(role, label, part = 0) {
      const file = { role, label, type: '', part };
      live.files.push(file);
      return (blob) => {
        if (!open) return;
        file.type ||= blob.type;
        const piece: Piece = { session: live.id, role, n: n++, blob, part };
        writes.push(
          db(['live', 'pieces'], 'readwrite', (s) => {
            s('live').put(live);
            s('pieces').put(piece);
          }).catch(() => {}),
        );
      };
    },
    close,
    async discard() {
      await close();
      await dropLive(live.id);
      release(live.id);
    },
    async abandon() {
      await close();
      await recover(live).catch(() => {});
    },
  };
}

/** turns what was stored of an interrupted recording into a take that can be saved */
async function recover(live: LiveTake): Promise<void> {
  const pieces = await db<Piece[]>(['pieces'], 'readonly', (s) => s('pieces').getAll(piecesOf(live.id)));
  const several = live.files.some((f) => (f.part ?? 0) > 0);
  const inOrder = [...live.files].sort((a, b) => (a.part ?? 0) - (b.part ?? 0));
  const files = inOrder.flatMap((f) => {
    const part = f.part ?? 0;
    const own = pieces.filter((p) => p.role === f.role && (p.part ?? 0) === part).sort((a, b) => a.n - b.n);
    const blob = new Blob(own.map((p) => p.blob), { type: f.type });
    return blob.size ? [{ file: takeFile(f.label, blob, new Date(live.startedAt), several ? part + 1 : undefined), role: f.role, part }] : [];
  });
  if (!files.length) {
    await dropLive(live.id);
    return release(live.id);
  }
  const take: Take = { id: live.id, files, projectId: live.projectId, at: live.at, error: 'The recording was interrupted.', unfinished: true };
  if (await persist(take)) await dropLive(live.id);
  show(take);
}

// ------------------------------------------------------------------ saving

/**
 * Takes a finished recording into safe keeping: once this has returned it is in the browser's
 * database, and the dialog that made it can close. Returns the id to save it by.
 */
export async function keepTake(files: Omit<TakeFile, 'mediaId'>[], projectId: string, at: number, recording?: Recording): Promise<string> {
  const take: Take = { id: recording?.id ?? crypto.randomUUID(), files, projectId, at, error: null };
  if (recording) await recording.close();
  else await claim(take.id);
  show(take);
  // the pieces are only let go once the whole take is stored
  if (await persist(take)) await dropLive(take.id);
  return take.id;
}

const saving = new Set<string>();

/**
 * Uploads a take and puts it on the timeline. With `into` it goes into that video instead of
 * the one it was recorded for.
 */
export async function saveTake(id: string, into?: string): Promise<void> {
  let take = useTakes.getState().takes.find((t) => t.id === id);
  if (!take || saving.has(id)) return;
  saving.add(id);
  const moved = !!into && into !== take.projectId;
  if (moved) {
    take = { ...take, projectId: into, at: take.files[0].role === 'voice' ? useEditor.getState().playhead : take.at };
    patch(id, { projectId: take.projectId, at: take.at });
  }
  patch(id, { error: null, unfinished: false, elsewhere: false });
  const state = { ...take, error: null, unfinished: false, elsewhere: false };
  try {
    const items: MediaItem[] = [];
    for (const f of take.files) {
      // after a half finished attempt, what already arrived is not sent twice
      let item = f.mediaId ? await api.getMedia(f.mediaId).catch(() => null) : null;
      if (!item) {
        item = await uploadFile(f.file, take.projectId);
        f.mediaId = item.id;
        await persist(state);
      }
      // the server has the file but could not prepare it: one more go
      else if (item.status === 'failed') item = (await retryMedia(item.id)) ?? item;
      if (item.status !== 'ready') item = await waitForMedia(item.id);
      items.push(item);
    }
    if (moved) addToLibrary(take.projectId, items.map((m) => m.id));
    if (place(take, items)) forget(id);
    else {
      patch(id, { elsewhere: true });
      void persist({ ...state, elsewhere: true });
    }
  } catch (e) {
    const error = e instanceof Error ? e.message : 'The recording could not be saved.';
    patch(id, { error });
    void persist({ ...state, error });
    useEditor.getState().toast(`Your recording is not saved yet: ${error}`, 'error');
  } finally {
    saving.delete(id);
  }
}

export function discardTake(id: string): void {
  forget(id);
}

export function downloadTake(id: string): void {
  for (const f of useTakes.getState().takes.find((t) => t.id === id)?.files ?? []) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f.file);
    a.download = f.file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }
}

/** after a reload: recordings that never made it to the server come back */
export async function restoreTakes(): Promise<void> {
  const stored = await db<Take[]>(['takes'], 'readonly', (s) => s('takes').getAll()).catch(() => []);
  for (const take of stored) {
    if (useTakes.getState().takes.some((t) => t.id === take.id) || !(await claim(take.id))) continue;
    show({ ...take, error: take.elsewhere ? null : (take.error ?? 'The page was closed before it was uploaded.') });
  }
  const running = await db<LiveTake[]>(['live'], 'readonly', (s) => s('live').getAll()).catch(() => []);
  for (const live of running) {
    // one that another tab is still recording is left alone
    if (useTakes.getState().takes.some((t) => t.id === live.id) || !(await claim(live.id))) continue;
    await recover(live).catch(() => release(live.id));
  }
}

/** puts the files of a take on the timeline; false when its video is not the open one */
function place(take: Take, items: MediaItem[]): boolean {
  const { apply, magnetic, select, seek, toast, project } = useEditor.getState();
  if (project?.id !== take.projectId) return false;
  const voice = take.files[0].role === 'voice';
  // a long recording comes in parts, which follow each other; screen and camera of a part lie together
  const parts = new Map<number, { item: MediaItem; role: TakeFile['role'] }[]>();
  take.files.forEach((f, i) => parts.set(f.part ?? 0, [...(parts.get(f.part ?? 0) ?? []), { item: items[i], role: f.role }]));
  let first = '';
  let start = take.at;
  /** where the next part of a voice-over goes on */
  let next: { time: number; lane: number } = { time: take.at, lane: 0 };
  apply(voice ? 'Record voice-over' : 'Add recording', (d) => {
    const added = (id: string) => {
      if (first) return;
      first = id;
      start = ops.findItem(d, id)?.item.start ?? take.at;
    };
    for (const [, part] of [...parts].sort((a, b) => a[0] - b[0])) {
      const screen = part.find((f) => f.role === 'screen')?.item;
      const camera = part.find((f) => f.role === 'camera')?.item;
      if (voice) {
        const id = ops.addMedia(d, part[0].item, { track: 'audio', ...next, magnetic });
        const clip = d.audio.find((a) => a.id === id);
        if (clip) {
          clip.role = 'voice';
          clip.label = 'Voice-over';
          next = { time: clipEnd(clip), lane: clip.track ?? 0 };
        }
        added(id);
      } else if (screen && camera) {
        const main = ops.addMedia(d, screen, { track: 'main', magnetic });
        added(main);
        const under = ops.findItem(d, main)!.item as Clip;
        // the camera never outlasts its screen part, or the next one would land on another track
        const span = clipEnd(under) - under.start;
        const length = Math.min(camera.duration ?? Infinity, span);
        const id = ops.addMedia(d, { ...camera, duration: length }, { track: 'overlay', time: under.start, magnetic });
        const overlay = d.overlays!.find((c) => c.id === id)!;
        ops.coverSpan(overlay, span, camera.duration);
        overlay.transform = pipTransform('bottom-right', d, camera, 0.26);
        overlay.mask = { type: 'rounded', radius: 0.12 };
        overlay.shadow = { blur: 0.03, dx: 0, dy: 0.008, color: '#000000', opacity: 0.45 };
      } else {
        for (const f of part) added(ops.addMedia(d, f.item, { track: 'main', magnetic }));
      }
    }
  });
  select([first]);
  seek(start);
  toast(voice ? 'Voice-over added at the playhead.' : 'Recording added to your video.', 'success');
  return true;
}
