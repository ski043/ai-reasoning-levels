import type { Clip, Project } from '../../../shared/model/types.ts';
import { clipLength } from '../../../shared/timeline/clip.ts';
import { roundTime } from '../../../shared/timeline/time.ts';

/**
 * Two people changed the same project. Items are compared one by one: what only
 * one side changed is taken over, and where both changed the same thing, the
 * own change wins.
 */

type Named = { id: string };
const LISTS = ['clips', 'audio', 'titles', 'overlays', 'shapes', 'adjustments', 'markers', 'luts', 'things'] as const;
const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

function mergeFields<T extends object>(base: T | undefined, mine: T, theirs: T): T {
  const result = { ...theirs } as Record<string, unknown>;
  const [b, m] = [(base ?? {}) as Record<string, unknown>, mine as Record<string, unknown>];
  for (const key of new Set([...Object.keys(b), ...Object.keys(m)])) {
    if (same(b[key], m[key])) continue;
    if (m[key] === undefined) delete result[key];
    else result[key] = m[key];
  }
  return result as T;
}

function mergeLists<T extends Named>(base: readonly T[], mine: readonly T[], theirs: readonly T[]): T[] {
  const [b, m, t] = [base, mine, theirs].map((list) => new Map(list.map((x) => [x.id, x])));
  const result: T[] = [];
  for (const item of theirs) {
    const own = m.get(item.id);
    const old = b.get(item.id);
    if (own) result.push(same(old, own) ? item : mergeFields(old, own, item));
    // I deleted it. That counts unless they changed it since.
    else if (!old || !same(old, item)) result.push(item);
  }
  for (const item of mine) {
    if (t.has(item.id)) continue;
    const old = b.get(item.id);
    if (!old || !same(old, item)) result.push(item);
  }
  return result;
}

const inOrder = (clips: readonly Clip[]): Clip[] => [...clips].sort((a, b) => a.start - b.start);
const overlapping = (clips: readonly Clip[]): boolean => inOrder(clips).some((c, i, all) => i > 0 && c.start < all[i - 1].start + clipLength(all[i - 1]) - 1e-3);

/** Clips that only lie on each other because of the merge make room for each other. */
function spread(clips: readonly Clip[]): Clip[] {
  let end = 0;
  return inOrder(clips).map((c) => {
    const start = Math.max(c.start, end);
    end = start + clipLength(c);
    return start - c.start > 1e-4 ? { ...c, start: roundTime(start) } : c;
  });
}

export function mergeProjects(base: Project, mine: Project, theirs: Project): Project {
  const strip = (p: Project) => {
    const rest: Record<string, unknown> = { ...p };
    for (const key of [...LISTS, 'captions', 'tracks']) delete rest[key];
    return rest;
  };
  const merged = mergeFields(strip(base), strip(mine), strip(theirs)) as unknown as Project;
  for (const key of LISTS) {
    if (!mine[key] && !theirs[key]) continue;
    (merged as unknown as Record<string, unknown>)[key] = mergeLists<Named>(base[key] ?? [], mine[key] ?? [], theirs[key] ?? []);
  }
  if (overlapping(merged.clips) && !overlapping(mine.clips) && !overlapping(theirs.clips)) merged.clips = spread(merged.clips);
  if (mine.captions || theirs.captions) {
    if (mine.captions && theirs.captions) {
      merged.captions = { ...mergeFields(base.captions, mine.captions, theirs.captions), cues: mergeLists(base.captions?.cues ?? [], mine.captions.cues, theirs.captions.cues) };
    } else merged.captions = mine.captions ?? (base.captions ? undefined : theirs.captions);
    if (!merged.captions) delete merged.captions;
  }
  if (mine.tracks || theirs.tracks) merged.tracks = mergeFields(base.tracks ?? {}, mine.tracks ?? {}, theirs.tracks ?? {});
  merged.id = theirs.id;
  merged.version = theirs.version;
  return merged;
}
