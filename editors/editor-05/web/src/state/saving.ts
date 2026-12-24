import { checkProject, cleanProject } from '../../../shared/model/schema.ts';
import type { Project } from '../../../shared/model/types.ts';
import { mergeProjects } from '../edit/merge.ts';
import { entryOf, withoutLost } from '../edit/model.ts';
import { settle } from '../edit/ops.ts';
import { api, ApiError } from '../lib/api.ts';
import { absorb, blankProject, isDragging, mediaOf, openDoc, store, toast } from './editor.ts';

/**
 * Saves by itself. Every change is first written into the browser, where a
 * reload or a crash cannot harm it, and shortly after sent to the server.
 */

const DELAY = 500;
const RETRY = 3000;

/** The project as the server knows it. */
let synced: Project = blankProject();
let timer = 0;
let running: Promise<void> | null = null;
let keep = false;

/** The next save replaces much at once, so the server keeps what was there before. */
export const keepBefore = (): void => { keep = true; };

interface Draft { version: number; doc: Project; at: number }
const draftKey = (id: string): string => `kerf:draft:${id || 'new'}`;

function writeDraft(p: Project): void {
  const text = JSON.stringify({ version: synced.version, doc: p, at: Date.now() } satisfies Draft);
  try {
    localStorage.setItem(draftKey(p.id), text);
  } catch {
    // The storage is full: old drafts of other projects make room.
    for (const key of Object.keys(localStorage)) if (key.startsWith('kerf:draft:') && key !== draftKey(p.id)) localStorage.removeItem(key);
    try { localStorage.setItem(draftKey(p.id), text); } catch { void flush(); }
  }
}

function readDraft(id: string): Draft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(draftKey(id)) ?? 'null') as Draft | null;
    return draft && typeof draft === 'object' && draft.doc && Array.isArray(draft.doc.clips) ? draft : null;
  } catch { return null; }
}
const dropDraft = (id: string): void => { try { localStorage.removeItem(draftKey(id)); } catch { /* nothing to drop */ } };

const body = (p: Project): Project => ({ ...p, id: synced.id, version: synced.version });
const equal = (a: Project, b: Project): boolean => JSON.stringify({ ...a, id: 0, version: 0 }) === JSON.stringify({ ...b, id: 0, version: 0 });

let seen: Project | null = null;
store.subscribe(() => {
  const { doc, phase } = store.get();
  if (phase !== 'ready' || doc === seen || isDragging()) return;
  seen = doc;
  if (doc === synced) return;
  writeDraft(doc);
  store.set((s) => (s.save === 'offline' || s.save === 'conflict' || s.save === 'saving' ? {} : { save: 'dirty' }));
  schedule(DELAY);
});

function schedule(delay: number): void {
  clearTimeout(timer);
  timer = window.setTimeout(() => void flush(), delay);
}

/** Saves what is not saved yet. Resolves when the server has it, or it failed. */
export function flush(): Promise<void> {
  clearTimeout(timer);
  running ??= send().finally(() => { running = null; });
  return running;
}

async function send(): Promise<void> {
  for (let round = 0; round < 50; round++) {
    const s = store.get();
    const doc = s.doc;
    if (s.phase !== 'ready' || s.save === 'conflict' || isDragging()) {
      if (isDragging()) schedule(DELAY);
      return;
    }
    if (doc === synced || (s.stored && equal(doc, synced))) {
      // It has to stay the very same object: that is how everything else sees that nothing is left to save.
      synced = Object.assign(doc, { version: synced.version });
      seen = doc;
      dropDraft(doc.id);
      store.set({ save: s.stored ? 'saved' : 'new', saveError: '' });
      return;
    }
    store.set({ save: 'saving' });
    try {
      if (!s.stored) {
        const { id: _id, version: _version, ...rest } = doc;
        const made = await api.createProject(rest);
        synced = { ...doc, id: made.id, version: made.version };
        dropDraft('');
        window.history.replaceState(null, '', `?project=${encodeURIComponent(made.id)}`);
        const now = store.get().doc;
        const named = { ...now, id: made.id, version: made.version };
        if (now === doc) synced = named;
        store.set((q) => ({
          doc: named, stored: true,
          past: q.past.map((step) => ({ ...step, before: { ...step.before, id: made.id }, after: { ...step.after, id: made.id } })),
          future: q.future.map((step) => ({ ...step, before: { ...step.before, id: made.id }, after: { ...step.after, id: made.id } })),
        }));
      } else {
        const saved = await api.saveProject(synced.id, body(doc), keep);
        keep = false;
        synced = store.get().doc === doc ? doc : { ...doc };
        synced = Object.assign(synced === doc ? doc : synced, { version: saved.version });
      }
    } catch (error) {
      const problem = error as ApiError;
      if (problem.status === 409) {
        if (await settleConflict()) continue;
        return;
      }
      if (problem.offline || !(problem instanceof ApiError)) {
        store.set({ save: 'offline', saveError: problem.message });
        schedule(RETRY);
        return;
      }
      if (problem.status === 400 && await leaveOutLost()) continue;
      store.set({ save: 'error', saveError: problem.message });
      if (problem.status === 404 && s.stored) {
        // Somebody deleted the project. It is created again under a new name.
        synced = blankProject();
        store.set({ stored: false });
        toast('This project was deleted on the server. A new copy is being saved.', 'bad');
        continue;
      }
      toast(`This change could not be saved: ${problem.message}`, 'bad');
      return;
    }
  }
}

const isThere = (id: string): boolean => !!mediaOf(id);

/** Somebody deleted a file that was not saved in any project yet. Without it, everything else can be saved. */
async function leaveOutLost(): Promise<boolean> {
  try { await refreshMedia(); } catch { return false; }
  const { doc, selection } = store.get();
  const left = withoutLost(doc, isThere);
  if (left === doc || isDragging()) return false;
  store.set({ doc: left, selection: new Set([...selection].filter((id) => entryOf(left, id))), cut: null });
  toast('A file was deleted in the meantime. What was made from it had to be taken out of the video.', 'bad', undefined, 12);
  return true;
}

/** Somebody else saved first. Their changes and ours are put together. */
async function settleConflict(): Promise<boolean> {
  const theirs = cleanProject(await api.project(synced.id));
  await refreshMedia();
  if (isDragging()) {
    // Not while something is being held. The next try asks again.
    store.set({ save: 'dirty' });
    schedule(DELAY);
    return false;
  }
  // Work went on while the answer was on its way.
  const mine = store.get().doc;
  if (equal(theirs, mine)) {
    synced = Object.assign(mine, { version: theirs.version });
    return true;
  }
  const merged = mergeProjects(synced, mine, theirs);
  if (checkProject(merged, mediaOf) === null) {
    synced = theirs;
    absorb(merged);
    tellMerged();
    return true;
  }
  store.set({ save: 'conflict', dialog: { kind: 'conflict', theirs } });
  return false;
}

let told = 0;
function tellMerged(): void {
  if (Date.now() - told > 60_000) toast('Changes from another window were added.', 'info');
  told = Date.now();
}

export function keepMine(theirs: Project): void {
  synced = theirs;
  keepBefore();
  store.set({ save: 'dirty', dialog: null });
  void flush();
}

export function takeTheirs(theirs: Project): void {
  synced = theirs;
  openDoc(theirs, true);
  synced = store.get().doc;
  seen = synced;
  dropDraft(theirs.id);
  store.set({ save: 'saved', dialog: null });
}

export async function keepBoth(theirs: Project): Promise<void> {
  const { id: _id, version: _version, ...rest } = store.get().doc;
  await api.createProject({ ...rest, name: `${rest.name} (my version)` });
  takeTheirs(theirs);
  toast('Your version was saved as a project of its own.', 'good');
}

export async function refreshMedia(): Promise<void> {
  const list = await api.media();
  const known = store.get().media;
  // The same list again must not draw everything again.
  if (list.length === known.size && list.every((m) => JSON.stringify(m) === JSON.stringify(known.get(m.id)))) return;
  store.set({ media: new Map(list.map((m) => [m.id, m])) });
}

/** Opens the project from the address, or a blank one. */
export async function openFromAddress(): Promise<void> {
  const id = new URLSearchParams(window.location.search).get('project');
  store.set({ phase: 'loading', dialog: null });
  try {
    await refreshMedia();
    if (!id) {
      const draft = readDraft('');
      synced = blankProject();
      openDoc(draft ? { ...withoutLost(cleanProject(draft.doc), isThere), id: '' } : synced, false);
      synced = draft ? blankProject() : store.get().doc;
      seen = draft ? null : synced;
      store.set({ phase: 'ready', save: 'new' });
      return;
    }
    const raw = await api.project(id);
    const theirs = cleanProject(raw);
    openDoc(theirs, true);
    synced = store.get().doc;
    seen = synced;
    store.set({ phase: 'ready', save: 'saved' });
    const draft = readDraft(id);
    if (!draft) return;
    const mine = { ...withoutLost(cleanProject(draft.doc), isThere), id, version: theirs.version };
    if (equal(mine, theirs)) dropDraft(id);
    else if (draft.version === theirs.version && checkProject(mine, mediaOf) === null) {
      // The page was closed before the last change was sent.
      store.set({ doc: mine });
    } else {
      dropDraft(id);
      const { id: _id, version: _version, ...rest } = mine;
      if (draft.version < theirs.version && checkProject(rest, mediaOf) === null) {
        await api.createProject({ ...rest, name: `${rest.name} (recovered)` });
        toast('Unsaved changes from this browser were kept as a project of their own: “(recovered)”.', 'info', undefined, 12);
      }
    }
  } catch (error) {
    const problem = error as ApiError;
    if (problem.status === 404) store.set({ phase: 'missing', problem: 'This project does not exist. It may have been deleted.' });
    else store.set({ phase: 'error', problem: problem.message });
  }
}

/** Opens another project without loading the page again. */
export async function goTo(id: string | null): Promise<void> {
  if (store.get().save !== 'saved' && store.get().save !== 'new') await flush();
  window.history.pushState(null, '', id ? `?project=${encodeURIComponent(id)}` : '/');
  await openFromAddress();
}

window.addEventListener('popstate', () => void openFromAddress());

// The last change also reaches the server when the window is closed right after it.
window.addEventListener('pagehide', () => {
  const { doc, stored, phase } = store.get();
  if (phase !== 'ready' || !stored || doc === synced || running) return;
  const text = JSON.stringify(body(doc));
  if (text.length < 60000) void fetch(`/api/projects/${synced.id}`, { method: 'PUT', body: text, keepalive: true, headers: { 'Content-Type': 'application/json' } }).catch(() => undefined);
});

/** Shows what somebody else changed in the meantime. Whatever is being done here comes first. */
async function catchUp(): Promise<void> {
  const calm = (): boolean => { const { stored, save, phase, doc } = store.get(); return phase === 'ready' && stored && save === 'saved' && doc === synced && !running && !isDragging(); };
  if (!calm() || document.hidden) return;
  if ((await api.projectVersion(synced.id)) <= synced.version) return;
  const theirs = cleanProject(await api.project(synced.id));
  await refreshMedia();
  if (!calm() || theirs.id !== synced.id || theirs.version <= synced.version) return;
  synced = settle(theirs);
  seen = synced;
  absorb(synced);
  tellMerged();
}
const quietly = (work: () => Promise<void>) => (): void => { if (store.get().phase === 'ready' && !document.hidden) work().catch(() => undefined); };
window.addEventListener('focus', quietly(catchUp));
window.addEventListener('focus', quietly(refreshMedia));
setInterval(quietly(catchUp), 10_000);
setInterval(quietly(refreshMedia), 30_000);
window.addEventListener('online', () => { if (store.get().save === 'offline') void flush(); });
