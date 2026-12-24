// Cutting the open project by its text.
import type { PeaksReader } from './levels';
import { frameToTime, projectDuration, timeToFrame } from '@shared/timing';
import type { Project } from '@shared/types';
import { playhead, seekTo } from '../edit/actions';
import * as ops from '../edit/ops';
import { commit, getProject, notify } from '../state/store';
import type { CutPlace, Span } from './cut';
import type { HeardWord } from './heard';
import { quietIn } from './levels';

/** Everything the rules for cuts need to know about the video as it is now. */
export function cutPlace(p: Project, tracks: readonly string[], words: readonly HeardWord[], peaks: PeaksReader): CutPlace {
  const items = [...new Set(['main', ...tracks])].flatMap((t) => ops.itemsOn(p, t));
  return {
    words, fps: p.fps, end: projectDuration(p),
    edges: [...new Set(items.flatMap((x) => [x.start, x.end]))].sort((a, b) => a - b),
    quietest: quietIn(tracks.flatMap((t) => ops.itemsOn(p, t)), peaks),
  };
}

/** Why the video cannot be cut by its text now, or null. */
function obstacle(p: Project, tracks: readonly string[]): string | null {
  if (ops.isTrackLocked(p, 'main') && p.clips.length) return 'The main track is locked. Unlock it to cut the video by its text.';
  return tracks.some((t) => ops.isTrackLocked(p, t)) ? 'The track with the voice is locked. Unlock it to cut the video by its text.' : null;
}

/** Cuts stretches out of the whole video as one step. The playhead stays with the picture it shows, or goes to the cut. */
export function cutOut(label: string, cuts: readonly Span[], tracks: readonly string[]): boolean {
  const p = getProject();
  if (!p || !cuts.length) return false;
  const problem = obstacle(p, tracks);
  if (problem) { notify({ kind: 'info', key: 'cut-text', text: problem }); return false; }
  const now = playhead(), gone = cuts.reduce((n, c) => n + Math.max(0, Math.min(now, c.end) - c.start), 0);
  if (!commit(label, (q, ctx) => ops.deleteRanges(q, ctx, cuts, { tracks, whole: true }), { select: [] })) return false;
  seekTo(frameToTime(timeToFrame(cuts.length === 1 ? cuts[0].start : now - gone, p.fps), p.fps));
  return true;
}
