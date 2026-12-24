// Autosave. Every change is a draft on this computer first (draft.ts) and goes to the server a moment later. One
// request runs at a time. The version it is based on decides whether somebody else was faster.
import type { Project } from '@shared/types';
import { sharing } from '../edit/merge';
import { normaliseProject } from '../edit/ops';
import { api, ApiError, isTemporary, messageOf } from './api';
import { clearSent, fingerprint, forgetDraft, holdProject, isDraftAtRisk, noteSent, releaseProject, removeDraft, writeDraft, type FoundDraft } from './draft';
import { quiet, tellChanges, together } from './elsewhere';
import { readyToMerge } from './history';
import { committedProject, continueAs, end, loadProject, presentStep, replaceProject, setMedia, takeIn, unloadProject, useEditor, type SaveState } from './store';
import { bringBack, missingMedia, restoreMedia } from './trash';

/** ms: after the last change, and at most this long while changes keep coming */
const WAIT = 500, LONGEST = 3000;
const BACKOFF = [1000, 2000, 4000, 8000, 15_000];
/** Browsers let a request outlive its page only if it is small. */
const KEEPALIVE = 60_000;

const DELETED = 'This project was deleted somewhere else. You can keep your work as a new project.';
const CHANGED = 'You and somebody else changed the same things in this project.';

interface ServerState {
  version: number;
  /** This state as an object of the history, or null if it is none of them. */
  project: Project | null;
  /** What this version contains: the common ground when somebody else changes the project too. null if only its number is known. */
  content: Project | null;
  print: string;
  /** The newest own step that is in it; see `nr` of the history. */
  step: number;
}
interface Open {
  id: string;
  server: ServerState;
  /** Fingerprints of what was sent since then without an answer, and which step it was. The server may have any one of these by now. */
  sent: Map<string, number>;
  flight: Promise<void> | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** ms since 1970 of the first change that was not sent yet */
  waitingSince: number;
  /** Failed attempts in a row. */
  failures: number;
  /** HTTP status of the last failure, 0 without an answer. */
  status: number;
  /** The server does not accept this state, so it is not sent again. */
  refused: Project | null;
  /** Newest version that another tab reported. */
  remote: number;
}
let open: Open | null = null;

const saveState = () => useEditor.getState().save;
const show = (patch: Partial<SaveState>) => {
  const now = saveState();
  if (Object.entries(patch).some(([k, v]) => now[k as keyof SaveState] !== v)) useEditor.setState({ save: { ...now, ...patch } });
};
/** Without local changes. */
const isUnchanged = (o: Open) => committedProject() === o.server.project;
/** After a lost answer even an unchanged project has to be sent again: the server may have what was undone since. */
const isDirty = (o: Open) => !isUnchanged(o) || o.sent.size > 0;
const isGone = (e: unknown) => e instanceof ApiError && e.status === 404;
const inConflict = () => saveState().state === 'conflict';

/** By the page before this one, so before every step there is now. */
const sentBefore = (prints: string[]) => new Map(prints.map((print) => [print, 0]));

// ---------------------------------------------------------------- opening and closing

const opened = (id: string, version: number, project: Project | null, print: string, sent: string[] = []): Open =>
  ({ id, server: { version, project, content: project, print, step: project ? presentStep() : 0 }, sent: sentBefore(sent), flight: null, timer: undefined, waitingSince: 0, failures: 0, status: 0, refused: null, remote: version });

function start(o: Open): void {
  stopSaving();
  open = o;
  holdProject(o.id);
  useEditor.setState({ save: { state: 'saved', message: null, savedAt: null, conflict: null } });
}

/**
 * Shows a project and saves it from now on. `found` is work that did not reach the server last time: it is applied
 * and saved, unless the server's project was changed by somebody else since.
 */
export function showProject(server: Project, found: FoundDraft | null): void {
  const print = fingerprint(server), base = loadProject(server);
  start(opened(server.id, server.version, base, print));
  const o = open!;
  if (!found) return;
  const { draft, own } = found, mine = fingerprint(draft.project), same = mine === print || mine === fingerprint(base);
  // A request of the page before may still be at work on the server; it can only succeed while the version is the old one.
  const pending = draft.base === server.version ? found.sent : [];
  if (same && !pending.length) { forgetDraft(found); return; }
  const ours = draft.base === server.version || found.sent.includes(print);
  // Until both are put together the draft keeps its old base, so a reload finds the same situation again.
  if (!ours) o.server = { ...o.server, version: draft.base, project: null, content: null, print: '' };
  o.sent = sentBefore(ours ? pending : found.sent);
  if (!same) replaceProject(draft.project, 'Unsaved changes');
  if (!own) takeOver(o, found);
  if (ours) goOn(o); else { show({ state: 'saving' }); void occupy(o, settle(o)); }
}
/** The work of a closed tab becomes this tab's own. */
function takeOver(o: Open, found: FoundDraft): void {
  writeDraft(o.id, o.server.version, committedProject()!);
  found.sent.forEach((print) => noteSent(o.id, print));
  forgetDraft(found);
}

/** A version of the project as it was saved, or null if the server does not keep it any more. */
async function savedAs(id: string, version: number): Promise<Project | null> {
  try { return await api.projectVersion(id, version); } catch (e) { if (isGone(e)) return null; throw e; }
}
/**
 * The server saved one of `sent` as the version after `base`, only the answer never came: this is that version then.
 * Matters when another tab has built on it since, so the newest one does not show it.
 */
async function savedUnheard(id: string, base: number, newest: number, sent: Iterable<string>): Promise<Project | null> {
  const next = base + 1 < newest ? await savedAs(id, base + 1) : null;
  return next && [...sent].includes(fingerprint(next)) ? next : null;
}
/** Everything in this draft reached the server, and others went on from there. */
export async function isSuperseded(server: Project, { draft, sent }: FoundDraft): Promise<boolean> {
  const saved = await savedUnheard(server.id, draft.base, server.version, sent).catch(() => null);
  return !!saved && fingerprint(saved) === fingerprint(draft.project);
}

/** The server could not be asked, or does not have the project any more: shows what this computer still knows. */
export function showDraft(found: FoundDraft, why: 'offline' | 'deleted'): void {
  const { draft } = found, id = draft.project.id;
  loadProject(draft.project);
  start(opened(id, draft.base, null, '', found.sent));
  const o = open!;
  if (!found.own) takeOver(o, found);
  if (why === 'deleted') clash(o, 'deleted'); else failed(o, new ApiError(0, 'The server does not answer. Your changes are kept on this computer.'));
}

/** Stops saving; what is not on the server stays as a draft. */
export function stopSaving(): void {
  if (open) clearTimeout(open.timer);
  open = null;
  releaseProject();
}

/** Version of the open project on the server. */
export const savedVersion = (): number | null => open?.server.version ?? null;

// ---------------------------------------------------------------- the cycle

useEditor.subscribe((s, before) => {
  if (!open) return;
  if (committedProject(s) !== committedProject(before)) changed(open);
  else if (before.gesture && !s.gesture) goOn(open);
});

function changed(o: Open): void {
  const project = committedProject();
  if (!project) return;
  // Undone back to what the server has. That also ends a conflict about it.
  if (!isDirty(o) && !o.flight && saveState().conflict !== 'deleted') { atRest(o); goOn(o); return; }
  writeDraft(o.id, o.server.version, project);
  if (inConflict()) return;
  o.waitingSince ||= Date.now();
  if (o.failures) return;
  show(o.flight ? { state: 'saving' } : { state: 'unsaved', message: null });
  if (!o.flight) plan(o, Math.min(WAIT, o.waitingSince + LONGEST - Date.now()));
}

/** The server has everything. */
function atRest(o: Open): void {
  clearTimeout(o.timer);
  o.timer = undefined;
  o.waitingSince = o.failures = 0;
  removeDraft(o.id);
  show({ state: 'saved', message: null, conflict: null, contradictions: undefined });
}

function plan(o: Open, delay: number): void {
  clearTimeout(o.timer);
  o.timer = setTimeout(() => { o.timer = undefined; if (open === o) void run(o); }, Math.max(0, delay));
}

/** Looks what is to be done next. */
function goOn(o: Open): void {
  if (open !== o || o.flight || inConflict()) return;
  if (isDirty(o)) {
    if (o.timer === undefined && o.refused !== committedProject()) plan(o, Math.min(WAIT, o.waitingSince + LONGEST - Date.now()));
    return;
  }
  // A change may have come and gone while another request was on its way.
  if (saveState().state !== 'saved') atRest(o);
  // A drag is not interrupted; its end leads here again.
  if (o.remote > o.server.version && !useEditor.getState().gesture) void occupy(o, pull(o));
}

/** `work` never rejects. */
function occupy(o: Open, work: Promise<void>): Promise<void> {
  o.flight = work.finally(() => { o.flight = null; goOn(o); });
  return o.flight;
}
function run(o: Open): Promise<void> {
  if (o.flight) return o.flight;
  clearTimeout(o.timer);
  o.timer = undefined;
  return isDirty(o) && !inConflict() ? occupy(o, push(o)) : Promise.resolve();
}

async function push(o: Open): Promise<void> {
  const project = committedProject()!, step = presentStep();
  o.waitingSince = 0;
  show({ state: 'saving' });
  try {
    // Undo may have brought back items whose file was deleted. The await is left out otherwise: a page that is closing has no time for it.
    const missing = missingMedia(project);
    if (missing.length) await Promise.all(missing.map(restoreMedia));
    const print = fingerprint(project), body = JSON.stringify({ ...project, version: o.server.version });
    o.sent.set(print, step);
    noteSent(o.id, print);
    const saved = await api.saveProject(o.id, body, { keepalive: body.length < KEEPALIVE && new Blob([body]).size < KEEPALIVE });
    confirmed(o, { version: saved.version, project, content: project, print, step });
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) await settle(o); else failed(o, e, project);
  }
}

/** The server has this now. */
function confirmed(o: Open, server: ServerState): void {
  o.server = server;
  o.failures = 0;
  o.refused = null;
  o.sent.clear();
  if (open !== o) return;
  const done = !isDirty(o);
  if (done) removeDraft(o.id); else { writeDraft(o.id, server.version, committedProject()!); clearSent(o.id); }
  show({ state: done ? 'saved' : 'unsaved', message: null, savedAt: Date.now() });
}

function failed(o: Open, e: unknown, project: Project | null = null): void {
  if (open !== o) return;
  if (isGone(e)) return clash(o, 'deleted');
  o.status = e instanceof ApiError ? e.status : 0;
  if (isTemporary(e)) {
    show({ state: 'offline', message: messageOf(e) });
    plan(o, BACKOFF[Math.min(o.failures++, BACKOFF.length - 1)]);
    return;
  }
  // The next change is tried again; this state would only be refused once more.
  o.refused = project;
  if (project) o.sent.delete(fingerprint(project));
  show({ state: 'unsaved', message: messageOf(e) });
}

/** The server has another version than expected. Finds out whether that is a problem. */
async function settle(o: Open): Promise<void> {
  let theirs: Project, unheard: Project | null;
  try {
    theirs = await api.getProject(o.id);
    unheard = await savedUnheard(o.id, o.server.version, theirs.version, o.sent.keys());
  } catch (e) { failed(o, e); return; }
  if (open !== o) return;
  o.failures = 0;
  o.remote = Math.max(o.remote, theirs.version);
  const print = fingerprint(theirs), mine = committedProject()!, own = fingerprint(mine);
  if (o.sent.has(print)) { confirmed(o, { version: theirs.version, project: own === print ? mine : null, content: own === print ? mine : normaliseProject(theirs), print, step: o.sent.get(print)! }); return; }
  if (print === o.server.print) { o.server = { ...o.server, version: theirs.version }; o.sent.clear(); writeDraft(o.id, theirs.version, mine); clearSent(o.id); return; }
  if (unheard) {
    const saved = fingerprint(unheard);
    o.server = { version: unheard.version, project: saved === own ? mine : null, content: saved === own ? mine : normaliseProject(unheard), print: saved, step: o.sent.get(saved) ?? o.server.step };
    o.sent.clear();
  }
  await join(o, theirs);
}

/** Both may have changed something since the common version. Puts it together; only what stands against each other is asked about. */
async function join(o: Open, theirs: Project): Promise<void> {
  try {
    o.server.content ??= await savedAs(o.id, o.server.version).then((p) => p && normaliseProject(p));
    if (!useEditor.getState().mediaLoaded) setMedia(await api.listMedia());
    await Promise.all(missingMedia(theirs).map(bringBack));
    await readyToMerge(...[committedProject(), theirs].filter((p) => p !== null));
  } catch (e) { failed(o, e); return; }
  let contradictions: string[] | undefined;
  // Nothing changes under a drag, and no question comes up while somebody is typing.
  for (const typing of [false, true]) {
    await quiet(typing);
    if (open !== o) return;
    if (isUnchanged(o)) { take(o, theirs); return; }
    const merged = mergedWith(o, theirs);
    if (merged && !merged.contradictions.length) { joined(o, theirs, merged.project); return; }
    contradictions = merged?.contradictions;
  }
  clash(o, 'changed', contradictions);
}
const mergedWith = (o: Open, theirs: Project) => (o.server.content ? together(o.server.content, committedProject()!, normaliseProject(theirs)) : null);

/** Goes on with both in one, based on their version. */
function joined(o: Open, theirs: Project, both: Project): void {
  const print = fingerprint(theirs), content = sharing(o.server.content!, normaliseProject(theirs)), before = o.server.content!;
  o.server = { ...o.server, version: theirs.version, project: null, content, print };
  o.remote = Math.max(o.remote, theirs.version);
  o.sent.clear();
  o.refused = null;
  const project = takeIn(both, { before, after: content, nr: o.server.step });
  tellChanges(before, content);
  if (fingerprint(project) === print) { o.server = { ...o.server, project, step: presentStep() }; atRest(o); return; }
  writeDraft(o.id, theirs.version, project);
  clearSent(o.id);
  show({ state: 'unsaved', message: null, conflict: null, contradictions: undefined });
}

/** Loads what another tab saved. */
async function pull(o: Open): Promise<void> {
  let theirs: Project;
  try { theirs = await api.getProject(o.id); } catch (e) {
    // Without a connection the next one asks again.
    o.remote = o.server.version;
    if (isGone(e) && open === o) clash(o, 'deleted');
    return;
  }
  if (open !== o || isDirty(o) || useEditor.getState().gesture) return;
  o.remote = theirs.version;
  if (theirs.version > o.server.version) take(o, theirs);
}

/** Shows the server's state in place of the present one. With `label` that is a step which can be undone. */
function take(o: Open, theirs: Project, label?: string): void {
  const print = fingerprint(theirs), now = committedProject()!, before = o.server.content;
  const same = print === o.server.print && isUnchanged(o), tidy = normaliseProject(theirs), project = same ? now : before ? sharing(before, tidy) : tidy;
  o.server = { ...o.server, version: theirs.version, project, content: project, print };
  o.remote = Math.max(o.remote, theirs.version);
  o.sent.clear();
  o.refused = null;
  if (!same) o.server.project = o.server.content = label ? replaceProject(project, label) : takeIn(project);
  o.server.step = presentStep();
  if (!same && !label && before) tellChanges(before, project);
  o.waitingSince = 0;
  removeDraft(o.id);
  show({ state: 'saved', message: null, conflict: null, contradictions: undefined });
}

function clash(o: Open, conflict: 'changed' | 'deleted', contradictions?: string[]): void {
  // What was sent is based on an old version and cannot arrive any more.
  o.sent.clear();
  clearTimeout(o.timer);
  o.timer = undefined;
  o.failures = 0;
  show({ state: 'conflict', conflict, contradictions, message: conflict === 'deleted' ? DELETED : CHANGED });
}

// ---------------------------------------------------------------- for others

/** Saves right away and waits for it. Rejects with an ApiError when it is not possible now. Ends a running drag. */
export async function flushSave(): Promise<void> {
  end();
  const o = open;
  await o?.flight;
  // More than one round only when another version had to be sorted out first.
  for (let round = 0; o && open === o && round < 5; round++) {
    if (inConflict()) throw new ApiError(409, 'This project was changed somewhere else. Decide first which version to keep.');
    if (!isDirty(o)) return;
    const target = committedProject();
    await run(o);
    if (o.server.project === target && !o.sent.size) return;
    if (o.failures || o.refused === target) throw new ApiError(o.status, saveState().message ?? 'The project could not be saved.');
  }
}
/** Saves now instead of in a moment. */
export function saveNow(): void { end(); if (open && open.refused !== committedProject()) void run(open); }

/** Another tab saved a version. */
export function remoteChanged(id: string, version: number): void {
  if (open?.id !== id || version <= open.server.version) return;
  open.remote = Math.max(open.remote, version);
  goOn(open);
}
/** Another tab deleted the project. */
export function remoteRemoved(id: string): void { if (open?.id === id) clash(open, 'deleted'); }

/** The server can be reached again: saves what waits, and asks for what was missed meanwhile. */
export function reconnected(): void {
  const o = open;
  if (!o || inConflict()) return;
  if (o.failures) { void run(o); return; }
  if (!isDirty(o)) { o.remote = Infinity; goOn(o); }
}

function conflicting(): Open {
  if (!open || !inConflict()) throw new Error('There is no conflict to settle.');
  return open;
}

/** Settles a conflict: this tab's state becomes the newest version. The other one stays in the version history. */
export async function keepMine(): Promise<Project> {
  const o = conflicting();
  if (saveState().conflict === 'deleted') return saveCopy();
  let theirs: Project;
  try { theirs = await api.getProject(o.id); } catch (e) { if (isGone(e)) clash(o, 'deleted'); throw e; }
  o.server = { ...o.server, version: theirs.version, project: null, content: normaliseProject(theirs), print: fingerprint(theirs) };
  o.sent.clear();
  writeDraft(o.id, theirs.version, committedProject()!);
  show({ state: 'unsaved', conflict: null, contradictions: undefined, message: null });
  await flushSave();
  return committedProject()!;
}

/** Settles a conflict: both versions in one. What was changed in both is as in this tab. Possible when `contradictions` says what that is. */
export async function keepBoth(): Promise<Project> {
  const o = conflicting(), theirs = await api.getProject(o.id);
  await Promise.all(missingMedia(theirs).map(bringBack));
  const merged = mergedWith(o, theirs);
  if (!merged) throw new ApiError(409, 'The two versions do not fit together. Choose one of them, or keep both as projects of their own.');
  joined(o, theirs, merged.project);
  await flushSave();
  return committedProject()!;
}

/** Settles a conflict: shows the server's state. Undo brings this tab's own back. A deleted project is closed. */
export async function takeTheirs(): Promise<void> {
  const o = conflicting();
  if (saveState().conflict === 'deleted') {
    removeDraft(o.id);
    stopSaving();
    unloadProject('This project was deleted.');
    return;
  }
  take(o, await api.getProject(o.id), 'Other version');
}

/** Settles a conflict: this tab's state becomes a new project, which is open afterwards. The old one stays as it is on the server. */
export async function saveCopy(): Promise<Project> {
  const o = conflicting(), mine = committedProject()!;
  const { id: _id, version: _version, ...content } = mine;
  const name = saveState().conflict === 'deleted' ? mine.name : `${mine.name || 'Untitled'} (my version)`;
  await Promise.all(missingMedia(mine).map(restoreMedia));
  const copy = await api.createProject({ ...content, name });
  removeDraft(o.id);
  stopSaving();
  const project = continueAs(copy.id, name);
  start(opened(copy.id, copy.version, project, fingerprint(copy)));
  return project;
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', reconnected);
  // pagehide also comes on phones and when the tab is closed; the change itself is already stored as a draft.
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && !useEditor.getState().gesture) saveNow(); });
  window.addEventListener('beforeunload', (e) => { if (open && isDirty(open) && isDraftAtRisk()) e.preventDefault(); });
}
