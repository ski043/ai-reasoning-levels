import { newId } from './id.ts';

/**
 * A recording cannot be made again. While it runs, every second of it is also written into the browser,
 * and there it stays until the server has it, whether the page is reloaded or crashes or the server is away.
 */

interface Head { id: string; name: string; type: string }
interface Part { tape: string; data: ArrayBuffer }

export interface Tape {
  add: (part: Blob) => void;
  /** The server has it, or nobody wants it. */
  forget: () => Promise<void>;
  /** It could not be sent. Somebody else may try again. */
  release: () => void;
}
export interface LeftTape extends Tape { name: string; data: Blob }

const asked = <T>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
const written = (t: IDBTransaction): Promise<void> => new Promise((resolve, reject) => { t.oncomplete = () => resolve(); t.onabort = () => reject(t.error); });

let opened: Promise<IDBDatabase> | null = null;
const database = (): Promise<IDBDatabase> => opened ??= new Promise((resolve, reject) => {
  const request = indexedDB.open('kerf-recordings', 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('heads', { keyPath: 'id' });
    request.result.createObjectStore('parts', { autoIncrement: true }).createIndex('tape', 'tape');
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => { opened = null; reject(request.error); };
});

/** A tape belongs to one window, as long as that window lives. Null if another one has it. */
function hold(id: string): Promise<(() => void) | null> {
  return new Promise((resolve, reject) => {
    navigator.locks.request(`kerf:tape:${id}`, { ifAvailable: true }, (lock) => {
      if (!lock) { resolve(null); return undefined; }
      return new Promise<void>((free) => resolve(free));
    }).catch(reject);
  });
}

async function erase(id: string): Promise<void> {
  const t = (await database()).transaction(['heads', 'parts'], 'readwrite');
  t.objectStore('heads').delete(id);
  const parts = t.objectStore('parts');
  parts.index('tape').openKeyCursor(IDBKeyRange.only(id)).onsuccess = (e) => {
    const cursor = (e.target as IDBRequest<IDBCursor | null>).result;
    if (cursor) { parts.delete(cursor.primaryKey); cursor.continue(); }
  };
  await written(t);
}

/** Begins to keep a recording. If the browser has no room for it, or a private window forbids it, it is only recorded. */
export function newTape(name: string, type: string): Tape {
  const id = newId('r');
  let free: (() => void) | null = null;
  let over = false;
  const put = async (store: 'heads' | 'parts', value: Head | Part): Promise<void> => {
    const t = (await database()).transaction(store, 'readwrite');
    t.objectStore(store).add(value);
    await written(t);
  };
  let last = (async () => {
    free = await hold(id);
    await put('heads', { id, name, type });
  })().catch(() => { over = true; });
  return {
    add: (part) => {
      last = last.then(async () => { if (!over) await put('parts', { tape: id, data: await part.arrayBuffer() }); }).catch(() => { over = true; });
    },
    forget: async () => { over = true; await last; await erase(id).catch(() => undefined); free?.(); },
    release: () => { void last.then(() => free?.()); },
  };
}

/** Recordings that never reached the server, and whose window is gone. */
export async function leftTapes(): Promise<LeftTape[]> {
  if (typeof indexedDB === 'undefined' || !navigator.locks) return [];
  const db = await database();
  const found: LeftTape[] = [];
  for (const { id } of await asked(db.transaction('heads').objectStore('heads').getAll() as IDBRequest<Head[]>)) {
    const free = await hold(id);
    if (!free) continue;
    const t = db.transaction(['heads', 'parts']);
    const [head, parts] = await Promise.all([asked(t.objectStore('heads').get(id) as IDBRequest<Head | undefined>), asked(t.objectStore('parts').index('tape').getAll(id) as IDBRequest<Part[]>)]);
    if (!head) { free(); continue; }
    found.push({ name: head.name, data: new Blob(parts.map((p) => p.data), { type: head.type }), add: () => undefined, forget: async () => { await erase(id).catch(() => undefined); free(); }, release: free });
  }
  return found;
}
