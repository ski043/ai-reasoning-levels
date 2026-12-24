import type { Clip, MediaItem, Take } from '../model/types.ts';
import { clipLength, localTimeOf } from './clip.ts';
import type { MediaLookup } from './compile.ts';
import { roundTime } from './time.ts';

/**
 * Several recordings of one moment. A clip shows one of them and knows the others, so it can change
 * to another camera at any time. What is heard goes on whatever is shown.
 */

/** Cameras a clip can show, in the order of their numbers. Sound recorders have none. */
export const camerasOf = (c: Clip, media: MediaLookup): Take[] => c.takes?.filter((t) => media(t.mediaId)?.type !== 'audio') ?? [];

/** The same recording, counted from another one. */
export const rebased = (t: Take, by: number): Take => ({ mediaId: t.mediaId, shift: roundTime(t.shift - by) });

/** The other recordings of a clip whose own file is exchanged. There, every moment is `by` seconds later. */
export function withFile(c: Clip, mediaId: string, by: number): Clip {
  const { sound: before, takes, ...rest } = c;
  const sound = rebased(before ?? { mediaId: c.mediaId, shift: 0 }, by);
  return {
    ...rest, mediaId, in: roundTime(c.in + by), out: roundTime(c.out + by),
    ...(sound.mediaId === mediaId && Math.abs(sound.shift) < 1e-4 ? {} : { sound }),
    ...(takes ? { takes: takes.map((t) => rebased(t, by)) } : {}),
  };
}

/** A clip that shows the same moment, seen by another camera. */
export const seenBy = (c: Clip, camera: Take): Clip => withFile(c, camera.mediaId, camera.shift);

/** When a recording was running, in seconds since the start of the clip. */
export function runningIn(c: Clip, take: Take, file: Pick<MediaItem, 'duration'> | undefined): { from: number; to: number } {
  if (!file) return { from: 0, to: 0 };
  const [first, last] = [localTimeOf(c, -take.shift), localTimeOf(c, (file.duration ?? 0) - take.shift)];
  return { from: Math.max(0, Math.min(first, last)), to: Math.min(clipLength(c), Math.max(first, last)) };
}
