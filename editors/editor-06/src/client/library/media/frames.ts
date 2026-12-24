// Files counted in whole frames, so that a part of a file begins and ends exactly where people saw it.
import { frameToTime, rateValue, sourceFrameIndex, timeToFrame } from '@shared/timing';
import type { MediaItem } from '@shared/types';
import { getProject } from '../../state/store';
import { formatPosition } from '../../ui';

type Moving = Pick<MediaItem, 'type' | 'fps' | 'duration'>;

/** Sounds have no frames of their own; they are counted like the video they are for. */
export const rateOf = (m: Moving): number => (m.type === 'video' ? m.fps : null) ?? getProject()?.fps ?? 30;
export const frameCount = (m: Moving): number => Math.max(1, timeToFrame(m.duration ?? 0, rateOf(m)));
/** The frame that is on screen at second `t`. */
export const frameAt = (m: Moving, t: number): number => Math.min(frameCount(m) - 1, sourceFrameIndex(t, rateOf(m)));
/** Where frame `f` begins, and with that where the one before it ends. */
export const startOf = (m: Moving, f: number): number => Math.min(m.duration ?? 0, frameToTime(f, rateOf(m)));
/** A moment inside of frame `f`. Players that are sent to the very edge of a frame may show the one before it. */
export const insideOf = (m: Moving, f: number): number => (f + 0.5) / rateValue(rateOf(m));

/** "0:07 12f" */
export const frameText = formatPosition;
