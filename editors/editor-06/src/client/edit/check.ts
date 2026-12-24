// What must be true after every edit, beyond what the server checks. Used by the tests.
import { anyEnd, itemLength, rateValue, speedAt, type MediaLookup } from '@shared/timing';
import type { AnyItem, Clip, MediaItem, Overlay, Project } from '@shared/types';
import { checkProject } from '@shared/validate';
import { allItems, trackRows } from './select';

export function problemsOf(p: Project, media: (id: string) => MediaItem | undefined): string[] {
  const out: string[] = [];
  const r = rateValue(p.fps), lookup: MediaLookup = media;
  const saved = checkProject(p, media);
  if (saved) out.push(`server: ${saved.message}`);
  const items = allItems(p), ids = new Set(items.map((x) => x.id));
  const count = p.clips.length + (p.overlays?.length ?? 0) + p.titles.length + p.audio.length;
  if (ids.size !== count) out.push('ids are not unique');
  for (const { item, kind, start, end, id } of items) {
    const a = start * r, b = end * r;
    if (Math.abs(a - Math.round(a)) > 1e-5) out.push(`${kind} ${id} starts between frames (${a})`);
    if (Math.abs(b - Math.round(b)) > 1e-3 && !usesWholeFile(item, lookup, r)) out.push(`${kind} ${id} ends between frames (${b})`);
    if (Math.round(b) - Math.round(a) < 1 && !usesWholeFile(item, lookup, r)) out.push(`${kind} ${id} has no length`);
    checkSource(item, id, lookup, out);
    const it = item as Clip, len = anyEnd(item) - start;
    if ((it.fadeIn ?? 0) + (it.fadeOut ?? 0) > len + 1e-6) out.push(`${kind} ${id} fades longer than it lasts`);
    for (const [prop, list] of Object.entries(it.keyframes ?? {})) {
      if (!list.length) out.push(`${kind} ${id} has an empty list of ${prop} keyframes`);
      if (list.some((k, i) => i > 0 && k.t <= list[i - 1].t)) out.push(`${kind} ${id}: ${prop} keyframes are out of order`);
    }
  }
  for (const row of trackRows(p)) {
    row.items.forEach((x, i) => {
      const prev = row.items[i - 1];
      if (!prev) return;
      const gap = Math.round(x.start * r) - Math.round(prev.end * r);
      if (gap < 0) out.push(`${prev.id} and ${x.id} overlap on ${row.key}`);
      if (gap === 0 && Math.abs(x.start - prev.end) > 1e-5 && !usesWholeFile(prev.item, lookup, r)) out.push(`${prev.id} and ${x.id} do not touch exactly`);
    });
  }
  if (p.clips.some((c, i) => i > 0 && c.start < p.clips[i - 1].start)) out.push('clips are not sorted');
  const chapters = (p.markers ?? []).filter((m) => m.chapter).map((m) => Math.round(m.t * r));
  if (new Set(chapters).size !== chapters.length) out.push('two chapters begin on one frame');
  return out;
}

/** The file ends within the item's last frame; the picture holds, so the item may end a little early. */
function usesWholeFile(item: AnyItem, media: MediaLookup, r: number): boolean {
  const it = item as Clip, m = it.mediaId ? media(it.mediaId) : undefined;
  if (!m || m.type === 'image' || m.duration === null) return false;
  const rest = it.reverse ? it.in : m.duration - it.out;
  return (rest / speedAt(it, itemLength(it))) * r < 1;
}

function checkSource(item: AnyItem, id: string, media: MediaLookup, out: string[]): void {
  const it = item as Overlay;
  if (!('in' in it)) return;
  const m = it.mediaId ? media(it.mediaId) : undefined;
  if (it.in < 0) out.push(`${id} starts before its file`);
  if (!(itemLength(it) > 0)) out.push(`${id} is empty`);
  if (!m || m.type === 'image') { if (it.in !== 0) out.push(`${id} is still but starts at ${it.in}`); }
  else if (m.duration !== null && it.out > m.duration + 1e-6) out.push(`${id} runs past the end of its file by ${it.out - m.duration}`);
}
