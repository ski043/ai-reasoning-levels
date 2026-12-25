// Stretches of the video in which there is nothing to see, and the one-click ways out.
import { deleteItems, findItem, isLocked, keepingMusic, rippleClose, trimItem } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { clipDuration, clipEnd } from '../../../../shared/timeline.ts';
import type { ProjectData } from '../../../../shared/types.ts';
import { timecode } from '../format.ts';

export interface Gap {
  start: number;
  end: number;
}

/**
 * Whole frames between `from` and `to` that show no video, picture, title or graphic.
 * (A caption alone on an empty picture is not something to look at.)
 */
export function pictureGaps(p: ProjectData, from: number, to: number): Gap[] {
  const hidden = (track: string) => !!p.tracks?.[track]?.hidden;
  const shown: [number, number][] = [];
  if (!hidden('main')) for (const c of p.clips) shown.push([c.start, clipEnd(c)]);
  for (const c of p.overlays ?? []) if (!hidden(`overlay-${c.track}`)) shown.push([c.start, clipEnd(c)]);
  if (!hidden('titles')) for (const t of p.titles) if (t.text.trim()) shown.push([t.start, t.end]);
  if (!hidden('shapes')) for (const s of p.shapes ?? []) shown.push([s.start, s.end]);
  // frame n shows the time n / fps, so the gaps are counted in frames
  const frame = (t: number) => Math.ceil(t * p.fps - 1e-4);
  const first = frame(from), last = frame(to);
  const gaps: Gap[] = [];
  let next = first;
  const gap = (a: number, b: number) => {
    if (b > a) gaps.push({ start: a / p.fps, end: b / p.fps });
  };
  for (const [a, b] of shown.sort((x, y) => x[0] - y[0])) {
    gap(next, Math.min(frame(a), last));
    next = Math.max(next, frame(b));
  }
  gap(next, last);
  return gaps;
}

function length(gap: Gap, fps: number): string {
  const seconds = gap.end - gap.start;
  if (seconds < 0.95) {
    const frames = Math.round(seconds * fps);
    return frames === 1 ? 'frame' : `${frames} frames`;
  }
  return `${seconds < 9.95 ? seconds.toFixed(1) : Math.round(seconds)} s`;
}

export interface GapReport {
  gap: Gap;
  text: string;
  /** the one-click way out, when there is a safe one */
  fix: { label: string; run(): void } | null;
}

/** The video ends at `t`: whatever runs longer is shortened, sounds with a short fade. */
function endVideoAt(t: number) {
  const { apply, media, toast } = useEditor.getState();
  let held = 0;
  apply('End the video with the picture', (d) => {
    const late = [...d.audio, ...d.titles, ...(d.captions ?? []), ...(d.shapes ?? [])];
    const gone: string[] = [];
    for (const item of late) {
      const end = 'end' in item ? item.end : clipEnd(item);
      if (end <= t + 1e-4) continue;
      const found = findItem(d, item.id)!;
      if (isLocked(d, found)) {
        held++;
        continue;
      }
      if (item.start >= t - 1e-4) {
        gone.push(item.id);
        continue;
      }
      trimItem(d, media, item.id, 'end', t, { magnetic: false });
      if (found.kind === 'audio' && !found.item.fadeOut) found.item.fadeOut = Math.round(Math.min(1, clipDuration(found.item) / 2) * 1000) / 1000;
    }
    deleteItems(d, gone, { magnetic: false });
  });
  if (held) toast('Some items are on locked tracks, so they still run past the picture.');
}

function closeGap({ start, end }: Gap) {
  const { apply, media } = useEditor.getState();
  apply('Close the gap', (d) => keepingMusic(d, () => rippleClose(d, start, end, media)));
}

/** closing a gap must not drop anything that lives in it, or pull speech out of step */
function canClose(p: ProjectData, { start, end }: Gap): boolean {
  if (p.tracks?.main?.locked) return false;
  const inside = (t: number) => t >= start - 1e-4 && t < end - 1e-4;
  const items = [...p.audio, ...p.titles, ...(p.captions ?? []), ...(p.shapes ?? [])];
  if (items.some((i) => inside(i.start))) return false;
  return !p.audio.some((a) => a.role !== 'music' && a.start < end - 1e-4 && clipEnd(a) > start + 1e-4);
}

/** what to say about each gap; `end` is where the exported part ends, `total` where the video does */
export function reportGaps(p: ProjectData, gaps: Gap[], from: number, end: number, total: number): GapReport[] {
  const step = 1 / p.fps;
  const hasPicture = p.clips.length > 0 || !!p.overlays?.length;
  return gaps.map((gap) => {
    const span = length(gap, p.fps);
    const atStart = gap.start <= from + step / 2, atEnd = gap.end >= end - step / 2;
    if (atStart && atEnd) return { gap, text: hasPicture ? 'This part has no picture at all.' : 'This video has no picture, only sound.', fix: null };
    if (atEnd) {
      // only at the end of the video itself can the video be made shorter
      const fix = gap.end >= total - step ? { label: `End the video at ${timecode(gap.start, p.fps)}`, run: () => endVideoAt(gap.start) } : null;
      return { gap, text: `The last ${span} ${span === 'frame' ? 'has' : 'have'} no picture.`, fix };
    }
    const fix = canClose(p, gap) ? { label: 'Close the gap', run: () => closeGap(gap) } : null;
    if (gap.start <= step / 2) return { gap, text: `The first ${span} ${span === 'frame' ? 'has' : 'have'} no picture.`, fix };
    return { gap, text: `No picture for ${span === 'frame' ? 'one frame' : span} at ${timecode(gap.start, p.fps)}.`, fix };
  });
}
