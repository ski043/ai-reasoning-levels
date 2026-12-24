// Music that ends together with the video: cut off with a fade, or repeated until then.
import { itemEnd, itemLength } from '@shared/timing';
import type { AudioItem, Project } from '@shared/types';
import { findItem, newId, setProps, trimEnd, type Ctx, type Edit } from '../../edit/ops';

/** The last moment with a picture. Titles can hang over the end, so the main track decides when it has clips. */
export function videoEnd(p: Project): number {
  const ends = (list: { start: number; in: number; out: number; speed?: number }[]) => Math.max(0, ...list.map(itemEnd));
  return ends(p.clips) || Math.max(ends(p.overlays ?? []), ...p.titles.map((t) => t.end), 0);
}

const FADE = 2;
/** Shorter pieces than this are not worth another repeat. */
const LEAST = 0.5;

export function endWithVideo(p: Project, ctx: Ctx, id: string): Edit {
  const x = findItem(p, id), end = videoEnd(p);
  if (!x || x.kind !== 'audio' || end <= x.start + 0.1) return { project: p, select: [id] };
  const fade = (q: Project, last: string) => setProps(q, [last], (item) => ({ fadeOut: Math.max((item as AudioItem).fadeOut, Math.min(FADE, itemLength(item as AudioItem) / 3)) }));
  const longer = trimEnd(p, ctx, id, end), now = findItem(longer, id)!;
  if (now.end >= end - LEAST) return { project: fade(longer, id), select: [id] };
  // The file is too short: whole copies behind it, the last one cut.
  const first = now.item as AudioItem, length = itemLength(first), copies: AudioItem[] = [];
  for (let start = now.end; start < end - LEAST; start += length) copies.push({ ...first, id: newId(), start, fadeIn: 0 });
  const last = copies.at(-1)!;
  const all = { ...longer, audio: longer.audio.flatMap((a) => (a.id === id ? [{ ...a, fadeOut: 0 }, ...copies.map((c) => (c === last ? c : { ...c, fadeOut: 0 }))] : [a])) };
  return { project: fade(trimEnd(all, ctx, last.id, end), last.id), select: [id] };
}
