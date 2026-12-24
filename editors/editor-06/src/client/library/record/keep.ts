// Recordings are written to the browser's own storage (IndexedDB) while they are made, and stay there until their files
// are on the server. What a crash, a reload or a failed upload left behind is offered again, in every project.
import { create } from 'zustand';
import { newId } from '../../edit/ops';
import { mediaList, notify, useEditor } from '../../state/store';
import { uploadOf } from '../../state/uploads';
import { from, wavOf } from './wav';

export type RecordingKind = 'voice' | 'camera' | 'screen';
interface KeptFile {
  kind: RecordingKind; type: string;
  /** Voice: samples a second, and how many of them lie before the video ran. */ rate?: number; skip?: number;
  /** On the server already. */ done?: boolean;
}
export interface Kept {
  id: string; projectId?: string; projectName?: string;
  /** Where on the timeline a voice-over belongs. */ time?: number;
  seconds: number; files: KeptFile[];
  /** People stopped it themselves; only the upload is missing. */ finished?: boolean;
}
/** Samples of a voice, or what the browser's recorder made. */
type Part = Int16Array<ArrayBuffer> | Blob;
export interface Made { kind: RecordingKind; file: File }

/** Recordings that were left behind and belong to nobody at the moment. */
export const useKept = create<{ list: Kept[] }>()(() => ({ list: [] }));

// ---------------------------------------------------------------- storage

const TAKES = 'takes', PARTS = 'parts';
let opening: Promise<IDBDatabase> | null = null;
function database(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('rushes-recordings', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(TAKES, { keyPath: 'id' }); req.result.createObjectStore(PARTS); };
    req.onsuccess = () => { req.result.onclose = () => { opening = null; }; resolve(req.result); };
    req.onerror = () => reject(req.error);
  }).catch((e: unknown) => { opening = null; throw e; });
  return opening;
}
/** `work` in one go: all of it is stored, or nothing. */
async function inStore<T>(mode: IDBTransactionMode, work: (takes: IDBObjectStore, parts: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await database()).transaction([TAKES, PARTS], mode), req = work(tx.objectStore(TAKES), tx.objectStore(PARTS));
  return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(req.result); tx.onerror = tx.onabort = () => reject(tx.error); });
}
/** Keys are [recording, number of the file, number of the part]. An empty list comes after every number. */
const partsOf = (id: string, file?: number) => (file === undefined ? IDBKeyRange.bound([id], [id, []]) : IDBKeyRange.bound([id, file], [id, file, []]));

// ---------------------------------------------------------------- whose recording it is

const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
const lockOf = (id: string) => `rushes.recording.${id}`;
/** Shows other tabs that a recording is being looked after. null: another one does already. */
const hold = (id: string, onlyIfFree: boolean): Promise<(() => void) | null> => new Promise((held) => {
  if (!locks) { held(() => {}); return; }
  locks.request(lockOf(id), { ifAvailable: onlyIfFree }, (lock) => (lock ? new Promise<void>((release) => held(release)) : held(null))).catch(() => held(() => {}));
});

/** Recordings this page looks after: they run, or are on their way to the server. */
const live = new Map<string, Keeper>();

/** Looks after one recording from its first second until its files are on the server. */
export class Keeper {
  /** One after the other, so what is stored is always the start of the recording without a hole. */
  private writing: Promise<unknown>;
  private release = () => {};
  private failed = false;
  private readonly count: number[];

  private constructor(private take: Kept, held: Promise<(() => void) | null>) {
    live.set(take.id, this);
    this.count = take.files.map(() => 0);
    this.writing = held.then((release) => { if (release) this.release = release; });
  }
  static begin(take: Omit<Kept, 'id' | 'seconds'>): Keeper {
    const id = newId();
    return new Keeper({ ...take, id, seconds: 0 }, hold(id, false));
  }
  /** Takes over what was left behind. null: it is gone, or another tab was faster. */
  static async find(id: string): Promise<Keeper | null> {
    const release = await hold(id, true);
    if (!release) return null;
    const take = await inStore<Kept | undefined>('readonly', (takes) => takes.get(id)).catch(() => undefined);
    if (!take) { release(); return null; }
    return new Keeper(take, Promise.resolve(release));
  }

  /** Stores more of a file, with what is known about the recording by now. */
  add(file: number, parts: Part[], patch: Partial<Kept> = {}): void {
    this.take = { ...this.take, ...patch };
    const take = this.take, key = [take.id, file, this.count[file]++];
    this.write((takes, store) => { store.put(parts, key); return takes.put(take); });
  }
  note(patch: Partial<Kept>): void {
    this.take = { ...this.take, ...patch };
    const { take } = this;
    this.write((takes) => takes.put(take));
  }
  private write(work: (takes: IDBObjectStore, parts: IDBObjectStore) => IDBRequest): void {
    this.writing = this.writing.then(() => (this.failed ? undefined : inStore('readwrite', work))).catch(() => {
      this.failed = true;
      notify({ kind: 'info', key: 'recording-not-kept', text: 'This browser cannot keep the recording while it runs, perhaps because the disk is full. Do not close the page before it is saved.' });
    });
  }

  /** The files as far as they were stored. */
  async files(): Promise<Made[]> {
    const { id, files } = this.take, out: Made[] = [];
    for (const [i, f] of files.entries()) {
      const parts = f.done ? [] : (await inStore<Part[][]>('readonly', (_, store) => store.getAll(partsOf(id, i)))).flat();
      if (!parts.length) continue;
      const data = f.rate ? [wavOf(from(parts as Int16Array<ArrayBuffer>[], f.skip ?? 0), f.rate)] : parts;
      out.push({ kind: f.kind, file: new File(data, nextName(f.kind, f.type), { type: f.type }) });
    }
    return out;
  }
  /** Ends the watch when all files are on the server, however many tries that takes. What people take out of the upload list is offered again. */
  async settle(made: Made[]): Promise<void> {
    const arrived = await Promise.all(made.map((m) => hasArrived(m.file)));
    if (arrived.every(Boolean)) { await this.forget(); return; }
    this.note({ files: this.take.files.map((f) => (made.some((m, i) => arrived[i] && m.kind === f.kind) ? { ...f, done: true } : f)) });
    await this.leave();
  }
  /** Nobody needs it any more. */
  async forget(): Promise<void> {
    await this.writing;
    const { id } = this.take;
    await inStore('readwrite', (takes, parts) => { parts.delete(partsOf(id)); return takes.delete(id); }).catch(() => {});
    this.end();
  }
  /** Leaves it to whoever wants it. */
  private async leave(): Promise<void> {
    await this.writing;
    this.end();
    await lookForKept();
  }
  private end(): void { live.delete(this.take.id); this.release(); }
}

const hasArrived = (file: File): Promise<boolean> => new Promise((resolve) => {
  const id = uploadOf(file);
  let off = () => {};
  const look = () => {
    const upload = useEditor.getState().uploads.find((u) => u.id === id);
    if (upload && !upload.mediaId) return false;
    off();
    resolve(!!upload);
    return true;
  };
  if (!look()) off = useEditor.subscribe(look);
});

// ---------------------------------------------------------------- what was left behind

/** Shorter ones hold nothing worth a question. */
export const SHORTEST = 0.2;
const awaited = new Set<string>();
/** Finds recordings that nobody looks after. */
export async function lookForKept(): Promise<void> {
  const takes = await inStore<Kept[]>('readonly', (store) => store.getAll()).catch((): Kept[] => []);
  const held = new Set(((await locks?.query().catch(() => undefined))?.held ?? []).map((l) => l.name));
  const others = takes.filter((t) => !live.has(t.id)), free = others.filter((t) => !held.has(lockOf(t.id)));
  useKept.setState({ list: free.filter((t) => t.seconds >= SHORTEST) });
  for (const t of free) if (t.seconds < SHORTEST) void Keeper.find(t.id).then((k) => k?.forget());
  // Another tab is recording. Or this page was loaded again, and the one before has not quite gone.
  for (const { id } of others) if (held.has(lockOf(id)) && !awaited.has(id)) {
    awaited.add(id);
    void locks?.request(lockOf(id), { mode: 'shared' }, () => {}).finally(() => { awaited.delete(id); void lookForKept(); });
  }
}

const NAMES: Record<RecordingKind, string> = { voice: 'Voice-over', camera: 'Camera', screen: 'Screen' };
/** The first number that no file has, not even one that is still on its way. */
export function nextName(kind: RecordingKind, type: string): string {
  const pattern = new RegExp(`^${NAMES[kind]} (\\d+)\\.`), names = [...mediaList(), ...useEditor.getState().uploads].map((m) => m.name);
  const extension = kind === 'voice' ? 'wav' : type.includes('mp4') ? 'mp4' : 'webm';
  return `${NAMES[kind]} ${Math.max(0, ...names.map((n) => Number(pattern.exec(n)?.[1] ?? 0))) + 1}.${extension}`;
}

if (typeof window !== 'undefined') window.addEventListener('beforeunload', (e) => { if (live.size) e.preventDefault(); });
