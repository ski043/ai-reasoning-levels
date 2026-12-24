import type { Clip, Project } from '../../../shared/model/types.ts';
import { clipLength } from '../../../shared/timeline/clip.ts';
import { round } from '../lib/util.ts';
import { alongWithClips } from './format.ts';
import { frame, mapItems, type MediaOf } from './model.ts';

/**
 * Jump cuts: a pause was cut out, and the person in the picture jumps a little. If every second
 * part is a little closer, it looks like a change of the camera instead.
 */

/** Less than this looks like a mistake, much more loses the surroundings. */
const CLOSER = 1.15;
/** About where the eyes of a person are, from the top. They stay where they are. */
const EYES = 0.38;

const sizeOf = (c: Clip): number => c.scale ?? 1;

/** Whether two clips are parts of one shot, with something missing in between. */
function isJump(p: Project, a: Clip, b: Clip, media: MediaOf): boolean {
  if (a.mediaId !== b.mediaId || b.transition || media(a.mediaId)?.type !== 'video') return false;
  if (Math.abs(a.start + clipLength(a) - b.start) > frame(p) * 0.75) return false;
  return Math.abs((a.reverse ? a.in : a.out) - (b.reverse ? b.out : b.in)) > frame(p) * 1.5;
}

const closer = (c: Clip): Clip => {
  const { x = 0.5, y = 0.5 } = c;
  return { ...c, scale: round(sizeOf(c) * CLOSER, 4), x: round(x + (x - 0.5) * (CLOSER - 1), 4), y: round(y + (y - EYES) * (CLOSER - 1), 4) };
};

/** Makes every second part of a shot larger. Parts that differ already stay as they are. With `ids`, only cuts between these count. */
export function softenJumps(p: Project, media: MediaOf, ids?: ReadonlySet<string>): { project: Project; jumps: number; changed: number } {
  const clips = [...p.clips].sort((a, b) => a.start - b.start);
  const next = new Map<string, Clip>();
  let jumps = 0;
  for (let i = 1; i < clips.length; i++) {
    const [before, c] = [next.get(clips[i - 1].id) ?? clips[i - 1], clips[i]];
    if ((ids && !(ids.has(before.id) && ids.has(c.id))) || !isJump(p, before, c, media)) continue;
    jumps++;
    if (before.keys?.scale || c.keys?.scale || Math.abs(sizeOf(c) / sizeOf(before) - 1) > 0.02) continue;
    next.set(c.id, closer(c));
  }
  return { project: alongWithClips(p, mapItems(p, new Set(next.keys()), (e) => next.get(e.id)!), media), jumps, changed: next.size };
}

/** Whether there is a jump at one of the ends of a clip. */
export function hasJump(p: Project, id: string, media: MediaOf): boolean {
  const clips = [...p.clips].sort((a, b) => a.start - b.start);
  const i = clips.findIndex((c) => c.id === id);
  return i >= 0 && ((i > 0 && isJump(p, clips[i - 1], clips[i], media)) || (i + 1 < clips.length && isJump(p, clips[i], clips[i + 1], media)));
}
