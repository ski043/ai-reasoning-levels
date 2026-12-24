// What other people change comes in underneath the own steps: undo takes back what was done here and leaves theirs.
// The present step is replaced at once. The others follow when somebody goes to them, each one from its neighbour.
// Where a step and another person changed the same thing, the newer one counts: undo never brings back a value from
// before somebody else's change, but redo does again what was done here.
import type { MediaLookup } from '@shared/timing';
import type { Project } from '@shared/types';
import { mergeProjects, type Merged } from '../edit/merge';
import type { HistoryEntry } from './store';

/** What two people started from, and what each of them has now. */
export type Versions = readonly [base: Project, mine: Project, theirs: Project];
/** Takes part when two versions become one: for what is made from the rest of the project, such as the volume of music that follows the speech. */
export interface Merger {
  /** Loads what it needs to know about these states. */
  ready: (...states: Project[]) => Promise<unknown>;
  /** `merge` puts things together one by one. */
  merge: (versions: Versions, merge: (versions: Versions) => Merged) => Merged;
}
let merger: Merger | null = null;
/** The same for merges as completeSteps() of the store is for steps. null: nothing takes part. */
export const completeMerges = (m: Merger | null): void => { merger = m; };
/** ms: a merge does not wait longer for what `ready` loads */
const PATIENCE = 8000;
export const readyToMerge = async (...states: Project[]): Promise<void> => { if (merger) await Promise.race([merger.ready(...states).catch(() => {}), new Promise((done) => setTimeout(done, PATIENCE))]); };
/** Everything that is merged here goes through this. */
export function mergeVersions(versions: Versions, media: MediaLookup, o?: { undoing?: boolean }): Merged {
  const merge = (v: Versions) => mergeProjects(...v, media, o), [base, mine, theirs] = versions;
  return merger && mine !== base && theirs !== base ? merger.merge(versions, merge) : merge(versions);
}

/** How a step looked before other people's changes came in, for a neighbour that has not followed yet. */
export interface Former { turn: number; project: Project }
/** What the server had before and after somebody else saved, and `nr` of the newest own step that was in it. */
export interface Arrival { before: Project; after: Project; nr: number }

const formAt = (e: HistoryEntry, turn: number): Project | undefined => (e.turn === turn ? e.project : e.older?.find((x) => x.turn === turn)?.project);

/** The entry in its new form. It keeps the old ones its neighbours still need. */
function renew(history: readonly HistoryEntry[], i: number, project: Project, turn: number): HistoryEntry {
  const e = history[i], needed = [history[i - 1], history[i + 1]].flatMap((n) => (n && n.turn < turn ? [n.turn] : []));
  const older = [...(e.older ?? []), { turn: e.turn, project: e.project }].filter((x) => needed.includes(x.turn));
  const { older: _, missed: __, ...rest } = e;
  return { ...rest, project, turn, ...(older.length ? { older } : {}) };
}

/** An own state together with what came in, from `before` to `after`, since then. */
function withNews(own: Project, before: Project, after: Project, isNewer: boolean, media: MediaLookup): Project {
  if (isNewer) return mergeVersions([before, own, after], media).project;
  return { ...mergeVersions([before, after, own], media, { undoing: true }).project, id: own.id, version: own.version };
}
const complete = (e: HistoryEntry, media: MediaLookup): Project => (e.missed ?? []).reduce((p, a) => withNews(p, a.before, a.after, e.nr > a.nr, media), e.project);

/**
 * Puts `project`, the present state together with what others did, in place of the present step. With `arrival` the steps
 * since the last save know what was there before them, so undoing them leads to that and not to what it was long ago.
 */
export function replacePresent(history: readonly HistoryEntry[], index: number, project: Project, media: MediaLookup, arrival?: Arrival): HistoryEntry[] {
  const out = [...history], { turn } = out[index];
  let first = index;
  while (arrival && first > 0 && out[first].nr > arrival.nr && out[first - 1].turn === turn) first--;
  out[index] = renew(out, index, project, turn + 1);
  for (let i = first; i < index; i++) {
    const { older: _, ...e } = out[i], missed = [...(e.missed ?? []), arrival!];
    // Below the first one the others follow from it, so it has to be there. The ones after it wait until they are needed.
    out[i] = i > first ? { ...e, turn: turn + 1, missed } : renew(out, i, complete({ ...e, missed }, media), turn + 1);
  }
  return out;
}

/** Brings every step from the present one to `target` up to date. */
export function catchUp(history: readonly HistoryEntry[], present: number, target: number, media: MediaLookup): readonly HistoryEntry[] {
  const out = [...history], step = Math.sign(target - present);
  const settle = (i: number): HistoryEntry => { if (out[i].missed) { const { missed: _, ...e } = out[i]; out[i] = { ...e, project: complete(out[i], media) }; } return out[i]; };
  for (let i = present + step; step && i !== target + step; i += step) {
    if (out[i].turn === out[i - step].turn) continue;
    const near = settle(i - step), { project, turn } = settle(i), old = formAt(near, turn);
    out[i] = renew(out, i, old ? withNews(project, old, near.project, step > 0, media) : project, near.turn);
  }
  settle(target);
  return out;
}
