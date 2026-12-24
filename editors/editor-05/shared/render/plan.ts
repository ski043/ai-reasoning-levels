import type { Adjustment, Clip, Cue, MediaItem, Shape, Title } from '../model/types.ts';
import { sourceFrame } from '../timeline/clip.ts';
import { clipAtFrame, transitionAtFrame, type CompiledProject, type PlacedClip, type PlacedItem } from '../timeline/compile.ts';
import { clipBox, coversPicture, fadeGain } from './geometry.ts';

/**
 * What one picture is made of, from bottom to top. The plan also tells which
 * source pictures are needed, so they can be fetched before drawing starts.
 */

export interface Shot {
  clip: PlacedClip;
  /** Seconds since the clip's start. Outside its length while it is in a transition. */
  local: number;
  /** Picture number in the source's frame grid. */
  frame: number;
}

export type Layer =
  | { kind: 'shot'; main: boolean; shot: Shot }
  | { kind: 'transition'; main: boolean; type: string; progress: number; from: Shot | null; into: Shot }
  | { kind: 'title'; placed: PlacedItem<Title>; local: number }
  | { kind: 'shape'; placed: PlacedItem<Shape>; local: number }
  | { kind: 'adjust'; placed: PlacedItem<Adjustment>; local: number };

export interface FramePlan {
  frame: number;
  time: number;
  layers: Layer[];
  cue: { placed: PlacedItem<Cue>; local: number } | null;
}

export const gridFps = (media: MediaItem): number => (media.details?.fpsNum && media.details.fpsDen ? media.details.fpsNum / media.details.fpsDen : 30);

export function shotAt(clip: PlacedClip, time: number): Shot {
  const local = time - clip.start;
  const { media } = clip;
  if (media.type === 'image') return { clip, local, frame: 0 };
  const fps = gridFps(media);
  const frames = media.details?.frames ?? Math.max(1, Math.round((media.duration ?? 0) * fps));
  return { clip, local, frame: sourceFrame(clip.item, local, fps, frames) };
}

/** Whether nothing below this clip can be seen. */
function hidesBelow(shot: Shot, width: number, height: number): boolean {
  const { item, media, length } = shot.clip;
  if (media.details?.alpha || item.chroma || item.mask || item.radius || (item.blend && item.blend !== 'normal') || item.anim || item.follow) return false;
  if (item.keys && Object.keys(item.keys).some((k) => k === 'opacity' || k === 'rotation')) return false;
  if ((item.opacity ?? 1) < 1 || fadeGain(shot.local, length, item.fadeIn, item.fadeOut) < 1) return false;
  return coversPicture(clipBox(item as Clip, media, width, height, shot.local), width, height);
}

export function planFrame(c: CompiledProject, frame: number): FramePlan {
  const time = frame / c.fps;
  const { width, height } = c.project;
  const layers: Layer[] = [];

  const track = (clips: PlacedClip[], main: boolean): boolean => {
    const running = transitionAtFrame(clips, frame);
    if (running) {
      const { window, into } = running;
      layers.push({
        kind: 'transition', main, type: window.type,
        progress: Math.min(1, Math.max(0, (frame + 0.5 - window.f0) / (window.f1 - window.f0))),
        from: window.from ? shotAt(window.from, time) : null,
        into: shotAt(into, time),
      });
      return false;
    }
    const clip = clipAtFrame(clips, frame);
    if (!clip) return false;
    const shot = shotAt(clip, time);
    const hides = !main && hidesBelow(shot, width, height);
    if (hides) layers.length = 0;
    layers.push({ kind: 'shot', main, shot });
    return hides;
  };

  if (c.mainVisible) track(c.main, true);
  for (const layer of c.upper) {
    if (layer.kind === 'clips') {
      track(layer.clips, false);
      continue;
    }
    const { placed } = layer;
    if (frame < placed.f0 || frame >= placed.f1) continue;
    const local = Math.max(0, time - placed.start);
    if (layer.kind === 'title') layers.push({ kind: 'title', placed: layer.placed, local });
    else if (layer.kind === 'shape') layers.push({ kind: 'shape', placed: layer.placed, local });
    else layers.push({ kind: 'adjust', placed: layer.placed, local });
  }

  let cue: FramePlan['cue'] = null;
  for (const placed of c.cues) {
    if (placed.f0 > frame) break;
    if (frame < placed.f1) cue = { placed, local: Math.max(0, time - placed.start) };
  }
  return { frame, time, layers, cue };
}

/** Every source picture the plan shows. */
export function shotsOf(plan: FramePlan): Shot[] {
  const shots: Shot[] = [];
  for (const layer of plan.layers) {
    if (layer.kind === 'shot') shots.push(layer.shot);
    else if (layer.kind === 'transition') {
      if (layer.from) shots.push(layer.from);
      shots.push(layer.into);
    }
  }
  return shots;
}
