// Finds out which source frames a stretch of the timeline needs, and how few decoders can deliver them.
import { pictureSize } from '@shared/render/index';
import { frameRequests, rateValue, type FrameRequest, type Scene } from '@shared/timing';
import type { VideoInfo } from '../ffmpeg';
import { itemOf, type Loaded, type Size } from './loaded';
import { sourceFrame } from './shortcuts';

/** Work for one decoder. */
export interface Need {
  mediaId: string;
  /** The items that are fed by it, never two at the same time. */
  keys: string[];
  size: Size;
  /** First and last output frame. */
  first: number; last: number;
  /** Source frame for each output frame, or the two neighbours that are mixed for it. */
  frames: Map<number, number[]>;
}

/** All pictures a decoder has to deliver, in order and without repeats. */
export function framesOf(need: Pick<Need, 'frames'>): number[] {
  const out: number[] = [];
  // Where pictures are mixed, the first one often is the second one of the frame before.
  for (const k of [...need.frames.values()].flat()) if (k !== out.at(-1) && k !== out.at(-2)) out.push(k);
  return out;
}

/** Starting a decoder takes about as long as decoding this many pictures. */
const START_COST = 40;

/** In the order in which the pictures are needed. */
export function needsOf(p: Loaded, scenes: Scene[]): Need[] {
  const open = new Map<string, Need>();
  for (const scene of scenes) {
    for (const req of frameRequests(scene, p.media)) if (req.type === 'video') add(p, open, req, scene.frame);
  }
  const needs: Need[] = [];
  for (const next of open.values()) {
    const before = needs.findLast((n) => canGoOn(n, next, p.scenario.media[next.mediaId].source.video!));
    if (before) join(before, next); else needs.push(next);
  }
  return needs;
}

function add(p: Loaded, open: Map<string, Need>, req: FrameRequest, n: number): void {
  let need = open.get(req.key);
  if (!need) {
    need = { mediaId: req.mediaId, keys: [req.key], size: pictureSize(p.cp, itemOf(p, req.itemId), p.scenario, p.media)!, first: n, last: n, frames: new Map() };
    open.set(req.key, need);
  }
  const k = sourceFrame(req.sourceTime, p.scenario.media[req.mediaId].item), pair = need.frames.get(n);
  if (pair) pair.push(k); else need.frames.set(n, [k]);
  need.last = n;
}

function join(a: Need, b: Need): void {
  a.keys.push(...b.keys);
  a.last = b.last;
  for (const [n, k] of b.frames) a.frames.set(n, k);
}

/**
 * Somebody who cuts pauses out of a recording gets hundreds of clips that follow each other in the same file. Decoding
 * what lies between two of them is often less work than starting again at the keyframe before the second one.
 */
function canGoOn(before: Need, next: Need, video: Pick<VideoInfo, 'fps' | 'keyframes'>): boolean {
  if (before.mediaId !== next.mediaId || before.size.width !== next.size.width || before.size.height !== next.size.height || before.last >= next.first) return false;
  const [end] = before.frames.get(before.last)!, [start] = next.frames.get(next.first)!;
  if (start < end || before.frames.get(before.first)![0] > end || start > next.frames.get(next.last)![0]) return false;
  const rate = rateValue(video.fps), key = video.keyframes.findLast((t) => Math.round(t * rate) <= start) ?? 0;
  return key * rate - end <= START_COST;
}
