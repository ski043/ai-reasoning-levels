// Unsaved work on this computer. Every change is written to localStorage before anything else happens, so a reload
// a millisecond later finds it. Projects too big for localStorage go to IndexedDB, which is not synchronous; until
// that write is done the page asks before it closes.
import type { Project } from '@shared/types';
import { notify } from './store';

export interface Draft {
  /** Version of the server this work is based on. */
  base: number;
  /** ms since 1970 */
  at: number;
  project: Project;
}
/** What one tab left behind for a project. */
export interface FoundDraft { key: string; own: boolean; draft: Draft; /** Fingerprints of what was sent and not yet confirmed. */ sent: string[] }

const DRAFT = 'rushes.draft.', SENT = 'rushes.sent.', TAB = 'rushes.tab';
const MAX_SENT = 30;

// ---------------------------------------------------------------- one name per tab

let tab = '';
/** Survives reloads of this tab. A duplicated tab starts with the same name and gets a new one as soon as that shows. */
function tabId(): string {
  if (tab) return tab;
  try { tab = sessionStorage.getItem(TAB) ?? ''; } catch { /* blocked: a name for this page view will do */ }
  if (!tab) rename(); else holdName();
  return tab;
}
function rename(): void {
  tab = crypto.getRandomValues(new Uint32Array(2)).join('');
  try { sessionStorage.setItem(TAB, tab); } catch { /* see above */ }
  holdName();
  if (holding) { const { projectId } = holding; holding.release(); holdProject(projectId); }
}
const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
function holdName(): void {
  const mine = tab;
  // After a reload the old page may hold the name for a moment, so only a longer wait means a second tab. Any other
  // error means that there are no locks here, for example because the browser blocks everything a site could store.
  locks?.request(`rushes.tab.${mine}`, { signal: AbortSignal.timeout(1500) }, () => new Promise(() => {}))
    .catch((e: unknown) => { if (tab === mine && e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError')) rename(); });
}
/** Names of the locks that are held in all tabs; empty when nobody can tell. */
const heldLocks = async (): Promise<string[]> => ((await locks?.query().catch(() => undefined))?.held ?? []).flatMap((l) => l.name ?? []);

const openLock = (projectId: string, name: string) => `rushes.open.${projectId}.${name}`;
let holding: { projectId: string; release: () => void } | null = null;
/** Shows other tabs that this one has the project open, so they leave its unsaved work alone. */
export function holdProject(projectId: string): void {
  releaseProject();
  if (!locks) return;
  let release = () => {};
  const until = new Promise<void>((resolve) => { release = resolve; });
  holding = { projectId, release };
  locks.request(openLock(projectId, tabId()), { mode: 'shared' }, () => until).catch(() => { /* no locks: other tabs cannot be told */ });
}
export function releaseProject(): void { holding?.release(); holding = null; }

const draftKey = (projectId: string) => `${DRAFT}${projectId}.${tabId()}`;
const sentKey = (projectId: string) => `${SENT}${projectId}.${tabId()}`;

// ---------------------------------------------------------------- IndexedDB

const STORE = 'drafts';
/** Even asking for it can be forbidden. */
function canStore(): boolean { try { return typeof indexedDB !== 'undefined' && !!indexedDB; } catch { return false; } }
let opening: Promise<IDBDatabase> | null = null;
function database(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('rushes', 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { opening = null; reject(req.error); };
  });
  return opening;
}
async function inStore<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await database()).transaction(STORE, mode), req = work(tx.objectStore(STORE));
  tx.commit?.();
  return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(req.result); tx.onerror = tx.onabort = () => reject(tx.error); });
}

// ---------------------------------------------------------------- writing

/** Number of the newest change and of the newest one that is stored. */
let written = 0, stored = 0;
/** Stands in localStorage for a draft that is in IndexedDB. */
const BIG = '{"big":true}';
/** The newest change exists only in memory: closing the page now would lose it. */
export const isDraftAtRisk = (): boolean => stored < written;

/** Keeps the present state. Synchronous whenever it fits into localStorage. */
export function writeDraft(projectId: string, base: number, project: Project): void {
  const key = draftKey(projectId), draft: Draft = { base, at: Date.now(), project }, mine = ++written;
  const done = () => { stored = Math.max(stored, mine); };
  try { localStorage.setItem(key, JSON.stringify(draft)); done(); return; } catch { /* too big or blocked */ }
  let marked = true;
  try { localStorage.setItem(key, BIG); } catch { marked = false; }
  const store = canStore() ? inStore('readwrite', (s) => s.put({ ...draft, marked }, key)) : Promise.reject(new Error('blocked'));
  store.then(done, warnOnce);
}
let isWarned = false;
/** The page also asks before it closes while something is only in memory. */
function warnOnce(): void {
  if (!isWarned) notify({ kind: 'info', text: 'This browser does not let Rushes keep anything on this computer. Your work is safe as soon as it says “Saved”; do not close the page before.', key: 'no-storage' });
  isWarned = true;
}

/** The server has everything. */
export function removeDraft(projectId: string): void {
  stored = written;
  removeKey(draftKey(projectId));
  clearSent(projectId);
}

function removeKey(key: string): void {
  let big = true;
  try { big = localStorage.getItem(key) === BIG; localStorage.removeItem(key); } catch { /* blocked */ }
  if (big && canStore()) void inStore('readwrite', (s) => s.delete(key)).catch(() => {});
}

/** Remembers what is about to be sent: if the answer gets lost, it is recognised on the server later. */
export function noteSent(projectId: string, print: string): void {
  try { localStorage.setItem(sentKey(projectId), JSON.stringify([...readSent(sentKey(projectId)).filter((x) => x !== print), print].slice(-MAX_SENT))); } catch { /* the running page remembers it too */ }
}
export function clearSent(projectId: string): void { try { localStorage.removeItem(sentKey(projectId)); } catch { /* blocked */ } }
function readSent(key: string): string[] { try { return JSON.parse(localStorage.getItem(key) ?? '[]') as string[]; } catch { return []; } }

// ---------------------------------------------------------------- finding

/**
 * The unsaved work for a project: this tab's own, or else the newest one of a tab that is closed.
 * Work of a tab that is still open is that tab's business.
 */
export async function findDraft(projectId: string): Promise<FoundDraft | null> {
  const mine = draftKey(projectId), prefix = `${DRAFT}${projectId}.`, keys = new Set<string>([mine]);
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith(prefix)) keys.add(k); } } catch { /* blocked */ }
  if (canStore()) for (const k of await inStore('readonly', (s) => s.getAllKeys()).catch(() => [])) if (String(k).startsWith(prefix)) keys.add(String(k));
  const held = new Set(keys.size > 1 ? await heldLocks() : []);
  const found: FoundDraft[] = [];
  for (const key of keys) {
    const name = key.slice(prefix.length);
    if (key !== mine && held.has(openLock(projectId, name))) continue;
    const draft = await readDraft(key);
    if (draft) found.push({ key, own: key === mine, draft, sent: readSent(`${SENT}${projectId}.${name}`) });
  }
  return found.sort((a, b) => Number(b.own) - Number(a.own) || b.draft.at - a.draft.at)[0] ?? null;
}

async function readDraft(key: string): Promise<Draft | null> {
  let local: (Draft & { big?: boolean }) | null = null;
  try { local = JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { /* damaged or blocked */ }
  if (local && !local.big) return local.project ? local : null;
  if (!canStore()) return null;
  const big = await inStore<(Draft & { marked: boolean }) | undefined>('readonly', (s) => s.get(key)).catch(() => undefined);
  // Its marker is gone: the server had everything, only deleting this copy did not finish.
  if (big?.marked && !local) { removeKey(key); return null; }
  return big ?? null;
}

/** Forgets a draft that was found, for example after this tab has taken it over under its own name. */
export function forgetDraft(found: FoundDraft): void {
  removeKey(found.key);
  try { localStorage.removeItem(found.key.replace(DRAFT, SENT)); } catch { /* blocked */ }
}

// ---------------------------------------------------------------- fingerprints

/** The same for equal projects however their keys are ordered; id and version do not count. */
export function fingerprint(project: Project): string {
  const { id: _i, version: _v, ...content } = project;
  const text = JSON.stringify(content, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${text.length.toString(36)}-${(h2 >>> 0).toString(36)}${(h1 >>> 0).toString(36)}`;
}
