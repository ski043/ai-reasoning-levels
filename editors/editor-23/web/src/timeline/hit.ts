// What is under the pointer.
import { clipDuration, keyframeValue, resolveTransitions } from '../../../shared/timeline.ts';
import type { Clip, MediaItem, ProjectData } from '../../../shared/types.ts';
import { fadeTargets } from '../state/ops.ts';
import { itemOf, keyTimes } from './draw.ts';
import { RULER_H, boxRect, clipAreas, contentY, fadeHandle, rowY, timeX, transitionButton, transitionSize, volumeY, xTime } from './geometry.ts';
import type { View } from './geometry.ts';
import { rowAt } from './layout.ts';
import type { Box, Layout, Row } from './layout.ts';

export type ItemPart = 'body' | 'trim-start' | 'trim-end' | 'fade-in' | 'fade-out' | 'volume' | 'volume-key' | 'keyframe';

export type Hit =
  | { type: 'ruler'; time: number }
  | { type: 'range'; which: 'in' | 'out' }
  | { type: 'marker'; id: string }
  | { type: 'transition'; clipId: string; part: 'button' | 'edge' }
  | { type: 'add-transition'; clipId: string }
  | { type: 'item'; box: Box; part: ItemPart; key?: number }
  | { type: 'empty'; row: Row | null; time: number };

export interface HitContext {
  view: View;
  layout: Layout;
  project: ProjectData;
  media: Record<string, MediaItem>;
  selection: ReadonlySet<string>;
  hoverId: string | undefined;
  inPoint: number | null;
  outPoint: number | null;
}

const timedKind = (box: Box) => box.kind === 'clip' || box.kind === 'overlay' || box.kind === 'audio';

export function hitTest(ctx: HitContext, x: number, y: number): Hit {
  const { view, layout, project } = ctx;
  const time = Math.max(0, xTime(view, x));
  if (y < RULER_H) {
    for (const m of project.markers ?? []) if (Math.abs(x - timeX(view, m.t)) <= 6 && y > RULER_H - 15) return { type: 'marker', id: m.id };
    if (ctx.outPoint !== null && Math.abs(x - timeX(view, ctx.outPoint)) <= 5) return { type: 'range', which: 'out' };
    if (ctx.inPoint !== null && Math.abs(x - timeX(view, ctx.inPoint)) <= 5) return { type: 'range', which: 'in' };
    return { type: 'ruler', time };
  }
  const cy = contentY(view, y);
  const row = rowAt(layout, cy);
  if (!row) return { type: 'empty', row: null, time };
  const locked = !!project.tracks?.[row.key]?.locked;

  if (row.type === 'main') {
    const found = transitionHit(ctx, row, x, y, locked);
    if (found) return found;
  }

  const boxes = layout.boxes.filter((b) => b.row === row);
  let best: { hit: Hit; score: number } | null = null;
  const offer = (hit: Hit, score: number) => {
    if (!best || score > best.score) best = { hit, score };
  };
  for (const box of boxes) {
    const r = boxRect(view, box);
    if (x < r.x - 6 || x > r.x + r.w + 6) continue;
    const inside = x >= r.x && x < r.x + r.w;
    const picked = ctx.selection.has(box.id);
    const hot = picked || ctx.hoverId === box.id;
    const rank = picked ? 0.5 : 0;
    if (locked) {
      if (inside) offer({ type: 'item', box, part: 'body' }, 1);
      continue;
    }
    const item = itemOf(project, box) as Clip | undefined;
    if (!item) continue;
    const timed = timedKind(box);
    const ry = rowY(view, row);
    if (timed && hot && r.w > 34) {
      for (const edge of ['in', 'out'] as const) {
        if (fadeTargets(project, [box.id], edge)[0] !== box.id) continue;
        const h = fadeHandle(r, edge, edge === 'in' ? item.fadeIn : item.fadeOut, view.zoom);
        if (Math.abs(x - h.x) <= 7 && Math.abs(y - h.y) <= 8) offer({ type: 'item', box, part: edge === 'in' ? 'fade-in' : 'fade-out' }, 6 + rank);
      }
    }
    if (inside && y >= ry + row.h - 12) {
      for (const t of keyTimes(item)) {
        if (Math.abs(x - (r.x + t * view.zoom)) <= 6) offer({ type: 'item', box, part: 'keyframe', key: t }, 5 + rank);
      }
    }
    // edges: a little outside, and inside as long as room for the body remains
    const inner = Math.max(3, Math.min(8, r.w / 4));
    const dStart = x - r.x, dEnd = r.x + r.w - x;
    if (dStart >= -5 && dStart <= inner) offer({ type: 'item', box, part: 'trim-start' }, (dStart >= 0 ? 4 : 3) + rank);
    if (dEnd >= -5 && dEnd <= inner) offer({ type: 'item', box, part: 'trim-end' }, (dEnd >= 0 ? 4 : 3) + rank);
    if (timed && inside && !item.muted && (item.soundFrom || (ctx.media[item.mediaId]?.hasAudio && ctx.media[item.mediaId]?.type !== 'image'))) {
      const area = clipAreas(r, row.type, true).wave!;
      const length = clipDuration(item);
      const kfs = item.keyframes?.volume;
      if (kfs?.length && hot) {
        for (let i = 0; i < kfs.length; i++) {
          if (kfs[i].t < -1e-3 || kfs[i].t > length + 1e-3) continue;
          if (Math.abs(x - (r.x + kfs[i].t * view.zoom)) <= 6 && Math.abs(y - volumeY(area, kfs[i].v)) <= 6) offer({ type: 'item', box, part: 'volume-key', key: i }, 5.2 + rank);
        }
      }
      const vy = volumeY(area, keyframeValue(kfs, (x - r.x) / view.zoom, item.volume));
      if (dStart > inner && dEnd > inner && Math.abs(y - vy) <= (hot ? 4 : 3)) offer({ type: 'item', box, part: 'volume' }, 2.5 + rank);
    }
    if (inside) offer({ type: 'item', box, part: 'body' }, 2 + rank);
  }
  if (best) return (best as { hit: Hit }).hit;
  return { type: 'empty', row, time };
}

function transitionHit(ctx: HitContext, row: Row, x: number, y: number, locked: boolean): Hit | null {
  const { view, project } = ctx;
  if (locked) return null;
  const withTransition = new Set<string>();
  for (const tr of resolveTransitions(project.clips)) {
    withTransition.add(tr.b.id);
    const b = transitionButton(view, tr.at, row, transitionSize(view, clipDuration(tr.a), clipDuration(tr.b)));
    if (x >= b.x - 1 && x <= b.x + b.w + 1 && y >= b.y - 1 && y <= b.y + b.h + 1) return { type: 'transition', clipId: tr.b.id, part: 'button' };
    const half = (tr.duration / 2) * view.zoom;
    if (half > 14 && (Math.abs(x - (timeX(view, tr.at) - half)) <= 4 || Math.abs(x - (timeX(view, tr.at) + half)) <= 4)) {
      return { type: 'transition', clipId: tr.b.id, part: 'edge' };
    }
  }
  // the "+" on a plain cut, unless one of its clips is selected (then its handles win)
  const sorted = [...project.clips].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1], b = sorted[i];
    if (withTransition.has(b.id) || Math.abs(a.start + clipDuration(a) - b.start) > 0.02) continue;
    if (ctx.selection.has(a.id) || ctx.selection.has(b.id)) continue;
    if (clipDuration(a) * view.zoom < 28 || clipDuration(b) * view.zoom < 28) continue;
    const c = transitionButton(view, b.start, row);
    if (Math.hypot(x - (c.x + 9), y - (c.y + 9)) <= 9) return { type: 'add-transition', clipId: b.id };
  }
  return null;
}
