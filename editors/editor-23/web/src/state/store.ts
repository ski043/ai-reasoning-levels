// The editor's state: the open project with undo history and autosave, the media
// library, the selection and view settings. All project changes go through `apply`.
import { create } from 'zustand';
import { api, ApiError } from '../api.ts';
import { createPlayer } from '../engine/player.ts';
import type { Player } from '../engine/types.ts';
import { projectDuration } from '../../../shared/timeline.ts';
import { filesOf } from '../../../shared/audio/items.ts';
import type { MediaItem, Project, ProjectData } from '../../../shared/types.ts';
import { createJournal, park, tabPresence, unpark } from './journal.ts';
import type { Journal } from './journal.ts';
import { captionsPastEnd, copyItems, deleteItems, dropExtraSounds, findItem, fitCaptions, footageEnd, healMain, putMusicUnder, restoreLength, settleMusic, snapFrame, takeAddedSounds } from './ops.ts';
import type { Found, MusicSettled, SettingSource } from './ops.ts';
import { movedTo } from '../ui/top/playhead.ts';
import { when } from '../ui/top/when.ts';

export type SaveStatus = 'saved' | 'saving' | 'unsaved' | 'offline' | 'conflict' | 'error';

export interface HistoryEntry {
  label: string;
  data: string; // ProjectData as JSON
  /** the merge group this step belongs to */
  key?: string;
}

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error' | 'success';
}

/** a message with buttons, about something the editor just did on its own */
export interface Notice {
  id: number;
  text: string;
  actions: { label: string; run(): void }[];
}

export interface EditorState {
  project: Project | null;
  loading: boolean;
  media: Record<string, MediaItem>;
  /** ids, oldest first */
  mediaOrder: string[];
  selection: string[];
  /** id of the clip whose incoming transition is being edited */
  selectedTransition: string | null;
  playhead: number;
  playing: boolean;
  past: HistoryEntry[];
  future: HistoryEntry[];
  saveStatus: SaveStatus;
  saveError: string | null;
  /** rises when a save is asked for while a conflict is undecided: the question shows again */
  conflictAsked: number;
  /** other videos with changes that are not on the server yet */
  unsavedElsewhere: { id: string; name: string; why: Waiting }[];
  /** the version history of the open video is on screen */
  historyOpen: boolean;
  snapping: boolean;
  /** main track closes gaps and carries connected items with it */
  magnetic: boolean;
  tool: 'select' | 'blade';
  /** timeline zoom in pixels per second */
  zoom: number;
  clipboard: Found[];
  /** the item whose settings were copied, to paste onto others */
  settingsClipboard: SettingSource | null;
  notices: Notice[];
  inPoint: number | null;
  outPoint: number | null;
  loop: boolean;
  toasts: Toast[];

  /**
   * Change the project; a shared `merge` key folds rapid changes into one undo step.
   * With `within` = Infinity, changes fold for as long as that step is the newest one.
   */
  apply(label: string, recipe: (draft: Project) => void, merge?: string, within?: number): void;
  /** close the current merge group, e.g. when a drag ends */
  endGesture(): void;

  /**
   * A drag that edits live. Every update starts from the project as it was when the drag
   * began; changes that arrive meanwhile (an upload, captions) go underneath and stay.
   */
  beginGesture(label: string): void;
  updateGesture(recipe: (draft: Project) => void): void;
  /** keep the result as one undo step, or none if nothing changed */
  commitGesture(): void;
  cancelGesture(): void;
  /**
   * A change that is not an undo step and that undo and redo keep (which files belong to
   * this video). Saved like any other change. The recipe also runs on every state in the
   * history, so it must make sense there (add or remove an id, set a field).
   */
  applyQuietly(recipe: (draft: Project) => void): void;
  undo(): void;
  redo(): void;
  select(ids: string[], additive?: boolean): void;
  selectTransition(clipId: string | null): void;
  set(patch: Partial<EditorState>): void;
  seek(time: number): void;
  togglePlay(): void;
  copy(): void;
  toast(text: string, tone?: Toast['tone']): void;
  dismissToast(id: number): void;
  /** returns the notice's id; one with no actions, or `sticky`, stays until it is dismissed */
  notify(text: string, actions: Notice['actions'], sticky?: boolean): number;
  dismissNotice(id: number): void;
  /**
   * Trim and duck music that was added in several steps (files dropped together arrive one
   * by one). Folds into the undo step `merge`.
   */
  settleAdded(ids: string[], merge: string): void;

  refreshMedia(): Promise<void>;
  addMediaItem(item: MediaItem): void;
  removeMedia(id: string): Promise<void>;

  openProject(id: string): Promise<void>;
  newProject(preset?: Partial<ProjectData>): Promise<string>;
  /** write pending changes to the server now; `quiet` when nobody asked for it by hand */
  flush(quiet?: boolean): Promise<void>;
  /** the version not chosen stays in the version history; "both" makes mine a copy */
  resolveConflict(keep: 'mine' | 'theirs' | 'both'): Promise<void>;
  /** replace the video's content with an earlier state of it, as one undo step */
  restoreData(label: string, data: ProjectData, keepName?: boolean): void;
}

export const player: Player = createPlayer();

const pref = <T>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem('rs:' + key);
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
};
const setPref = (key: string, value: unknown) => {
  try {
    localStorage.setItem('rs:' + key, JSON.stringify(value));
  } catch {
    /* storage full or blocked */
  }
};

export function projectData(p: Project): ProjectData {
  const { id: _id, version: _version, ...data } = p;
  return data;
}
const dataString = (p: Project) => JSON.stringify(projectData(p));

// ------------------------------------------------------------------ autosave
// Every change is written to localStorage at once (the journal, see journal.ts) and to the
// server shortly after. The journal is dropped only when the server has confirmed it.

/** a short fingerprint of saved project data (FNV-1a) */
function print(data: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) h = Math.imul(h ^ data.charCodeAt(i), 0x01000193);
  return `${data.length}:${(h >>> 0).toString(36)}`;
}

const journal = createJournal(() => localStorage, tabPresence(), {
  get: () => sessionStorage.getItem('rs:tab'),
  set: (id) => sessionStorage.setItem('rs:tab', id),
});

let savedData = ''; // what the server has, as the editor holds it
let savedWire = ''; // the same as it went over the wire (see "files that are gone" below)
let sent: string[] = []; // prints of what went over the wire and was not confirmed
const remember = (data: string) => void (sent = [...sent.filter((x) => x !== print(data)), print(data)].slice(-8));
let timer: ReturnType<typeof setTimeout> | undefined;
let inFlight: Promise<void> | null = null;
let mergeKey: string | null = null;
let mergeAt = 0;
let toastId = 0;
let openCounter = 0;
let mediaTimer: ReturnType<typeof setTimeout> | undefined;
let mediaRetry = 700;

interface Gesture {
  label: string;
  base: Project;
  recipe: ((draft: Project) => void) | null;
  /** this drag's undo step, once it has changed something */
  entry: HistoryEntry | null;
  /** what redo held before the drag, given back if the drag comes to nothing */
  future: HistoryEntry[];
}
let gesture: Gesture | null = null;

// ------------------------------------------------------------------ files that are gone
// A file deleted in another window can leave this video using it, which the server will not
// save. The items are then sent aside (journal.ts `park`): the editor keeps showing them as
// missing, and everything else goes on being saved.

const gone = new Set<string>();
const goneNames = new Map<string, string>();
/** deleted here, or already told about */
const told = new Set<string>();
const deletedHere = new Set<string>();
/** when a file was added here, so that a list asked for earlier does not take it away */
const addedAt = new Map<string, number>();
let mediaAsked = 0;

const fromServer = (p: Project): Project => unpark(p);
const forServer = (p: Project): Project => park(p, (id) => gone.has(id), (id) => useEditor.getState().media[id]?.hasAudio ?? false);

/**
 * A copy of a video as the server will take it when some of its files are gone (it came back
 * from "recently deleted", from an old version, or is being copied): what points at them is
 * kept aside. Asks for the list of files first.
 */
export async function sendable<T extends ProjectData>(project: T): Promise<T> {
  await useEditor.getState().refreshMedia();
  const { media } = useEditor.getState();
  return park(unpark(project), (id) => !media[id], (id) => media[id]?.hasAudio ?? false);
}

function mediaRefs(p: ProjectData): Set<string> {
  const out = new Set<string>();
  for (const c of [...p.clips, ...(p.overlays ?? []), ...p.audio]) for (const id of filesOf(c)) out.add(id);
  if (p.watermark) out.add(p.watermark.mediaId);
  return out;
}

/** takes everything that needs these files out of a video */
function forget(d: ProjectData, ids: string[], magnetic: boolean): void {
  const all = () => [...d.clips, ...(d.overlays ?? []), ...d.audio];
  deleteItems(d, all().filter((c) => ids.includes(c.mediaId)).map((c) => c.id), { magnetic });
  for (const c of all()) if (c.soundFrom && ids.includes(c.soundFrom.mediaId)) delete c.soundFrom;
  dropExtraSounds(d, ids);
  if (d.watermark && ids.includes(d.watermark.mediaId)) delete d.watermark;
}

function tellGone(ids: string[]): void {
  const { project, notify } = useEditor.getState();
  if (!project) return;
  const used = mediaRefs(project);
  const fresh = ids.filter((id) => used.has(id) && !told.has(id));
  if (!fresh.length) return;
  for (const id of fresh) told.add(id);
  const names = fresh.flatMap((id) => (goneNames.has(id) ? [`“${goneNames.get(id)}”`] : []));
  notify(
    `${names.join(', ') || 'A file this video uses'} was deleted in another window. Where the video used it is marked as missing.`,
    [{ label: 'Remove from the video', run: () => useEditor.getState().apply('Remove missing files', (d) => forget(d, fresh, useEditor.getState().magnetic)) }],
    true,
  );
}

// ------------------------------------------------------------------ other videos
// Changes of a video that was left before they could be saved (no server, say) are sent in
// the background, and the top bar says so until they are.

export type Waiting = 'offline' | 'conflict' | 'error';
const elsewhere = new Map<string, { name: string; why: Waiting }>();
const sending = new Map<string, Promise<unknown>>();
let elsewhereTimer: ReturnType<typeof setTimeout> | undefined;
let elsewhereBusy = false;

const publishElsewhere = () => useEditor.setState({ unsavedElsewhere: [...elsewhere].map(([id, v]) => ({ id, ...v })) });

function sendElsewhereSoon(delay: number) {
  clearTimeout(elsewhereTimer);
  elsewhereTimer = setTimeout(() => void sendElsewhere(), delay);
}

async function sendElsewhere(): Promise<void> {
  if (elsewhereBusy) return;
  elsewhereBusy = true;
  for (const [id, info] of [...elsewhere]) {
    // a conflict is settled by opening the video and choosing, never on its own
    if (info.why === 'conflict' || useEditor.getState().project?.id === id || !elsewhere.has(id)) continue;
    const job = sendKept(id).catch(() => 'offline' as const);
    sending.set(id, job);
    const result = await job;
    sending.delete(id);
    if (!elsewhere.has(id)) continue; // opened meanwhile
    if (result !== 'done') info.why = result;
    else {
      elsewhere.delete(id);
      journal.release(id);
    }
  }
  elsewhereBusy = false;
  publishElsewhere();
  if ([...elsewhere.values()].some((v) => v.why !== 'conflict')) sendElsewhereSoon(3000);
}

const isStatus = (e: unknown, status: number) => e instanceof ApiError && e.status === status;

/** puts unsaved work into the video's version history, where it replaces nothing */
async function keepAsVersion(id: string, j: Journal): Promise<boolean> {
  const project = JSON.parse(j.data) as ProjectData;
  return (await api.keepVersion(id, { project, reason: 'recovered', savedAt: new Date(j.at ?? Date.now()).toISOString() })).added;
}

async function sendKept(id: string): Promise<'done' | Waiting> {
  const j = journal.own(id);
  if (!j) return 'done';
  let server: Project;
  try {
    server = await api.getProject(id);
  } catch (e) {
    if (!isStatus(e, 404)) return 'offline';
    // deleted meanwhile: the work waits with it in "recently deleted"
    try {
      await keepAsVersion(id, j);
    } catch (again) {
      if (!isStatus(again, 404)) return 'offline';
    }
    journal.write(id, null);
    return 'done';
  }
  const raw = dataString(server);
  if (dataString(fromServer(server)) === j.data) {
    journal.write(id, null);
    return 'done';
  }
  if (j.base !== server.version && !j.sent?.includes(print(raw))) return 'conflict';
  const wire = forServer({ ...(JSON.parse(j.data) as ProjectData), id, version: server.version });
  journal.write(id, { ...j, base: server.version, sent: [...(j.sent ?? []), print(dataString(wire))].slice(-8) });
  try {
    await api.saveProject(wire);
  } catch (e) {
    if (!isStatus(e, 400)) return 'offline';
    // it uses a file that was deleted: find out which, and try again
    const known = gone.size;
    await useEditor.getState().refreshMedia();
    for (const m of mediaRefs(wire)) if (!useEditor.getState().media[m]) gone.add(m);
    return gone.size > known ? 'offline' : 'error';
  }
  journal.write(id, null);
  return 'done';
}

/**
 * Work that closed tabs left behind for this video and that does not follow on the saved one.
 * It goes into the version history, so it replaces nothing and is not lost either.
 */
async function keepLeftovers(id: string, stored: string): Promise<void> {
  let newest = 0;
  for (const left of await journal.leftovers(id, stored)) {
    try {
      if (await keepAsVersion(id, left.journal)) newest = Math.max(newest, left.journal.at ?? Date.now());
      left.drop();
    } catch (e) {
      // unreadable, or its video is gone for good: it can never be kept
      if (e instanceof SyntaxError || isStatus(e, 404) || isStatus(e, 400)) left.drop();
      else left.release();
    }
  }
  const { project, notify, set } = useEditor.getState();
  if (!newest || project?.id !== id) return;
  notify(
    `Unsaved work from ${when(newest)} was found. You see the saved video; that older work is in the version history.`,
    [{ label: 'Version history', run: () => set({ historyOpen: true }) }],
    true,
  );
}

/** on opening the editor: what closed tabs left for the other videos */
async function sweepElsewhere(): Promise<void> {
  for (const id of journal.projects()) {
    if (id === useEditor.getState().project?.id || elsewhere.has(id)) continue;
    try {
      let server: Project;
      try {
        server = await api.getProject(id);
      } catch (e) {
        if (!isStatus(e, 404)) throw e;
        const own = await journal.recover(id, '', () => false);
        if (own) await keepAsVersion(id, own).catch((x) => void (isStatus(x, 404) || Promise.reject(x)));
        journal.write(id, null);
        await keepLeftovers(id, '');
        journal.release(id);
        continue;
      }
      const stored = dataString(fromServer(server));
      const raw = dataString(server);
      const follows = (j: Journal) => j.base === server.version || !!j.sent?.includes(print(raw));
      const kept = await journal.recover(id, stored, follows);
      await keepLeftovers(id, stored);
      if (kept) elsewhere.set(id, { name: server.name, why: follows(kept) ? 'offline' : 'conflict' });
      else journal.release(id);
    } catch {
      /* the server is away: the work stays for next time */
    }
  }
  publishElsewhere();
  await sendElsewhere();
}

export const useEditor = create<EditorState>()((set, get) => {
  function scheduleSave(delay = 400) {
    clearTimeout(timer);
    timer = setTimeout(() => void get().flush(true), delay);
  }

  function changed(project: Project) {
    const data = dataString(project);
    if (data === savedData && !inFlight) {
      journal.write(project.id, null);
      // in a conflict the server has something else: that stays to be decided
      if (get().saveStatus !== 'conflict') set({ saveStatus: 'saved' });
      return;
    }
    journal.write(project.id, { base: project.version, data, sent });
    if (get().saveStatus !== 'conflict') {
      set({ saveStatus: 'unsaved' });
      scheduleSave();
    }
  }

  function setProject(project: Project) {
    set({ project });
    player.setProject(project, get().media);
  }

  /** drop selected ids that no longer exist */
  function prune(project: Project) {
    const { selection, selectedTransition } = get();
    set({
      selection: selection.filter((id) => findItem(project, id)),
      selectedTransition: selectedTransition && findItem(project, selectedTransition) ? selectedTransition : null,
    });
  }

  function show(project: Project) {
    setProject(project);
    prune(project);
    changed(project);
  }

  function restore(entry: HistoryEntry) {
    const current = get().project!;
    mergeKey = null;
    const next = { ...(JSON.parse(entry.data) as ProjectData), id: current.id, version: current.version };
    show(next);
    keepPlayhead(current, next, false);
  }

  /**
   * After footage was taken out: stay on the picture the playhead was on (`follow`), and in
   * any case do not leave it past the end of the video.
   */
  function keepPlayhead(before: Project, after: Project, follow: boolean) {
    const end = projectDuration(after);
    if (end >= projectDuration(before) - 1e-3) return;
    const t = get().playhead;
    const to = follow ? movedTo(before, after, t) : null;
    if (to !== null) get().seek(to);
    else if (t > end + 1e-6) get().seek(Math.max(0, end - 1 / after.fps));
  }

  /** the work that came back gives way to the saved video, and stays in the version history */
  async function showSaved(saved: ProjectData) {
    const current = get().project;
    if (!current) return;
    // sent along, as the server may not have it yet. Without a server, Undo still brings it back.
    await api.keepVersion(current.id, { project: forServer(current), reason: 'before-restore' }).catch(() => {});
    if (get().project?.id === current.id) get().restoreData('Show the saved version', saved, false);
  }

  /** a save did not go through */
  async function failed(error: unknown, project: Project) {
    const status = error instanceof ApiError ? error.status : 0;
    const message = error instanceof Error ? error.message : '';
    if (status === 400) {
      // usually a file that was deleted in another window while this video uses it
      const known = new Set(gone);
      try {
        await get().refreshMedia();
      } catch {
        /* the next attempt asks again */
      }
      const missing = [...mediaRefs(project)].filter((id) => !get().media[id]);
      if (missing.some((id) => !known.has(id))) {
        for (const id of missing) gone.add(id);
        tellGone(missing);
        set({ saveStatus: 'unsaved' });
        scheduleSave(0);
        return;
      }
      set({ saveStatus: 'error', saveError: message });
    } else if (status === 404) {
      set({ saveStatus: 'error', saveError: 'This video was deleted in another window. Bring it back under Projects, Recently deleted.' });
      // brought back from there, it takes the waiting changes without another edit
      scheduleSave(5000);
    } else if (status === 507) {
      set({ saveStatus: 'error', saveError: message });
      scheduleSave(5000);
    } else {
      set({ saveStatus: 'offline' });
      scheduleSave(2000);
    }
  }

  function edited(source: Project, recipe: (draft: Project) => void): Project {
    const draft = structuredClone(source);
    const was = footageEnd(draft);
    const past = captionsPastEnd(draft);
    const known = new Set((draft.captions ?? []).map((c) => c.id));
    recipe(draft);
    healMain(draft);
    // captions never make the video longer on their own, whoever made the edit
    if (footageEnd(draft) < was - 1e-3) fitCaptions(draft, { keep: past });
    const fresh = new Set((draft.captions ?? []).map((c) => c.id).filter((id) => !known.has(id)));
    if (fresh.size) fitCaptions(draft, { only: fresh });
    draft.id = source.id;
    draft.version = get().project!.version;
    return draft;
  }

  /** say what was done to newly added music, with a way to take each part back */
  function tellAboutMusic({ trimmed, ducked, late }: MusicSettled) {
    if (late.length) {
      get().notify('The music starts after the picture ends, so the video goes on over black.', [
        { label: 'Put it under the video', run: () => get().apply('Move the music under the video', (d) => putMusicUnder(d, get().media, late)) },
      ]);
    }
    if (!trimmed.length && !ducked) return;
    const text = trimmed.length
      ? `The music now ends with the picture${ducked ? ' and is lowered while someone speaks' : ''}.`
      : 'The music is lowered while someone speaks.';
    const actions: Notice['actions'] = [];
    if (trimmed.length) actions.push({ label: 'Keep full length', run: () => get().apply('Keep full length', (d) => restoreLength(d, trimmed)) });
    if (ducked) {
      actions.push({
        label: 'Keep it loud',
        run: () => get().apply('Turn off ducking', (d) => void (d.ducking = { amount: 0.7, ...d.ducking, enabled: false })),
      });
    }
    get().notify(text, actions);
  }

  /** push an undo step, or keep the newest one if this change belongs to its merge group */
  function record(past: HistoryEntry[], label: string, data: string, merge: string | undefined, within: number): HistoryEntry[] {
    const top = past.at(-1);
    const now = performance.now();
    const merging = !!merge && !!top && (within === Infinity ? top.key === merge : merge === mergeKey && now - mergeAt < within);
    mergeKey = merge ?? null;
    mergeAt = now;
    return merging ? past : [...past.slice(-299), { label, data, key: merge }];
  }

  /** drop this drag's step from the history and give redo back */
  function forgetGesture(g: Gesture) {
    if (!g.entry) return;
    set({ past: get().past.filter((e) => e !== g.entry), future: g.future });
  }

  function pollMedia(delay: number) {
    clearTimeout(mediaTimer);
    mediaTimer = setTimeout(() => {
      get().refreshMedia().catch(() => {
        // the server is away for a moment: keep asking, a little less often
        mediaRetry = Math.min(mediaRetry * 2, 8000);
        pollMedia(mediaRetry);
      });
    }, delay);
  }

  return {
    project: null,
    loading: true,
    media: {},
    mediaOrder: [],
    selection: [],
    selectedTransition: null,
    playhead: 0,
    playing: false,
    past: [],
    future: [],
    saveStatus: 'saved',
    saveError: null,
    conflictAsked: 0,
    unsavedElsewhere: [],
    historyOpen: false,
    snapping: pref('snapping', true),
    magnetic: pref('magnetic', true),
    tool: 'select',
    zoom: pref('zoom', 80),
    clipboard: [],
    settingsClipboard: null,
    notices: [],
    inPoint: null,
    outPoint: null,
    loop: false,
    toasts: [],

    apply(label, recipe, merge, within = 4000) {
      const current = get().project;
      if (!current) return;
      const source = gesture?.base ?? current;
      let music: MusicSettled | null = null;
      takeAddedSounds();
      // music added by the recipe is trimmed and ducked within the same undo step
      const draft = edited(source, (d) => {
        recipe(d);
        const added = takeAddedSounds();
        if (added.length) music = settleMusic(d, get().media, added);
      });
      const before = dataString(source);
      if (dataString(draft) === before) return;
      if (music) queueMicrotask(() => tellAboutMusic(music!));
      if (!gesture) {
        set({ past: record(get().past, label, before, merge, within), future: [] });
        show(draft);
        return keepPlayhead(source, draft, true);
      }
      // while something is being dragged: slip the change in underneath the drag
      const g = gesture;
      const past = get().past.filter((e) => e !== g.entry);
      const next = record(past, label, before, merge, within);
      g.base = draft;
      g.future = [];
      const top = g.recipe ? edited(draft, g.recipe) : draft;
      if (g.entry) g.entry = { ...g.entry, data: dataString(draft) };
      set({ past: g.entry ? [...next, g.entry] : next, future: [] });
      show(top);
    },
    endGesture() {
      mergeKey = null;
    },
    beginGesture(label) {
      const project = get().project;
      if (!project) return;
      mergeKey = null;
      gesture = { label, base: structuredClone(project), recipe: null, entry: null, future: get().future };
    },
    updateGesture(recipe) {
      const g = gesture;
      if (!g) return;
      const draft = edited(g.base, recipe);
      g.recipe = recipe;
      if (dataString(draft) === dataString(get().project!)) return;
      if (!g.entry) {
        g.entry = { label: g.label, data: dataString(g.base) };
        set({ past: [...get().past.slice(-299), g.entry], future: [] });
      }
      show(draft);
    },
    commitGesture() {
      const g = gesture;
      gesture = null;
      const now = get().project;
      if (!g?.entry || !now) return;
      // dragged back to where it began: no undo step at all
      if (g.entry.data === dataString(now)) forgetGesture(g);
      else keepPlayhead(g.base, now, false);
    },
    cancelGesture() {
      const g = gesture;
      gesture = null;
      if (!g?.entry) return;
      forgetGesture(g);
      restore(g.entry);
    },
    applyQuietly(recipe) {
      const current = get().project;
      if (!current) return;
      const change = (source: Project) => {
        const draft = structuredClone(source);
        recipe(draft);
        draft.id = current.id;
        draft.version = current.version;
        return draft;
      };
      const seen = new Set<HistoryEntry>();
      const g = gesture;
      // the history holds earlier states of the same video: they get the change too, so that
      // undo and redo cannot take it back
      for (const entry of [...get().past, ...get().future, ...(g?.future ?? []), ...(g?.entry ? [g.entry] : [])]) {
        if (seen.has(entry)) continue;
        seen.add(entry);
        try {
          entry.data = dataString(change({ ...(JSON.parse(entry.data) as ProjectData), id: current.id, version: current.version }));
        } catch {
          /* a state the recipe cannot read stays as it was */
        }
      }
      if (g) {
        g.base = change(g.base);
        const top = g.recipe ? edited(g.base, g.recipe) : g.base;
        if (dataString(top) !== dataString(current)) show(top);
        return;
      }
      const draft = change(current);
      if (dataString(draft) !== dataString(current)) show(draft);
    },
    undo() {
      const { past, project } = get();
      const entry = past.at(-1);
      if (!entry || !project) return;
      gesture = null;
      set({ past: past.slice(0, -1), future: [...get().future, { label: entry.label, data: dataString(project) }], notices: [] });
      restore(entry);
    },
    redo() {
      const { future, project } = get();
      const entry = future.at(-1);
      if (!entry || !project) return;
      gesture = null;
      set({ future: future.slice(0, -1), past: [...get().past, { label: entry.label, data: dataString(project) }] });
      restore(entry);
    },

    select(ids, additive) {
      const selection = additive ? [...new Set([...get().selection, ...ids])] : ids;
      set({ selection, selectedTransition: null });
    },
    selectTransition(clipId) {
      set({ selectedTransition: clipId, selection: [] });
    },
    set(patch) {
      set(patch);
      for (const key of ['snapping', 'magnetic', 'zoom'] as const) if (key in patch) setPref(key, patch[key]);
      if ('loop' in patch || 'inPoint' in patch || 'outPoint' in patch) {
        const { loop, inPoint, outPoint, project } = get();
        const end = project ? projectDuration(project) : 0;
        player.setLoop(loop ? { start: inPoint ?? 0, end: outPoint ?? end } : null);
      }
    },
    seek(time) {
      const p = get().project;
      if (!p) return;
      const end = projectDuration(p);
      player.seek(Math.max(0, Math.min(end, snapFrame(p, time))));
    },
    togglePlay() {
      player.toggle();
    },
    copy() {
      const { project, selection } = get();
      if (project && selection.length) set({ clipboard: copyItems(project, selection) });
    },
    toast(text, tone = 'info') {
      const id = ++toastId;
      set({ toasts: [...get().toasts, { id, text, tone }] });
      setTimeout(() => get().dismissToast(id), tone === 'error' ? 8000 : 4000);
    },
    dismissToast(id) {
      set({ toasts: get().toasts.filter((t) => t.id !== id) });
    },
    notify(text, actions, sticky = false) {
      const id = ++toastId;
      // only the newest few: each is about one particular step
      set({ notices: [...get().notices.slice(-2), { id, text, actions }] });
      if (actions.length && !sticky) setTimeout(() => get().dismissNotice(id), 12000);
      return id;
    },
    dismissNotice(id) {
      set({ notices: get().notices.filter((n) => n.id !== id) });
    },
    settleAdded(ids, merge) {
      let music: MusicSettled | null = null;
      get().apply(
        'Add to timeline',
        (d) => {
          music = settleMusic(d, get().media, ids);
        },
        merge,
        Infinity,
      );
      if (music) tellAboutMusic(music);
    },

    async refreshMedia() {
      const asked = ++mediaAsked;
      const list = (await api.listMedia()).filter((m) => !deletedHere.has(m.id));
      const before = get().media;
      const media = Object.fromEntries(list.map((m) => [m.id, m]));
      const order = list.map((m) => m.id);
      // a file added here while the list was on its way is not taken away again
      for (const [id, at] of addedAt) {
        if (at >= asked && !media[id] && before[id]) {
          media[id] = before[id];
          order.push(id);
        }
      }
      const lost = Object.keys(before).filter((id) => !media[id]);
      for (const id of lost) {
        gone.add(id);
        goneNames.set(id, before[id].name);
      }
      for (const id of order) gone.delete(id);
      // asked often: nothing is redrawn unless something is different
      const now = get().mediaOrder;
      if (order.length !== now.length || order.some((id, i) => id !== now[i] || JSON.stringify(media[id]) !== JSON.stringify(before[id]))) {
        set({ media, mediaOrder: order });
        const p = get().project;
        if (p) player.setProject(p, media);
      }
      clearTimeout(mediaTimer);
      mediaRetry = 700;
      if (list.some((m) => m.status === 'processing')) pollMedia(700);
      tellGone(lost);
    },
    addMediaItem(item) {
      addedAt.set(item.id, mediaAsked);
      const media = { ...get().media, [item.id]: item };
      const order = get().mediaOrder.includes(item.id) ? get().mediaOrder : [...get().mediaOrder, item.id];
      set({ media, mediaOrder: order });
      const p = get().project;
      if (p) player.setProject(p, media);
      if (item.status === 'processing') pollMedia(500);
    },
    async removeMedia(id) {
      await get().flush(true);
      await api.deleteMedia(id);
      deletedHere.add(id);
      told.add(id);
      // undo steps that still use the file could not be saved any more
      const uses = (e: HistoryEntry) => {
        if (!e.data.includes(`"${id}"`)) return false;
        const d = JSON.parse(e.data) as ProjectData;
        return mediaRefs(d as Project).has(id);
      };
      set({ past: get().past.filter((e) => !uses(e)), future: get().future.filter((e) => !uses(e)) });
      // being listed as part of this video is no use of the file: it is simply taken off the list
      get().applyQuietly((d) => {
        if (d.library?.includes(id)) d.library = d.library.filter((x) => x !== id);
        // nothing is lined up with a file that is gone
        for (const [video, from] of Object.entries(d.syncedSound ?? {})) if (video === id || from.sound === id) delete d.syncedSound![video];
        if (d.syncedSound && !Object.keys(d.syncedSound).length) delete d.syncedSound;
      });
      await get().refreshMedia();
    },

    async openProject(id) {
      const ticket = ++openCounter;
      await get().flush(true);
      set({ loading: true });
      player.pause();
      try {
        await sending.get(id);
        const [server] = await Promise.all([api.getProject(id), get().refreshMedia()]);
        if (ticket !== openCounter) return;
        const saved = fromServer(server);
        const stored = dataString(saved);
        const raw = dataString(server);
        const follows = (j: Journal) => j.base === server.version || (Array.isArray(j.sent) && j.sent.includes(print(raw)));
        const kept = await journal.recover(id, stored, follows);
        if (ticket !== openCounter) return;
        // what could not be saved yet of the video being left is sent on its own later
        const left = get().project;
        if (left && left.id !== id && (get().saveStatus === 'conflict' || dataString(left) !== savedData)) {
          const why = get().saveStatus;
          elsewhere.set(left.id, { name: left.name, why: why === 'conflict' || why === 'error' ? why : 'offline' });
          sendElsewhereSoon(1000);
        }
        elsewhere.delete(id);
        publishElsewhere();
        savedData = stored;
        savedWire = raw;
        sent = [];
        gesture = null;
        for (const m of mediaRefs(saved)) if (!get().media[m]) gone.add(m);
        let project = saved;
        let status: SaveStatus = 'saved';
        if (kept) {
          const ours = follows(kept);
          // in a conflict the old base stays, so that another reload still sees the conflict
          project = { ...(JSON.parse(kept.data) as ProjectData), id, version: ours ? server.version : kept.base };
          healMain(project);
          status = ours ? 'unsaved' : 'conflict';
          sent = Array.isArray(kept.sent) ? kept.sent : [];
        }
        const back = kept?.adopted && status === 'unsaved' ? kept : null;
        setPref('last', id);
        set({ project, loading: false, selection: [], selectedTransition: null, notices: [], past: back ? [{ label: 'Bring back unsaved changes', data: stored }] : [], future: [], inPoint: null, outPoint: null, loop: false, saveStatus: status, saveError: null, historyOpen: false });
        journal.keepOnly(id, ...elsewhere.keys());
        // Back to where the user was. Set on an empty player, so that no sound is prepared
        // before the first click: the browser would complain about that.
        player.setProject(null, get().media);
        player.seek(Math.min(pref(`playhead:${id}`, 0), projectDuration(project)));
        player.setProject(project, get().media);
        player.setLoop(null);
        const url = new URL(location.href);
        url.searchParams.set('project', id);
        history.replaceState(null, '', url);
        if (status === 'unsaved') scheduleSave(0);
        if (back) {
          get().notify(
            `Changes from ${when(back.at)} that had not been saved are back.`,
            [{ label: 'Show the saved version', run: () => void showSaved(JSON.parse(stored)) }],
            true,
          );
        }
        void keepLeftovers(id, stored).catch(() => {});
      } catch (e) {
        if (ticket === openCounter) set({ loading: false });
        throw e;
      }
    },
    async newProject(preset) {
      await get().flush(true);
      const project = await api.createProject({
        name: 'Untitled video', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...preset,
      });
      await get().openProject(project.id);
      return project.id;
    },

    async flush(quiet = false) {
      clearTimeout(timer);
      while (inFlight) await inFlight;
      const project = get().project;
      if (!project) return;
      if (get().saveStatus === 'conflict') {
        // asked for by hand: bring the question back instead of doing nothing
        if (!quiet) set({ conflictAsked: get().conflictAsked + 1 });
        return;
      }
      const data = dataString(project);
      if (data === savedData) {
        journal.write(project.id, null);
        set({ saveStatus: 'saved' });
        return;
      }
      const wire = forServer(project);
      const wireData = dataString(wire);
      remember(wireData);
      journal.write(project.id, { base: project.version, data, sent });
      set({ saveStatus: 'saving' });
      inFlight = (async () => {
        /** the server now holds what the editor knows as `stored`, which came from us */
        const settle = (stored: string, wired: string, version: number) => {
          const now = get().project;
          if (!now || now.id !== project.id) return;
          savedData = stored;
          savedWire = wired;
          sent = [];
          set({ project: { ...now, version }, saveError: null });
          if (dataString(now) === stored) {
            journal.write(project.id, null);
            set({ saveStatus: 'saved' });
          } else {
            journal.write(project.id, { base: version, data: dataString(now), sent });
            set({ saveStatus: 'unsaved' });
            scheduleSave(100);
          }
        };
        try {
          settle(data, wireData, (await api.saveProject(wire)).version);
        } catch (e) {
          let error = e;
          if (error instanceof ApiError && error.status === 409) {
            // Was it our own save whose answer got lost, or really somebody else?
            try {
              const server = await api.getProject(project.id);
              const raw = dataString(server);
              if (server.version !== project.version && (raw === savedWire || sent.includes(print(raw)))) return settle(dataString(fromServer(server)), raw, server.version);
              set({ saveStatus: 'conflict' });
              return;
            } catch (again) {
              error = again;
            }
          }
          await failed(error, project);
        }
      })();
      await inFlight;
      inFlight = null;
      if (!quiet && get().saveStatus === 'error') get().toast(`Not saved: ${get().saveError}`, 'error');
    },
    async resolveConflict(keep) {
      const mine = get().project;
      if (!mine) return;
      const server = await api.getProject(mine.id);
      const theirs = fromServer(server);
      if (keep === 'both') {
        await get().refreshMedia();
        for (const m of mediaRefs(mine)) if (!get().media[m]) gone.add(m);
        const copy = await api.createProject({ ...projectData(forServer(mine)), name: `${mine.name} (my copy)` });
        journal.write(mine.id, null);
        // the original shows what the others saved, and the copy has this window's work
        savedData = dataString(theirs);
        savedWire = dataString(server);
        sent = [];
        set({ project: theirs, saveStatus: 'saved', past: [], future: [] });
        await get().openProject(copy.id);
        get().toast(`Your version is now “${copy.name}”. The other one is unchanged.`, 'success');
        return;
      }
      // the one not chosen is kept in the version history first
      await api.keepVersion(mine.id, keep === 'mine' ? { reason: 'other-window', project: projectData(server) } : { reason: 'set-aside', project: projectData(mine) });
      savedData = dataString(theirs);
      savedWire = dataString(server);
      sent = [];
      gesture = null;
      mergeKey = null;
      const step = keep === 'mine' ? { label: 'Keep my version', data: dataString(theirs) } : { label: 'Load the other version', data: dataString(mine) };
      const past = [...get().past.slice(-299), step];
      if (keep === 'theirs') {
        journal.write(mine.id, null);
        set({ saveStatus: 'saved', saveError: null, past, future: [] });
        setProject(theirs);
        prune(theirs);
      } else {
        set({ saveStatus: 'unsaved', project: { ...mine, version: server.version }, past, future: [] });
        await get().flush(true);
      }
    },
    restoreData(label, data, keepName = true) {
      const current = get().project;
      if (!current) return;
      gesture = null;
      mergeKey = null;
      const next: Project = { ...structuredClone(data), id: current.id, version: current.version };
      if (keepName) next.name = current.name;
      // files imported since stay listed with this video
      const library = [...new Set([...(next.library ?? []), ...(current.library ?? [])])];
      if (library.length) next.library = library;
      healMain(next);
      if (dataString(next) === dataString(current)) return;
      set({ past: [...get().past.slice(-299), { label, data: dataString(current) }], future: [], notices: [] });
      show(next);
      keepPlayhead(current, next, false);
    },
  };
});

player.subscribe((s) => {
  const state = useEditor.getState();
  if (state.playing !== s.playing || state.playhead !== s.time) {
    useEditor.setState({ playing: s.playing, playhead: s.time });
    if (!s.playing && state.project) setPref(`playhead:${state.project.id}`, s.time);
  }
});

/** open the project named in the URL, else the last one, else create one */
export async function boot(): Promise<void> {
  const state = useEditor.getState();
  const wanted = new URL(location.href).searchParams.get('project');
  const projects = await api.listProjects();
  const known = (id: string | null) => (id && projects.some((p) => p.id === id) ? id : null);
  const id = known(wanted) ?? known(pref<string | null>('last', null)) ?? projects.at(-1)?.id;
  if (wanted && !known(wanted)) {
    const deleted = await api.listDeletedProjects().then((list) => list.some((p) => p.id === wanted), () => false);
    state.toast(deleted ? 'That video was deleted. You can bring it back under Projects, Recently deleted.' : 'That project no longer exists.', 'error');
  }
  if (id) await state.openProject(id);
  else await state.newProject();
  void sweepElsewhere();
}

addEventListener('online', () => {
  const s = useEditor.getState();
  void s.flush(true);
  void s.refreshMedia().catch(() => {});
  sendElsewhereSoon(0);
});
// files other people add or delete show up without a reload; not during playback, which
// comes first
const recheck = () => {
  const s = useEditor.getState();
  if (!document.hidden && !s.playing && s.project) void s.refreshMedia().catch(() => {});
};
addEventListener('focus', recheck);
setInterval(recheck, 12_000);
addEventListener('beforeunload', (e) => {
  if (elsewhere.size) e.preventDefault();
});
addEventListener('pagehide', () => {
  const { project, saveStatus } = useEditor.getState();
  // With a save already on its way a second one would only collide with it. The journal
  // has the newer changes and they are sent at the next visit.
  if (inFlight || !project || (saveStatus !== 'unsaved' && saveStatus !== 'offline')) return;
  const data = dataString(project);
  if (data.length >= 60_000) return;
  const wire = forServer(project);
  remember(dataString(wire));
  journal.write(project.id, { base: project.version, data, sent });
  void api.saveProject(wire, true).catch(() => {});
});
