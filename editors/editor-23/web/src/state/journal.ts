// The journal: what an open project has that the server does not have yet, kept in the browser
// until the server confirms it. Every tab has an entry of its own and writes and removes only
// that one, so no tab can ever take another's work with it. The entry of a tab that is gone
// (closed, crashed) is taken over by the next tab that opens the project, but only when it
// follows on what the server holds: older work never takes the place of newer saved work (it
// goes into the project's version history, see `leftovers`).

import type { Clip, ExtraSound, ProjectData, TimedSound } from '../../../shared/types.ts';

export interface Journal {
  /** the server version the changes are based on */
  base: number;
  data: string;
  /** prints of what was sent but never confirmed, to recognise our own saves */
  sent: string[];
  /** when it was written: of several left behind, the newest is taken first */
  at?: number;
  /** set by recover() on work taken over from a tab that is gone; not stored */
  adopted?: boolean;
}

/** unsaved work of a tab that is gone, held so that no other tab handles it too */
export interface Leftover {
  journal: Journal;
  /** it is kept somewhere else now */
  drop(): void;
  /** could not be dealt with: leave it for later */
  release(): void | Promise<unknown>;
}

export type Store = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;

/** who among the open tabs has what */
export interface Presence {
  /**
   * Takes `name` for this tab until the returned function is called, or the tab is gone. Null
   * when another tab has it, also after waiting `wait` ms for it to be let go.
   */
  hold(name: string, wait: number): Promise<Release | null>;
}

/** lets a name go; the promise, where there is one, says when others can take it */
export type Release = () => void | Promise<unknown>;

/** this tab's id, kept over reloads (sessionStorage) */
export interface TabId {
  get(): string | null;
  set(id: string): void;
}

/** how long a reloaded page may take to get back what the page before it held */
const RELOAD_WAIT = 800;

export function createJournal(store: () => Store, presence: Presence, tab: TabId) {
  const newId = () => Math.random().toString(36).slice(2, 10);
  let me: string;
  try {
    me = tab.get() ?? newId();
    tab.set(me);
  } catch {
    me = newId();
  }
  /** the projects this tab has, with the way to let go of each */
  const holds = new Map<string, Promise<Release>>();

  const prefix = (project: string) => `rs:journal:${project}`;
  const own = (project: string) => `${prefix(project)}:${me}`;

  function read(key: string): Journal | null {
    try {
      const j = JSON.parse(store().getItem(key) ?? 'null');
      return typeof j?.data === 'string' ? j : null;
    } catch {
      return null;
    }
  }

  function put(key: string, j: Journal | null): boolean {
    try {
      if (j) store().setItem(key, JSON.stringify(j));
      else store().removeItem(key);
      return true;
    } catch {
      return false; // full or blocked: the save to the server still happens
    }
  }

  function allKeys(): string[] {
    const out: string[] = [];
    try {
      const all = store();
      for (let i = 0; i < all.length; i++) out.push(all.key(i)!);
    } catch {
      /* blocked */
    }
    return out;
  }
  const keysOf = (project: string) => allKeys().filter((key) => key === prefix(project) || key.startsWith(`${prefix(project)}:`));

  /** the entries of tabs that are gone which say more than `saved`; the others are removed */
  async function abandoned(project: string, saved: string): Promise<{ key: string; j: Journal; release: Release }[]> {
    const left: { key: string; j: Journal; release: Release }[] = [];
    for (const key of keysOf(project)) {
      if (key === own(project)) continue;
      // getting hold of it shows that its tab is gone, and keeps a third one from taking it too
      const release = await presence.hold(key, 0);
      if (!release) continue;
      const j = read(key);
      if (j && j.data !== saved) left.push({ key, j, release });
      else {
        put(key, null);
        await release();
      }
    }
    return left.sort((a, b) => (b.j.at ?? 0) - (a.j.at ?? 0));
  }

  /** marks the project as this tab's, before anything of it is read or written */
  function claim(project: string): Promise<Release> {
    let held = holds.get(project);
    if (held) return held;
    held = (async () => {
      let release = await presence.hold(own(project), RELOAD_WAIT);
      if (!release) {
        // this tab is a duplicate of another one, which keeps the id and its entry
        me = newId();
        try {
          tab.set(me);
        } catch {
          /* blocked */
        }
        release = await presence.hold(own(project), 0);
      }
      return release ?? (() => {});
    })();
    holds.set(project, held);
    return held;
  }

  return {
    claim,

    /** lets go of every project but these, so that other tabs may take over what is left */
    keepOnly(...projects: string[]): void {
      for (const [id, held] of holds) {
        if (projects.includes(id)) continue;
        holds.delete(id);
        void held.then((release) => release());
      }
    },

    /** lets go of one project */
    release(project: string): void {
      const held = holds.get(project);
      holds.delete(project);
      void held?.then((release) => release());
    },

    write(project: string, j: Journal | null): void {
      put(own(project), j && { base: j.base, data: j.data, sent: j.sent, at: Date.now() });
    },

    /** this tab's own unsaved work on a project */
    own: (project: string): Journal | null => read(own(project)),

    /** every project some tab has left an entry for */
    projects(): string[] {
      const ids = allKeys().filter((k) => k.startsWith('rs:journal:')).map((k) => k.slice('rs:journal:'.length).split(':')[0]);
      return [...new Set(ids)];
    },

    /**
     * The unsaved work to carry on with: this tab's own, else the newest that a tab which is
     * gone left behind and that `follows` on what the server holds, which then is this tab's
     * (and marked `adopted`). `saved` is what the server holds; entries that say no more than
     * that are dropped. Null when there is nothing.
     */
    async recover(project: string, saved: string, follows: (j: Journal) => boolean = () => true): Promise<Journal | null> {
      await claim(project);
      const mine = read(own(project));
      if (mine && mine.data !== saved) return mine;
      put(own(project), null);
      const left = await abandoned(project, saved);
      const taken = left.find((l) => follows(l.j));
      // the old entry goes only once the new one is written
      if (taken && put(own(project), taken.j)) put(taken.key, null);
      // let go of the others before returning: `leftovers` may be asked next
      await Promise.all(left.map((l) => l.release()));
      return taken ? { ...taken.j, adopted: true } : null;
    },

    /** what tabs that are gone left behind, beside what `recover` took */
    async leftovers(project: string, saved: string): Promise<Leftover[]> {
      await claim(project);
      return (await abandoned(project, saved)).map(({ key, j, release }) => ({
        journal: j,
        drop() {
          put(key, null);
          release();
        },
        release,
      }));
    },
  };
}

// ------------------------------------------------------------------ files that are gone

/** items the server will not take because their file was deleted, kept beside the tracks */
export interface Parked {
  clips?: TimedSound[];
  overlays?: TimedSound[];
  audio?: TimedSound[];
  /** by item id */
  soundFrom?: Record<string, TimedSound['soundFrom']>;
  /** further sound tracks, by item id */
  extraSound?: Record<string, ExtraSound[]>;
  watermark?: ProjectData['watermark'];
}

const TRACKS = ['clips', 'overlays', 'audio'] as const;
type Tracks = Partial<Record<(typeof TRACKS)[number], TimedSound[]>>;
type WithParked = Tracks & { parked?: Parked; watermark?: ProjectData['watermark'] };

/**
 * The project as it can be saved although some of its files are gone: what points at them is
 * moved aside into `parked`, which the server keeps untouched. Nothing is dropped, and the
 * rest of the video goes on being saved. `hasSound` says whether a file brings its own sound.
 * Returns the project itself when nothing has to move.
 */
export function park<T extends ProjectData>(project: T, gone: (mediaId: string) => boolean, hasSound: (mediaId: string) => boolean = () => true): T {
  const source = project as unknown as WithParked;
  const borrowed = (c: TimedSound) => !!c.soundFrom && gone(c.soundFrom.mediaId);
  const lostTracks = (c: TimedSound) => (c as Clip).extraSound?.filter((x) => gone(x.mediaId)) ?? [];
  // a sound that only exists as a borrowed one cannot be saved without it
  const mustGo = (c: TimedSound, track: string) => gone(c.mediaId) || (track === 'audio' && borrowed(c) && !hasSound(c.mediaId));
  const mark = project.watermark && gone(project.watermark.mediaId) ? project.watermark : null;
  if (!mark && !TRACKS.some((t) => (source[t] ?? []).some((c) => gone(c.mediaId) || borrowed(c) || lostTracks(c).length))) return project;

  const out: WithParked = { ...source };
  const parked: Parked = {};
  for (const track of TRACKS) {
    const list = source[track];
    if (!list) continue;
    const away = list.filter((c) => mustGo(c, track));
    if (away.length) parked[track] = away;
    out[track] = list
      .filter((c) => !mustGo(c, track))
      .map((item) => {
        let c = item as Clip;
        const lost = lostTracks(c);
        if (lost.length) {
          (parked.extraSound ??= {})[c.id] = lost;
          const kept = c.extraSound!.filter((x) => !gone(x.mediaId));
          const { extraSound: _all, ...rest } = c;
          c = kept.length ? { ...rest, extraSound: kept } : rest;
        }
        if (!borrowed(c)) return c;
        const { soundFrom, ...rest } = c;
        (parked.soundFrom ??= {})[c.id] = soundFrom;
        return rest;
      });
  }
  if (mark) {
    parked.watermark = mark;
    delete out.watermark;
  }
  out.parked = parked;
  return out as unknown as T;
}

/** the parked items back in their places, as the editor shows them (marked as missing) */
export function unpark<T extends ProjectData>(project: T): T {
  if (!(project as unknown as WithParked).parked) return project;
  const { parked = {}, ...out } = project as unknown as WithParked;
  const have = new Set(TRACKS.flatMap((t) => (out[t] ?? []).map((c) => c.id)));
  for (const track of TRACKS) {
    const back = (parked[track] ?? []).filter((c) => !have.has(c.id));
    if (back.length) out[track] = [...(out[track] ?? []), ...back];
  }
  for (const [id, soundFrom] of Object.entries(parked.soundFrom ?? {})) {
    for (const track of TRACKS) {
      if (out[track]) out[track] = out[track].map((c) => (c.id === id && !c.soundFrom ? { ...c, soundFrom } : c));
    }
  }
  for (const [id, lost] of Object.entries(parked.extraSound ?? {})) {
    for (const track of TRACKS) {
      if (!out[track]) continue;
      out[track] = out[track].map((item) => {
        const c = item as Clip;
        if (c.id !== id) return c;
        const back = lost.filter((x) => !c.extraSound?.some((y) => y.mediaId === x.mediaId));
        return back.length ? { ...c, extraSound: [...(c.extraSound ?? []), ...back] } : c;
      });
    }
  }
  if (parked.watermark && !out.watermark) out.watermark = parked.watermark;
  return out as unknown as T;
}

/** Web Locks where the browser has them (a secure page), else the tabs ask each other */
export function tabPresence(): Presence {
  return typeof navigator !== 'undefined' && navigator.locks ? lockPresence(navigator.locks) : channelPresence();
}

function lockPresence(locks: LockManager): Presence {
  return {
    hold: (name, wait) =>
      new Promise((resolve) => {
        const request: Promise<unknown> = locks
          .request(name, wait ? { signal: AbortSignal.timeout(wait) } : { ifAvailable: true }, (lock) => {
            if (!lock) return resolve(null);
            // the lock is free once `request` settles, a moment after the callback's promise
            return new Promise<void>((done) => resolve(() => (done(), request)));
          })
          .catch(() => resolve(null));
      }),
  };
}

/** for a page opened over plain http from another computer: there are no locks there */
export function channelPresence(channel = new BroadcastChannel('rs:tabs')): Presence {
  const mine = new Set<string>();
  const waiting = new Map<string, () => void>();
  channel.onmessage = ({ data }) => {
    if (mine.has(data?.ask)) channel.postMessage({ has: data.ask });
    waiting.get(data?.has)?.();
  };
  return {
    async hold(name) {
      if (mine.has(name)) return null;
      const taken = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), 250);
        waiting.set(name, () => {
          clearTimeout(timer);
          resolve(true);
        });
        channel.postMessage({ ask: name });
      });
      waiting.delete(name);
      if (taken) return null;
      mine.add(name);
      return () => void mine.delete(name);
    },
  };
}
