// Moves items to where their sound fits. Sounds and pictures start on a frame, so what is left of the difference goes
// into the part of the file they play: it is exact to less than a thousandth of a second.
import type { AudioItem, Clip, Project } from '@shared/types';
import { moveItems } from '../place';
import { findItem } from '../select';
import { endOf, isMedia, newId, Work, type Ctx, type Edit, type Node } from '../work';
import { offsetAt, type Match } from './match';

/** `match`: how the file of the item `id` lies to the file of the item `to`. */
export interface Pair { id: string; to: string; match: Match }

/** Seconds that an item and its partner must play together, unless one of them is shorter, and how many are better. */
const LEAST = 0.5, PLENTY = 1;

/**
 * The partners that really show a moment of this item, the best first. The main video can be cut into many pieces of one
 * recording, and most of them show another part of it. The item goes by the piece in which it begins, or by the next
 * one that is left; if a moment is there twice, by the one closest to where the item is now.
 */
export function partnersOf(p: Project, pairs: Pair[], id: string): Pair[] {
  const x = findItem(p, id);
  if (!x) return [];
  const length = x.end - x.start, found = pairs.filter((o) => o.id === id).flatMap((pair) => {
    const ref = findItem(p, pair.to);
    if (!ref) return [];
    const a = ref.start + placeIn(x.item as Clip, ref.item as Clip, ref.end - ref.start, pair.match), from = Math.max(a, ref.start), shared = Math.min(a + length, ref.end) - from + 1e-6;
    return shared < Math.min(LEAST, length, ref.end - ref.start) ? [] : [{ pair, brief: shared < Math.min(PLENTY, length), missing: from - a, far: Math.abs(a - x.start) }];
  });
  return found.sort((a, b) => Number(a.brief) - Number(b.brief) || a.missing - b.missing || a.far - b.far).map((o) => o.pair);
}

/** Moves each item to its best partner. Without one it stays as it is and is not selected. `to` items never move. */
export function lineUp(p: Project, ctx: Ctx, pairs: Pair[]): Edit {
  const { q, w } = start(p, ctx, pairs), done: string[] = [];
  for (const id of new Set(pairs.map((x) => x.id))) {
    const n = w.get(id);
    if (n && !w.isLocked(n) && partnersOf(q, pairs, id).some(({ to, match }) => put(w, n, w.get(to)!, match))) done.push(id);
  }
  return done.length ? { project: w.finish(), select: done } : { project: p, select: [] };
}

/**
 * Lines up and makes one thing of each picture and its better sound: the sound is cut to the picture's length, one piece
 * for every picture it goes with, the camera's own sound is muted, and both are linked and stay together in every cut.
 * Without a separate sound the pictures that were moved are muted.
 */
export function lineUpAndLink(p: Project, ctx: Ctx, pairs: Pair[]): Edit {
  const { q, w } = start(p, ctx, pairs), select = new Set<string>(), hasSound = pairs.some((x) => w.get(x.id)?.kind === 'audio');
  const mute = (n: Node) => { n.it = { ...n.it, muted: true } as Clip; };
  let open = false;
  for (const id of new Set(pairs.map((x) => x.id))) {
    const own = partnersOf(q, pairs, id), n = w.get(id);
    if (!n || w.isLocked(n)) continue;
    const isSound = n.kind === 'audio', wanted = isSound ? own : own.slice(0, 1), copies = wanted.slice(1).map(() => w.clone([n])[0]);
    wanted.forEach(({ to, match }, i) => {
      const x = i ? copies[i - 1] : n, ref = w.get(to)!;
      if (!put(w, x, ref, match) || (isSound && !cutTo(w, x, ref))) { if (i) w.remove(x); return; }
      if (hasSound && isMedia(ref)) for (const y of [ref, ...w.partners(ref).filter((s) => (s.it as Clip).mediaId === (ref.it as Clip).mediaId)]) mute(y);
      if (!isSound) mute(x);
      open ||= isSound && (x.a > ref.a || endOf(x) < endOf(ref));
      const { pinned: _, ...it } = x.it as AudioItem, r = ref.it as Clip, group = r.group ?? newId();
      ref.it = { ...ref.it, group };
      x.it = { ...it, group, synced: { to: r.synced?.to ?? r.mediaId, by: offsetAt(match, r.in + w.time(ref.n) / 2) + (r.synced?.by ?? 0) } } as AudioItem;
      x.pinned = false;
      select.add(x.it.id).add(ref.it.id);
    });
  }
  if (open) ctx.tell?.('The separate sound does not reach over the whole clip. The rest of the clip is silent now.');
  return select.size ? { project: w.finish(), select: [...select] } : { project: p, select: [] };
}

/** Clips of the main track that have to move come above it first. */
function start(p: Project, ctx: Ctx, pairs: Pair[]): { q: Project; w: Work } {
  const clips = p.clips.filter((c) => partnersOf(p, pairs, c.id).length && !p.tracks?.main?.locked);
  const q = clips.reduce((o, c) => moveItems(o, ctx, { ids: [c.id], time: o.clips.find((x) => x.id === c.id)!.start, track: 'v1' }).project, p);
  return { q, w: new Work(q, ctx) };
}
/** Seconds from the beginning of a partner of this length to where the item fits. */
const placeIn = (it: Clip, ref: Clip, length: number, match: Match) => it.in - ref.in - offsetAt(match, ref.in + length / 2);

/** Puts an item where it fits; one that is there already is left alone. false when nothing of it would lie behind the beginning of the video, or its file has no whole frame there. */
function put(w: Work, n: Node, ref: Node, match: Match): boolean {
  const it = n.it as Clip, exact = w.time(ref.a) + placeIn(it, ref.it as Clip, w.time(ref.n), match);
  let a = Math.round(exact * w.r);
  if (it.in + w.time(a) - exact < -1e-6) a++;
  if (a + n.n <= 0) return false;
  const later = w.time(a) - exact, end = w.mediaOf(n)?.duration ?? Infinity;
  if (it.in + later + w.time(1) > end + 1e-6) return false;
  if (a === n.a && Math.abs(later) < 1e-6) return true;
  while (n.n > 1 && it.in + later + w.time(n.n) > end + 1e-6) n.n--;
  const from = Math.max(0, it.in + later);
  n.it = { ...it, in: from, out: from + w.time(n.n) };
  n.a = a;
  n.placed = true;
  if (a < 0) w.moveHead(n, -a);
  w.clampTimes(n);
  return true;
}
/** false when they do not meet. */
function cutTo(w: Work, n: Node, ref: Node): boolean {
  if (n.a >= endOf(ref) || endOf(n) <= ref.a) return false;
  if (n.a < ref.a) w.moveHead(n, ref.a - n.a);
  if (endOf(n) > endOf(ref)) w.moveTail(n, endOf(ref) - endOf(n));
  return true;
}
