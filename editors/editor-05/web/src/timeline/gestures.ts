import type { Clip, MediaItem, Project } from '../../../shared/model/types.ts';
import { clipLength } from '../../../shared/timeline/clip.ts';
import { exactFps, formatTimecode, roundTime } from '../../../shared/timeline/time.ts';
import { cursor, look, player, projectLength, seek } from '../engine/index.ts';
import { entries, entryOf, frame, groupOf, isLocked, isMediaList, isSound, isUpper, mapItems, onGrid, patchItem, type Entry, type Item, type Row } from '../edit/model.ts';
import * as ops from '../edit/ops.ts';
import { trackPointer, type Move } from '../lib/pointer.ts';
import { clamp } from '../lib/util.ts';
import { announceFormat, placeMedia, splitAt } from '../state/actions.ts';
import { beginDrag, cancelDrag, doc, drag, endDrag, mediaOf, mode, select, selectCut, store, toast } from '../state/editor.ts';
import { glide, settleUi, ui } from './ui.ts';
import { HEADER, LEAD_IN, timeAt, view, zoomBy } from './view.ts';

/** Everything that can be done with the mouse on the timeline. */

const SNAP = 8;

// ---- snapping -------------------------------------------------------------------------

function snapPoints(p: Project, except: ReadonlySet<string>): number[] {
  const points = [0, cursor.value];
  for (const e of entries(p)) {
    if (except.has(e.id)) continue;
    points.push(e.start, e.end);
    if (e.list !== 'audio') continue;
    const item = e.item as Clip & { beats?: number[] };
    if (item.beats) for (const b of item.beats) if (b >= item.in && b <= item.out) points.push(roundTime(e.start + (b - item.in) / (item.speed ?? 1)));
  }
  for (const m of p.markers ?? []) if (!except.has(m.id)) points.push(m.t);
  const { range } = store.get();
  if (range.from !== null) points.push(range.from);
  if (range.to !== null) points.push(range.to);
  return points.sort((a, b) => a - b);
}

/** Items and markers that an edit moves to another time. */
function movedBy(before: Project, after: Project): string[] {
  const now = new Map(after.markers?.map((m) => [m.id, m.t]));
  return [...entries(before).filter((x) => entryOf(after, x.id)?.start !== x.start).map((x) => x.id), ...(before.markers ?? []).filter((m) => now.get(m.id) !== m.t).map((m) => m.id)];
}

/** The smallest shift that brings one of the times onto a point. */
function snap(times: readonly number[], points: readonly number[], off: boolean): { by: number; at: number } | null {
  if (!store.get().snap || off) return null;
  const reach = SNAP / store.get().zoom;
  let best: { by: number; at: number } | null = null;
  for (const t of times) {
    let lo = 0;
    let hi = points.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (points[mid] < t) lo = mid + 1; else hi = mid; }
    for (const at of [points[lo - 1], points[lo]]) if (at !== undefined && Math.abs(at - t) <= reach && (!best || Math.abs(at - t) < Math.abs(best.by))) best = { by: at - t, at };
  }
  return best;
}

// ---- where the pointer is ----------------------------------------------------------------

type Target = Row | 'new-v' | 'new-a';

/** Rows as they were when the drag began, measured from the main track, which stays where it is. */
function layout(): (y: number) => Target {
  const root = view.scroller!;
  const main = root.querySelector('[data-row="main"]')!;
  const zero = main.getBoundingClientRect().top;
  const rows = [...root.querySelectorAll<HTMLElement>('[data-row]')].map((el) => {
    const r = el.getBoundingClientRect();
    return { row: el.dataset.row as Row, top: r.top - zero, bottom: r.bottom - zero };
  });
  return (clientY) => {
    const y = clientY - main.getBoundingClientRect().top;
    const hit = rows.find((r) => y >= r.top && y < r.bottom);
    if (hit) return hit.row;
    return y < 0 ? 'new-v' : 'new-a';
  };
}

export const contentPoint = (clientX: number, clientY: number): { x: number; y: number } => {
  const el = view.scroller!;
  const r = el.getBoundingClientRect();
  return { x: clientX - r.left + el.scrollLeft, y: clientY - r.top + el.scrollTop };
};

/** What lies on the timeline at a place of the window. */
export function entryAt(clientX: number, clientY: number): Entry | undefined {
  const r = view.scroller?.getBoundingClientRect();
  if (!r || clientX < r.left + HEADER || clientX > r.right || clientY < r.top || clientY > r.bottom) return undefined;
  const row = layout()(clientY);
  const t = timeAt(clientX);
  return entries(doc()).find((e) => e.row === row && e.start <= t && e.end > t);
}

/** Scrolls while the pointer is near an edge. */
export function edgeScroll(m: { x: number; y: number }): boolean {
  const el = view.scroller!;
  const r = el.getBoundingClientRect();
  const push = (at: number, lo: number, hi: number) => (at < lo + 36 ? -clamp((lo + 36 - at) / 36, 0, 1.6) : at > hi - 36 ? clamp((at - hi + 36) / 36, 0, 1.6) : 0);
  const dx = push(m.x, r.left + HEADER, r.right) * 14;
  const dy = m.y > r.top + 20 ? push(m.y, r.top + 30, r.bottom) * 6 : 0;
  const before = [el.scrollLeft, el.scrollTop];
  if (dx) el.scrollLeft += dx;
  if (dy) el.scrollTop += dy;
  return el.scrollLeft !== before[0] || el.scrollTop !== before[1];
}

const HUES: Record<string, string> = { clips: 'var(--video)', overlays: 'var(--video)', titles: 'var(--title)', shapes: 'var(--shape)', adjustments: 'var(--adjust)', audio: 'var(--sound)', cues: 'var(--caption)' };
export const hueOf = (list: string, media?: MediaItem): string => (media?.type === 'image' ? 'var(--image)' : HUES[list]);
export const nameOf = (e: Entry): string => {
  const item = e.item as { name?: string; text?: string; mediaId?: string; kind?: string };
  return item.name || item.text || (item.mediaId && mediaOf(item.mediaId)?.name) || item.kind || 'Item';
};

// ---- moving -----------------------------------------------------------------------------------

export function startMove(e: React.PointerEvent, entry: Entry): void {
  const add = e.shiftKey || e.metaKey || e.ctrlKey;
  const already = store.get().selection.has(entry.id);
  const group = groupOf(doc(), entry.id);
  if (!already) select(group, add);
  else if (add) { select(group, true); return; }

  const base = doc();
  const ids = new Set(store.get().selection);
  const mine = entries(base).filter((x) => ids.has(x.id));
  const locked = mine.some((x) => isLocked(base, x.row));
  const grabbed = timeAt(e.clientX) - entry.start;
  const t0 = timeAt(e.clientX);
  const magnet = mode().magnet;
  const mains = mine.filter((x) => x.list === 'clips').sort((a, b) => a.start - b.start);
  const single = mine.length === 1 && isMediaList(entry.list) && mediaOf((entry.item as Clip).mediaId)?.type !== 'audio';
  let rowAt: ((y: number) => Target) | null = null;
  let points: number[] = [];
  /** With ⌥ the originals stay, and copies are moved. */
  const copies = ops.copiesOf(base, ids);
  const copied = new Set([...copies.values()].map((x) => x.id));
  let copy = false;

  trackPointer(e, {
    threshold: 4,
    cursor: 'grabbing',
    start: () => {
      if (locked) { toast('This track is locked.'); return; }
      rowAt = layout();
      points = snapPoints(base, ids);
      beginDrag();
      glide();
    },
    tick: edgeScroll,
    move: (m) => {
      if (!rowAt) return;
      const time = timeAt(m.x) - grabbed;
      const wanted = timeAt(m.x) - t0;
      const target = rowAt(m.y);
      const wide = (entry.end - entry.start) * store.get().zoom;
      const at = contentPoint(m.x, m.y);
      const ghost = { x: at.x - grabbed * store.get().zoom, y: at.y - 24, w: Math.min(wide, 260), h: 48, label: mine.length > 1 ? `${mine.length} items` : nameOf(entry), hue: hueOf(entry.list, mediaOf((entry.item as Clip).mediaId)), count: mine.length };
      if (wide > 260) ghost.x = at.x - 40;
      copy = m.alt && copies.size > 0;
      const marks = copy ? [...points, ...mine.flatMap((x) => [x.start, x.end])].sort((x, y) => x - y) : points;
      let guide: number | null = null;
      let floating = false;
      const change = (p: Project): Project => {
        const main = entry.list === 'clips';
        // Into or out of the main track.
        if (single && (main ? target !== 'main' && !isSound(target as Row) && target !== 'new-a' && target !== 'captions' : target === 'main')) {
          const near = snap([time, time + (entry.end - entry.start)], marks, m.mod);
          const start = onGrid(p, Math.max(0, time + (near?.by ?? 0)));
          if (target !== 'main' || !magnet) guide = near?.at ?? null;
          floating = target === 'main';
          return ops.changeRow(p, entry.id, target, target === 'main' && magnet ? Math.max(0, timeAt(m.x)) : start, mode(), copy ? copies.get(entry.id) : undefined);
        }
        const lanes = isUpper(entry.row) ? (target === 'new-v' ? highest(p) + 1 : isUpper(target as Row) ? Number(target.slice(1)) : target === 'main' ? 1 : entry.lane) - entry.lane
          : isSound(entry.row) ? entry.lane - (target === 'new-a' ? lowest(p) + 1 : isSound(target as Row) ? Number(target.slice(1)) : 1) : 0;
        if (mains.length > 0 && magnet) {
          floating = true;
          const middle = main ? timeAt(m.x) : (mains[0].start + mains[0].end) / 2 + wanted;
          return copy ? ops.dropCopies(p, copies, Math.max(0, middle), wanted, lanes, mode()) : ops.reorderMain(p, ids, Math.max(0, middle), mode());
        }
        const near = snap(mine.flatMap((x) => [x.start + wanted, x.end + wanted]), marks, m.mod);
        guide = near?.at ?? null;
        const by = onGrid(p, entry.start + wanted + (near?.by ?? 0)) - entry.start;
        if (copy) return ops.dropCopies(p, copies, 0, by, lanes, mode());
        const others = new Set(mine.filter((x) => x.list !== 'clips').map((x) => x.id));
        const moved = others.size > 0 ? ops.moveItems(p, others, by, lanes) : p;
        return mains.length > 0 ? ops.slideFree(moved, new Set(mains.map((x) => x.id)), by) : moved;
      };
      drag(change);
      const shown = copy ? copies.get(entry.id)?.id ?? entry.id : entry.id;
      ui.set({ lifted: copy ? copied : ids, ghost: floating ? ghost : null, guide, note: { x: m.x, y: m.y, text: formatTimecode(entryOf(doc(), shown)?.start ?? time, base.fps) } });
    },
    end: () => { if (rowAt) endDrag(copy ? 'Copy' : 'Move', copy ? copied : ids); settleUi(); },
    cancel: () => { cancelDrag(); settleUi(); },
    click: () => {
      // The first click takes the whole group, the next one a single item of it.
      if (already) select(group.length > 1 && store.get().selection.size !== group.length ? group : [entry.id]);
      const t = timeAt(e.clientX);
      const at = cursor.value;
      // The viewer shows what was clicked.
      if (!add && !player.state.get().playing && (at < entry.start - 1e-3 || at >= entry.end - 1e-3)) seek(t);
    },
  });
}

const highest = (p: Project): number => entries(p).reduce((top, e) => (isUpper(e.row) ? Math.max(top, e.lane) : top), 0);
const lowest = (p: Project): number => entries(p).reduce((top, e) => (isSound(e.row) ? Math.max(top, e.lane) : top), 0);

// ---- trimming -----------------------------------------------------------------------------------

export function startTrim(e: React.PointerEvent, entry: Entry, side: 'start' | 'end', click?: () => void): void {
  const base = doc();
  if (isLocked(base, entry.row)) { toast('This track is locked.'); return; }
  const chosen = () => { if (!store.get().selection.has(entry.id)) select([entry.id]); };
  if (!click) chosen();
  const edge = side === 'start' ? entry.start : entry.end;
  const grab = timeAt(e.clientX) - edge;
  const other = isMediaList(entry.list) ? ops.neighbour(base, entry.id, side === 'start' ? 'before' : 'after') : undefined;
  const points = snapPoints(base, new Set([entry.id]));
  // Whatever goes along with the end of a clip is no place to stop at.
  const still = side === 'end' && entry.list === 'clips' && mode().magnet ? snapPoints(base, new Set([entry.id, ...movedBy(base, ops.trim(base, entry.id, side, edge - frame(base), mode(), mediaOf))])) : points;
  let what = 'Trim';
  trackPointer(e, {
    threshold: click ? 3 : 1,
    cursor: 'ew-resize',
    start: () => { chosen(); beginDrag(); },
    click,
    tick: edgeScroll,
    move: (m) => {
      const rolling = !!other && (store.get().tool === 'trim' || m.alt);
      const magnet = mode().magnet && entry.list === 'clips';
      const wanted = timeAt(m.x) - grab;
      const near = snap([wanted], rolling ? points : still, m.mod);
      const time = onGrid(base, wanted + (near?.by ?? 0));
      what = rolling ? 'Roll the cut' : 'Trim';
      drag((p) => (rolling ? ops.roll(p, side === 'start' ? other.id : entry.id, side === 'start' ? entry.id : other.id, time - edge, mode(), mediaOf) : ops.trim(p, entry.id, side, time, mode(), mediaOf)));
      const now = entryOf(doc(), entry.id)!;
      const length = now.end - now.start;
      // The start is dragged, but everything to its right stays where it is on the screen.
      const lost = side === 'start' && magnet && !rolling ? entry.end - entry.start - length : 0;
      ui.set({
        guide: near?.at ?? null, lifted: new Set(),
        shift: lost ? { ids: new Set([entry.id, ...movedBy(base, doc())]), by: lost * store.get().zoom } : null,
        note: { x: m.x, y: m.y, text: `${length < entry.end - entry.start ? '−' : '+'}${formatTimecode(Math.abs(length - (entry.end - entry.start)), base.fps).slice(3)}  ·  ${formatTimecode(length, base.fps).slice(3)}` },
      });
      if (entry.list !== 'audio') look(side === 'start' ? now.start : Math.max(now.start, now.end - frame(base)));
    },
    end: () => { endDrag(what); settleUi(); look(null); },
    cancel: () => { cancelDrag(); settleUi(); look(null); },
  });
}

/** Other pictures of the same clip, or the clip moves between its neighbours. */
export function startSlip(e: React.PointerEvent, entry: Entry): void {
  if (!isMediaList(entry.list)) { startMove(e, entry); return; }
  const base = doc();
  if (isLocked(base, entry.row)) { toast('This track is locked.'); return; }
  select([entry.id]);
  const t0 = timeAt(e.clientX);
  let label = 'Slip';
  trackPointer(e, {
    cursor: 'ew-resize',
    start: beginDrag,
    move: (m) => {
      const by = onGrid(base, Math.abs(timeAt(m.x) - t0)) * Math.sign(timeAt(m.x) - t0);
      const sliding = m.alt && entry.list === 'clips';
      label = sliding ? 'Slide' : 'Slip';
      drag((p) => (sliding ? ops.slide(p, entry.id, by, mode(), mediaOf) : ops.slip(p, entry.id, by, mediaOf)));
      const now = entryOf(doc(), entry.id)!;
      const item = now.item as Clip;
      ui.set({ note: { x: m.x, y: m.y, text: sliding ? `Slide to ${formatTimecode(now.start, base.fps)}` : `From ${formatTimecode(item.in, base.fps).slice(3)}` } });
      look(now.start);
    },
    end: () => { endDrag(label); settleUi(); look(null); },
    cancel: () => { cancelDrag(); settleUi(); look(null); },
  });
}

// ---- fades, volume, transitions, keyframes ----------------------------------------------------------

export function startFade(e: React.PointerEvent, entry: Entry, side: 'fadeIn' | 'fadeOut'): void {
  const base = doc();
  if (isLocked(base, entry.row)) return;
  select([entry.id]);
  const first = (entry.item as Clip)[side] ?? 0;
  const length = entry.end - entry.start;
  const rest = (entry.item as Clip)[side === 'fadeIn' ? 'fadeOut' : 'fadeIn'] ?? 0;
  trackPointer(e, {
    threshold: 1,
    cursor: 'ew-resize',
    start: beginDrag,
    move: (m) => {
      const by = ((side === 'fadeIn' ? 1 : -1) * m.dx) / store.get().zoom;
      const value = clamp(Math.round((first + by) * 100) / 100, 0, Math.max(0, length - rest));
      drag((p) => patchItem(p, entry.id, { [side]: value }));
      ui.set({ note: { x: m.x, y: m.y, text: `Fade ${side === 'fadeIn' ? 'in' : 'out'} ${value.toFixed(2)} s` } });
    },
    end: () => { endDrag('Fade'); settleUi(); },
    cancel: () => { cancelDrag(); settleUi(); },
  });
}

export const decibels = (v: number): string => (v <= 0.001 ? '−∞ dB' : `${v >= 1 ? '+' : '−'}${Math.abs(20 * Math.log10(v)).toFixed(1)} dB`);

export function startVolume(e: React.PointerEvent, entry: Entry, height: number): void {
  const base = doc();
  if (isLocked(base, entry.row)) return;
  if (!store.get().selection.has(entry.id)) select([entry.id]);
  const first = (entry.item as Clip).volume;
  trackPointer(e, {
    threshold: 3,
    cursor: 'ns-resize',
    // The line lies where clips are often grabbed, so moving sideways means the clip.
    yield: (m) => { if (Math.abs(m.dx) <= Math.abs(m.dy)) return false; startMove(e, entry); return true; },
    start: beginDrag,
    move: (m) => {
      let value = clamp(first - (m.dy / height) * 2 * (m.shift ? 0.25 : 1), 0, 2);
      if (Math.abs(value - 1) < 0.03) value = 1;
      value = Math.round(value * 100) / 100;
      drag((p) => patchItem(p, entry.id, { volume: value }));
      ui.set({ note: { x: m.x, y: m.y, text: `${Math.round(value * 100)} %  ·  ${decibels(value)}` } });
    },
    end: () => { endDrag('Volume'); settleUi(); },
    cancel: () => { cancelDrag(); settleUi(); },
  });
}

export function startTransition(e: React.PointerEvent, id: string, side: -1 | 1): void {
  const base = doc();
  const first = (entryOf(base, id)?.item as Clip | undefined)?.transition;
  if (!first) return;
  selectCut(id);
  trackPointer(e, {
    threshold: 1,
    cursor: 'ew-resize',
    start: beginDrag,
    move: (m) => {
      const duration = clamp(Math.round((first.duration + (side * m.dx * 2) / store.get().zoom) * 20) / 20, 0.1, 5);
      drag((p) => ops.setTransition(p, new Set([id]), { ...first, duration }));
      ui.set({ note: { x: m.x, y: m.y, text: `${duration.toFixed(2)} s` } });
    },
    end: () => { endDrag('Transition length'); settleUi(); },
    cancel: () => { cancelDrag(); settleUi(); },
  });
}

export function startKey(e: React.PointerEvent, entry: Entry, t: number): void {
  const base = doc();
  trackPointer(e, {
    threshold: 2,
    cursor: 'ew-resize',
    start: beginDrag,
    move: (m) => {
      const to = clamp(onGrid(base, t + m.dx / store.get().zoom), 0, entry.end - entry.start);
      drag((p) => patchItem(p, entry.id, {
        keys: Object.fromEntries(Object.entries((entry.item as Clip).keys ?? {}).map(([prop, list]) => {
          const mine = list.some((k) => Math.abs(k.t - t) < 1e-3);
          if (!mine) return [prop, list];
          return [prop, list.filter((k) => Math.abs(k.t - t) < 1e-3 || Math.abs(k.t - to) > 1e-3).map((k) => (Math.abs(k.t - t) < 1e-3 ? { ...k, t: to } : k)).sort((a, b) => a.t - b.t)];
        })),
      }));
      look(entry.start + to);
      ui.set({ note: { x: m.x, y: m.y, text: formatTimecode(entry.start + to, base.fps) } });
    },
    end: () => { endDrag('Move keyframe'); settleUi(); look(null); },
    cancel: () => { cancelDrag(); settleUi(); look(null); },
    click: () => { select([entry.id]); seek(entry.start + t + 1e-4); },
  });
}

// ---- empty space, ruler, hand ----------------------------------------------------------------------------

/** Drags a frame around several items, or moves the playhead with a click. */
export function startMarquee(e: React.PointerEvent): void {
  const add = e.shiftKey || e.metaKey || e.ctrlKey;
  const before = add ? [...store.get().selection] : [];
  const from = contentPoint(e.clientX, e.clientY);
  trackPointer(e, {
    threshold: 4,
    tick: edgeScroll,
    move: (m) => {
      const to = contentPoint(m.x, m.y);
      const box = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) };
      ui.set({ marquee: box });
      const { zoom } = store.get();
      const t0 = (box.x - HEADER - LEAD_IN) / zoom;
      const t1 = (box.x + box.w - HEADER - LEAD_IN) / zoom;
      const root = view.scroller!;
      const top = root.getBoundingClientRect().top - root.scrollTop;
      const rows = new Set([...root.querySelectorAll<HTMLElement>('[data-row]')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.bottom - top > box.y && r.top - top < box.y + box.h;
      }).map((el) => el.dataset.row));
      const hit = entries(doc()).filter((x) => rows.has(x.row) && x.end > t0 && x.start < t1).map((x) => x.id);
      select([...new Set([...before, ...hit])]);
    },
    end: () => ui.set({ marquee: null }),
    cancel: () => ui.set({ marquee: null }),
    click: (m) => {
      if (!add) { select([]); store.set({ typing: null }); }
      seek(timeAt(m.x));
    },
  });
}

export function startScrub(e: React.PointerEvent): void {
  const playing = player.state.get().playing;
  if (playing) player.pause();
  const points = snapPoints(doc(), new Set()).filter((t) => t !== cursor.value);
  const go = (x: number, free: boolean, peek: boolean) => {
    const t = Math.min(projectLength(), timeAt(x));
    const near = free ? null : snap([t], points, false);
    seek(near ? near.at + 1e-4 : t, peek);
  };
  go(e.clientX, true, false);
  trackPointer(e, {
    threshold: 1,
    tick: (m) => edgeScroll({ x: m.x, y: -1 }),
    move: (m) => go(m.x, !m.shift, true),
    end: () => { if (playing) void player.play(); },
    click: () => { if (playing) void player.play(); },
  });
}

export function startPan(e: React.PointerEvent): void {
  const el = view.scroller!;
  const from = { x: el.scrollLeft, y: el.scrollTop };
  trackPointer(e, { threshold: 1, cursor: 'grabbing', move: (m) => { el.scrollLeft = from.x - m.dx; el.scrollTop = from.y - m.dy; } });
}

export function onWheel(e: WheelEvent): void {
  const el = view.scroller!;
  if (e.ctrlKey || e.metaKey || e.altKey) {
    e.preventDefault();
    const by = e.deltaY || e.deltaX;
    zoomBy(Math.exp(-clamp(by, -60, 60) * (e.ctrlKey && !e.metaKey && Math.abs(by) < 30 ? 0.012 : 0.006)), e.clientX);
    return;
  }
  // A plain mouse wheel moves through time when there is nothing to scroll up or down.
  if (e.deltaX === 0 && !e.shiftKey && el.scrollHeight <= el.clientHeight + 1) {
    e.preventDefault();
    el.scrollLeft += e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
  }
}

// ---- blade ----------------------------------------------------------------------------------------------------

export function bladeAt(clientX: number, entry: Entry): void {
  const fps = exactFps(doc().fps);
  const t = Math.round(timeAt(clientX) * fps) / fps;
  const near = snap([t], [cursor.value], false);
  ui.set({ blade: { time: near ? near.at : t, id: entry.id }, guide: near ? near.at : null });
}
export function cutHere(entry: Entry, all: boolean): void {
  const { blade } = ui.get();
  if (!blade || blade.id !== entry.id) return;
  splitAt(blade.time, all ? new Set(entries(doc()).map((x) => x.id)) : new Set([entry.id]));
}

// ---- things from the library or from outside ------------------------------------------------------------------------

export interface Incoming {
  /** Makes the project as it would be with the new things at this place. */
  put: (p: Project, place: { row: Target; time: number; pointer: number }) => ops.Added;
  label: string;
  length: number;
  /** Cannot be dropped here. */
  allowed?: (row: Target) => boolean;
}

/** Follows something that comes in from the library. Returns what to do on every step. */
export function incoming(what: Incoming): { move: (m: Move) => boolean; drop: () => string[]; leave: () => void } {
  let rowAt: ((y: number) => Target) | null = null;
  let base = doc();
  let points: number[] = [];
  let ids: string[] = [];
  const over = (m: Move): boolean => {
    const el = view.scroller;
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return m.x > r.left + HEADER - 30 && m.x < r.right && m.y > r.top && m.y < r.bottom;
  };
  const leave = () => {
    if (!rowAt) return;
    rowAt = null;
    ids = [];
    cancelDrag();
    settleUi();
  };
  return {
    move: (m) => {
      if (!over(m)) { leave(); return false; }
      if (!rowAt) {
        base = doc();
        rowAt = layout();
        points = snapPoints(base, new Set());
        beginDrag();
        glide();
      }
      edgeScroll(m);
      const row = rowAt(m.y);
      if (what.allowed && !what.allowed(row)) { drag(() => base); ui.set({ target: null, guide: null, lifted: new Set() }); ids = []; return false; }
      const raw = timeAt(m.x);
      const free = row !== 'main' || !mode().magnet;
      const near = free ? snap([raw, raw + what.length], points, m.mod) : null;
      const time = Math.max(0, raw + (near?.by ?? 0));
      drag((p) => { const r = what.put(p, { row, time, pointer: raw }); ids = r.ids; return r.project; });
      ui.set({ target: row, guide: near?.at ?? null, lifted: new Set(ids), note: { x: m.x, y: m.y, text: formatTimecode(entryOf(doc(), ids[0])?.start ?? time, base.fps) } });
      return true;
    },
    drop: () => {
      if (!rowAt) return [];
      rowAt = null;
      endDrag(what.label, ids);
      settleUi();
      announceFormat(base);
      return ids;
    },
    leave,
  };
}

/** What is dragged in is made anew with every step. It keeps the names it got first, so the screen does not flicker. */
export function sameNames(put: Incoming['put']): Incoming['put'] {
  const names: string[] = [];
  const groups: string[] = [];
  return (p, place) => {
    const made = put(p, place);
    made.ids.forEach((id, i) => { names[i] ??= id; });
    const name = new Map(made.ids.map((id, i) => [id, names[i]]));
    const used = [...new Set(made.ids.map((id) => (entryOf(made.project, id)?.item as Clip | undefined)?.group).filter((g) => g !== undefined))];
    used.forEach((g, i) => { groups[i] ??= g; });
    return {
      ids: made.ids.map((id) => name.get(id)!),
      project: mapItems(made.project, new Set(made.ids), (e) => { const { group } = e.item as Clip; return { ...e.item, id: name.get(e.id)!, ...(group ? { group: groups[used.indexOf(group)] } : {}) } as Item; }),
    };
  };
}

export const mediaIncoming = (items: readonly MediaItem[], parts?: ReadonlyMap<string, { in: number; out: number }>): Incoming => {
  const sound = items.every((m) => m.type === 'audio');
  return {
    label: items.length === 1 ? `Add ${items[0].name}` : `Add ${items.length} files`,
    length: items.reduce((sum, m) => { const part = parts?.get(m.id); return sum + (part ? part.out - part.in : m.duration ?? ops.STILL_LENGTH); }, 0),
    allowed: (row) => row !== 'captions',
    put: sameNames((p, place) => {
      const row: Target = sound ? (isSound(place.row as Row) ? place.row : 'new-a') : place.row === 'new-a' || isSound(place.row as Row) ? 'main' : place.row;
      return placeMedia(p, items, { row, time: place.time }, parts);
    }),
  };
};

export const lengthOf = (items: readonly Clip[]): number => items.reduce((sum, c) => sum + clipLength(c), 0);
