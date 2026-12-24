// What the engine needs to know about a video to find its preview frames.
import { gopFrames, mediaFrames, segmentFrames } from '@shared/segments';
import { sourceFrameIndex } from '@shared/timing';
import type { MediaItem } from '@shared/types';

export interface VideoInfo {
  id: string;
  previewFps: number;
  /** Number of the last frame. */
  last: number;
  perSegment: number;
  gop: number;
  /** The preview pictures are twice as high, with the transparency below the colours. */
  stacked: boolean;
}

const known = new WeakMap<MediaItem, VideoInfo>();

/** null for anything without preview frames. */
export function videoInfo(m: MediaItem): VideoInfo | null {
  if (m.type !== 'video' || !m.previewFps || m.duration == null) return null;
  let info = known.get(m);
  if (!info) {
    const { previewFps } = m;
    info = { id: m.id, previewFps, last: mediaFrames(m.duration, previewFps) - 1, perSegment: segmentFrames(previewFps), gop: gopFrames(previewFps), stacked: m.alpha };
    known.set(m, info);
  }
  return info;
}

/** The frame a decoder has to start at to reach `frame`. */
export const keyFrameBefore = (v: VideoInfo, frame: number): number => frame - ((frame % v.perSegment) % v.gop);

/** The preview frame at a source time. `coarse`: the key frame before it, which costs far less to decode. */
export function previewFrame(v: VideoInfo, sourceTime: number, coarse = false): number {
  const frame = Math.min(v.last, sourceFrameIndex(sourceTime, v.previewFps));
  return coarse ? keyFrameBefore(v, frame) : frame;
}

export const segmentOf = (v: VideoInfo, frame: number): number => Math.floor(frame / v.perSegment);
