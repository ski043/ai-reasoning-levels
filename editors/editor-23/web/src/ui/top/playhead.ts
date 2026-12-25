// Where the picture under the playhead went when an edit took footage out of the video.
import { clipEnd } from '../../../../shared/timeline.ts';
import type { Clip, ProjectData } from '../../../../shared/types.ts';

const E = 1e-6;

/** the new time of what was shown at `t` on the main track, or null when it cannot be said */
export function movedTo(before: ProjectData, after: ProjectData, t: number): number | null {
  const on = before.clips.find((c) => t >= c.start - E && t < clipEnd(c) - E);
  if (!on) return null;
  const source = on.in + (t - on.start) * (on.speed ?? 1);
  const same = after.clips.filter((c) => c.mediaId === on.mediaId);
  const holds = (c: Clip) => source >= c.in - E && source < c.out - E;
  const time = (c: Clip) => c.start + (source - c.in) / (c.speed ?? 1);
  // another piece of the same file counts only if the picture moved towards the start
  const hit = same.find((c) => c.id === on.id && holds(c)) ?? same.find((c) => holds(c) && time(c) <= t + E);
  if (hit) return time(hit);
  // that very moment was cut out: go to where the cut was made
  const next = same.filter((c) => c.in >= source - E && c.start <= t + E).sort((a, b) => a.in - b.in)[0];
  return next ? next.start : null;
}
