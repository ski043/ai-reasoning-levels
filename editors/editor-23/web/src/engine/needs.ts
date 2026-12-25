// Which source pictures are needed: for the plan being drawn, and shortly after it, so
// that the next clip is decoded before its cut.
import type { FramePlan, Layer } from '../../../shared/plan.ts';
import { clipEnd, resolveTransitions, sourceFrameIndex, sourceTime, speedOf } from '../../../shared/timeline.ts';
import type { Clip, MediaItem, ProjectData } from '../../../shared/types.ts';

export interface Need {
  /** the timeline item: items never share a decoding cursor */
  key: string;
  mediaId: string;
  mediaType: 'video' | 'image';
  /** frame on the media's conform grid */
  frame: number;
  /** position in the source file, seconds */
  time: number;
  /** clip speed */
  speed: number;
}

export function itemSpeeds(p: ProjectData): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of p.clips) out.set(c.id, speedOf(c));
  for (const c of p.overlays ?? []) out.set(c.id, speedOf(c));
  return out;
}

export function planNeeds(plan: FramePlan, speeds: Map<string, number>): Need[] {
  const out = new Map<string, Need>();
  const add = (layers: Layer[]) => {
    for (const l of layers) {
      if (l.kind !== 'media' || l.mediaType === 'audio' || out.has(l.itemId)) continue;
      out.set(l.itemId, {
        key: l.itemId, mediaId: l.mediaId, mediaType: l.mediaType,
        frame: l.frameIndex, time: l.sourceTime, speed: speeds.get(l.itemId) ?? 1,
      });
    }
  };
  add(plan.base.layers);
  if (plan.transition) add(plan.transition.to.layers);
  add(plan.layers);
  return [...out.values()];
}

/**
 * Pictures that come into view within `horizon` timeline seconds after `t` (before it
 * when playing backwards), soonest first.
 */
export function upcomingNeeds(p: ProjectData, media: Record<string, MediaItem>, t: number, horizon: number, reverse: boolean): Need[] {
  const found: { at: number; need: Need }[] = [];
  const add = (clip: Clip, visibleStart: number, visibleEnd: number) => {
    const enters = reverse ? visibleEnd : visibleStart;
    if (reverse ? !(enters < t && enters >= t - horizon) : !(enters > t && enters <= t + horizon)) return;
    const m = media[clip.mediaId];
    if (!m || m.type === 'audio') return;
    // the first output frame on which it is visible, seen from the direction of play
    const n = reverse ? Math.ceil(visibleEnd * p.fps - 1e-4) - 1 : Math.ceil(visibleStart * p.fps - 1e-4);
    const st = sourceTime(clip, n / p.fps);
    found.push({
      at: Math.abs(enters - t),
      need: {
        key: clip.id, mediaId: clip.mediaId, mediaType: m.type,
        frame: sourceFrameIndex(m, st), time: Math.max(0, st), speed: speedOf(clip),
      },
    });
  };
  if (!p.tracks?.main?.hidden) {
    const early = new Map<string, number>(), late = new Map<string, number>();
    for (const tr of resolveTransitions(p.clips)) {
      early.set(tr.b.id, tr.duration / 2);
      late.set(tr.a.id, tr.duration / 2);
    }
    for (const c of p.clips) add(c, c.start - (early.get(c.id) ?? 0), clipEnd(c) + (late.get(c.id) ?? 0));
  }
  for (const c of p.overlays ?? []) {
    if (!p.tracks?.[`overlay-${c.track}`]?.hidden) add(c, c.start, clipEnd(c));
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.need);
}
