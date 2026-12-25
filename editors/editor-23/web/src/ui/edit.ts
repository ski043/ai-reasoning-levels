// Editing actions shared by the library, the inspector and the command palette.
import * as ops from '../state/ops.ts';
import { useEditor } from '../state/store.ts';
import { fillVideoWithMusic } from '../timeline/commands.ts';
import { clipDuration, clipEnd, projectDuration, sourceTime } from '../../../shared/timeline.ts';
import type { Clip, Look, MediaItem, OverlayClip, Project, Shape, Title, TransitionType } from '../../../shared/types.ts';

const S = () => useEditor.getState();

function locked(track: string): boolean {
  if (!S().project?.tracks?.[track]?.locked) return false;
  S().toast('That track is locked. Unlock it in the timeline first.');
  return true;
}

/** a file whose previews failed can still be used when its length is known: the export reads the original */
export const usable = (m: MediaItem) => m.type === 'image' || !!m.duration;

export const MUSIC_MOVED = 'The playhead was at the end of the video, so the music was put under it from the start.';

export const noPreviewNote = (m: MediaItem) => `No preview could be made for “${m.name}”. It is still in the video and will export from the original.`;

export function addMediaToTimeline(
  id: string,
  o: { track?: 'main' | 'overlay' | 'audio'; time?: number; adjust?(d: Project, added: string): void } = {},
): string | null {
  const { project, media, magnetic, playhead } = S();
  const item = media[id];
  if (!project || !item) return null;
  if (!usable(item)) {
    if (item.status === 'failed') S().toast(`“${item.name}” could not be read, so it cannot be used.`, 'error');
    else S().toast(`“${item.name}” is still being processed. Try again in a moment.`);
    return null;
  }
  const track = item.type === 'audio' ? 'audio' : (o.track ?? 'main');
  if (track === 'main' && locked('main')) return null;
  const time = o.time ?? (track === 'main' ? undefined : track === 'audio' ? ops.soundTime(project, item, playhead) : playhead);
  let added = '';
  S().apply(track === 'overlay' ? 'Add overlay' : track === 'audio' ? 'Add sound' : 'Add to timeline', (d) => {
    // a time asked for on the main track is where it goes, splitting the clip that plays there
    added = ops.addMedia(d, item, { track, time, magnetic, media, split: track === 'main' && o.time !== undefined });
    // changes to the new item belong to the same undo step
    if (added) o.adjust?.(d as Project, added);
  });
  if (added) S().select([added]);
  if (added && track === 'audio' && o.time === undefined && time !== playhead) S().toast(MUSIC_MOVED);
  if (added && item.status === 'failed') S().toast(noPreviewNote(item));
  if (added && track === 'audio') offerFill(added);
  return added || null;
}

/** music that stops well before the picture does: say so, with the way to make it last */
export function offerFill(id: string): void {
  const { project, notify } = S();
  const sound = project?.audio.find((a) => a.id === id);
  if (!project || !sound || sound.role !== 'music' || clipEnd(sound) > ops.visibleEnd(project) - 2) return;
  notify('The music stops before the video ends.', [{ label: 'Fill the video with it', run: () => fillVideoWithMusic(id) }]);
}

/** replace the footage of a clip but keep its place, length and settings */
export function replaceClipMedia(clipId: string, mediaId: string): void {
  const { project, media, magnetic, toast } = S();
  const next = media[mediaId];
  const found = project && ops.findItem(project, clipId);
  if (!next || !found) return;
  if (ops.isLocked(project, found)) return toast('That track is locked. Unlock it in the timeline first.');
  let done = false;
  S().apply('Replace media', (d) => {
    done = ops.replaceMedia(d, media, clipId, next, magnetic);
  });
  if (done) S().select([clipId]);
  else toast('That file cannot take this place.');
}

export function addTitle(partial: Partial<Title>, time?: number): string | null {
  const { project, playhead } = S();
  if (!project || locked('titles')) return null;
  let id = '';
  S().apply('Add title', (d) => {
    id = ops.addTitle(d, partial, time ?? playhead);
  });
  S().select([id]);
  reveal(id);
  return id;
}

/** an item with an entrance animation is invisible on its first frame: step past it */
function reveal(id: string): void {
  const { project, playhead, playing, seek } = S();
  const item = project && [...project.titles, ...(project.shapes ?? [])].find((x) => x.id === id);
  if (!item?.animIn || playing) return;
  const settled = item.start + Math.min(item.animIn.duration, (item.end - item.start) / 2);
  if (playhead >= item.start - 1e-4 && playhead < settled) seek(settled);
}

export function addShape(partial: Partial<Shape>, time?: number): string | null {
  const { project, playhead } = S();
  if (!project || locked('shapes')) return null;
  let id = '';
  S().apply('Add shape', (d) => {
    id = ops.addShape(d, partial, time ?? playhead);
  });
  S().select([id]);
  reveal(id);
  return id;
}

// ---------------------------------------------------------------- transitions

export interface Cut {
  /** the clip after the cut: it carries the transition */
  clip: Clip;
  previous: Clip;
  at: number;
  /** longest transition that fits */
  max: number;
}

export function cutsOf(p: Project): Cut[] {
  const sorted = [...p.clips].sort((a, b) => a.start - b.start);
  const out: Cut[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1], b = sorted[i];
    if (Math.abs(clipEnd(a) - b.start) <= 0.02) {
      out.push({ previous: a, clip: b, at: b.start, max: Math.min(clipDuration(a), clipDuration(b), 3) });
    }
  }
  return out;
}

/** the cut the user most likely means: selected transition, selected clip, else nearest to the playhead */
export function targetCut(): Cut | null {
  const { project, selectedTransition, selection, playhead } = S();
  if (!project) return null;
  const cuts = cutsOf(project);
  if (!cuts.length) return null;
  const chosen =
    cuts.find((c) => c.clip.id === selectedTransition) ??
    cuts.find((c) => selection.includes(c.clip.id)) ??
    cuts.find((c) => selection.includes(c.previous.id));
  return chosen ?? cuts.reduce((best, c) => (Math.abs(c.at - playhead) < Math.abs(best.at - playhead) ? c : best));
}

export function setTransitions(ids: string[], type: TransitionType | null, duration: number): void {
  S().apply(type ? 'Add transition' : 'Remove transition', (d) => {
    if (ops.isLockedKey(d, 'main')) return;
    for (const cut of cutsOf(d)) {
      if (!ids.includes(cut.clip.id)) continue;
      cut.clip.transition = type ? { type, duration: Math.round(Math.min(duration, cut.max) * 1000) / 1000 } : null;
    }
  });
}

export function applyTransition(type: TransitionType, duration: number, everywhere = false): void {
  const { project, toast, selectTransition, seek } = S();
  if (!project || locked('main')) return;
  const cuts = cutsOf(project);
  if (!cuts.length) return toast('A transition needs two clips that touch on the main track.');
  if (everywhere) {
    setTransitions(cuts.map((c) => c.clip.id), type, duration);
    return toast(`Added to ${cuts.length === 1 ? 'the cut' : `all ${cuts.length} cuts`}.`, 'success');
  }
  const cut = targetCut()!;
  setTransitions([cut.clip.id], type, duration);
  selectTransition(cut.clip.id);
  seek(cut.at - Math.min(duration, cut.max) / 4);
}

// ---------------------------------------------------------------- looks

export function clipUnderPlayhead(p: Project, t: number): Clip | null {
  return p.clips.find((c) => t >= c.start - 1e-6 && t < clipEnd(c) - 1e-6) ?? (t > 0 && t >= projectDuration(p) - 0.05 ? (p.clips.at(-1) ?? null) : null);
}

/** selected video clips, or the clip under the playhead */
export function lookTargets(): (Clip | OverlayClip)[] {
  const { project, selection, playhead, media } = S();
  if (!project) return [];
  const selected = [...project.clips, ...(project.overlays ?? [])].filter((c) => selection.includes(c.id) && media[c.mediaId]?.type !== 'audio');
  if (selected.length) return selected;
  const under = clipUnderPlayhead(project, playhead);
  return under ? [under] : [];
}

export function applyLook(look: Look | undefined, ids: string[], merge?: string): void {
  S().apply(look ? 'Apply look' : 'Remove look', (d) => {
    for (const id of ids) {
      const f = ops.findItem(d, id);
      if (f && !ops.isLocked(d, f) && (f.kind === 'clip' || f.kind === 'overlay')) f.item.look = look ? { ...look } : undefined;
    }
  }, merge);
}

export function setCanvas(width: number, height: number, fps?: number): void {
  S().apply('Change format', (d) => {
    d.width = width;
    d.height = height;
    if (fps) d.fps = fps;
  });
}
