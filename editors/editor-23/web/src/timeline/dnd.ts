// Dropping things onto the timeline: library items (media, titles, shapes, transitions) and
// files from the computer.
import { importFiles } from '../ui/upload.ts';
import { useEditor } from '../state/store.ts';
import { noPreviewNote, offerFill, usable } from '../ui/edit.ts';
import {
  DEFAULT_TRANSITION_SECONDS, addMedia, addShape, addTitle, findItem, freeLane, isLockedKey, itemEnd, maxTransition, newClip,
  replaceMedia, setTransition, takeAddedSounds,
} from '../state/ops.ts';
import { clipDuration, clipEnd } from '../../../shared/timeline.ts';
import type { MediaItem, ProjectData, Shape, Title, TransitionType } from '../../../shared/types.ts';
import type { Ghost } from './draw.ts';
import type { Row } from './layout.ts';

export const DRAG_TYPE = 'application/x-reelsmith';

export type Payload =
  | { kind: 'media'; id: string }
  | { kind: 'title'; title?: Partial<Title> }
  | { kind: 'shape'; shape?: Partial<Shape> }
  | { kind: 'transition'; type: TransitionType };

export type PayloadKind = Payload['kind'] | 'files';

let dragged: Payload | null = null;

function read(data: DataTransfer | null): Payload | null {
  try {
    const raw = data?.getData(DRAG_TYPE);
    return raw ? (JSON.parse(raw) as Payload) : null;
  } catch {
    return null;
  }
}

/**
 * The dragged data is only readable when the drag starts and when it is dropped. Remembering
 * it at the start lets the timeline show exactly what will land, and where.
 */
export function watchDrags(): () => void {
  const start = (e: DragEvent) => {
    dragged = read(e.dataTransfer);
  };
  const stop = () => {
    dragged = null;
  };
  addEventListener('dragstart', start);
  addEventListener('dragend', stop);
  addEventListener('drop', stop);
  return () => {
    removeEventListener('dragstart', start);
    removeEventListener('dragend', stop);
    removeEventListener('drop', stop);
  };
}

export function dragKind(data: DataTransfer): PayloadKind | null {
  const types = [...data.types];
  if (types.includes(DRAG_TYPE)) {
    for (const kind of ['media', 'title', 'shape', 'transition'] as const) if (types.includes(`${DRAG_TYPE}-${kind}`)) return kind;
    return dragged?.kind ?? 'media';
  }
  return types.includes('Files') ? 'files' : null;
}

export const dragPayload = (kind: PayloadKind, data?: DataTransfer | null): Payload | null => {
  const real = data ? read(data) : null;
  if (real) return real;
  return dragged && dragged.kind === kind ? dragged : null;
};

export interface Place {
  /** time under the pointer, already snapped */
  time: number;
  /** row under the pointer; null for pasting or the empty area */
  row: Row | null;
  /** the pointer is above the main track: what is dropped goes over the video */
  above?: boolean;
}

export interface MediaTarget {
  track: 'main' | 'overlay' | 'audio';
  lane?: number;
  /** why it cannot be dropped here */
  blocked?: string;
}

/**
 * Which track a file dropped at `place` goes to. Only a drop on the main track inserts
 * there; everything above it lays the picture over the video without moving anything.
 */
export function mediaTarget(p: ProjectData, { row, above }: Place, media: MediaItem | null): MediaTarget {
  if (media?.type === 'audio') {
    const last = p.audio.reduce((m, a) => Math.max(m, a.track ?? 0), -1);
    return { track: 'audio', lane: row?.type === 'audio' ? row.lane : row?.type === 'new-audio' ? last + 1 : undefined };
  }
  if (row?.type === 'main') return { track: 'main' };
  if (row?.type === 'overlay') return { track: 'overlay', lane: row.lane };
  if ((row?.type === 'audio' || row?.type === 'new-audio') && media?.hasAudio) return { track: 'audio', lane: row.type === 'audio' ? row.lane : undefined };
  // the very first picture starts the video, wherever it is dropped
  if (!p.clips.length && !p.overlays?.length) return { track: 'main' };
  if (above) {
    const top = (p.overlays ?? []).reduce((m, c) => Math.max(m, c.track), 0);
    return { track: 'overlay', lane: row?.type === 'new-overlay' ? top + 1 : undefined };
  }
  // pasted files come without a place
  if (!row && above === undefined) return { track: 'main' };
  return { track: 'main', blocked: 'Drop on the main track to insert, or above it to lay it over the video' };
}

/** the boundary of the main track nearest to t, as `insertMain` will use it */
export function insertionTime(p: ProjectData, t: number): number {
  const clips = [...p.clips].sort((a, b) => a.start - b.start);
  for (const c of clips) if (t < clipEnd(c)) return t < c.start + clipDuration(c) / 2 ? c.start : clipEnd(c);
  return clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
}

/** what the drop would create, for the ghost under the pointer */
export function previewDrop(p: ProjectData, payload: Payload | null, kind: PayloadKind, place: Place, rows: Row[], magnetic: boolean): { ghost: Ghost | null; insertion: number | null; row: Row | null; note?: string; over?: boolean } {
  const media = useEditor.getState().media;
  const main = rows.find((r) => r.type === 'main')!;
  const zone = (type: 'new-overlay' | 'new-audio'): Row => {
    const r = rows.find((x) => x.type === type)!;
    return type === 'new-overlay' ? { ...r, type: 'overlay', y: r.y + r.h - 40, h: 40 } : r;
  };
  const bar = (key: 'titles' | 'shapes'): Row => rows.find((r) => r.key === key) ?? zone('new-overlay');

  if (kind === 'title' || kind === 'shape') {
    const length = 3;
    const row = { ...bar(kind === 'title' ? 'titles' : 'shapes'), h: 24 };
    const item = { id: '__drop', text: kind === 'title' ? ((payload as any)?.title?.text ?? 'Title') : '', type: (payload as any)?.shape?.type ?? 'rect', start: place.time, end: place.time + length } as any;
    return { ghost: { kind, item, start: place.time, end: place.time + length, row }, insertion: null, row };
  }

  const m = kind === 'media' && payload?.kind === 'media' ? (media[payload.id] ?? null) : null;
  if (kind === 'media' && m && !usable(m)) return { ghost: null, insertion: null, row: null, note: 'This file could not be read' };
  const target = mediaTarget(p, place, m);
  if (target.blocked && kind === 'media') return { ghost: null, insertion: null, row: null, note: target.blocked };
  const clip = m ? { ...newClip(m, place.time), id: '__drop' } : { id: '__drop', mediaId: '', start: place.time, in: 0, out: 4, volume: 1, fadeIn: 0, fadeOut: 0 };
  if (kind === 'files') (clip as any).label = 'Drop to import';
  const length = clip.out - clip.in;

  if (target.track === 'main') {
    if (isLockedKey(p, 'main')) return { ghost: null, insertion: null, row: null, note: 'The main track is locked' };
    const at = magnetic ? insertionTime(p, place.time) : place.time;
    return { ghost: { kind: 'clip', item: clip, start: at, end: at + length, row: main }, insertion: magnetic && p.clips.length ? at : null, row: main };
  }
  const itemKind = target.track === 'overlay' ? 'overlay' : 'audio';
  if (target.track === 'overlay') (clip as any).label = kind === 'files' ? 'Import over the video' : 'Over the video';
  // the lane the new item will really take: the first one that is free for its whole length
  const lane = target.track === 'overlay' ? freeLane(p, 'overlay', target.lane ?? 1, place.time, length) : (target.lane ?? 0);
  const row = rows.find((r) => r.key === `${target.track}-${lane}`) ?? (target.track === 'overlay' ? zone('new-overlay') : target.lane === undefined ? rows.find((r) => r.key === 'audio-0') ?? zone('new-audio') : zone('new-audio'));
  return { ghost: { kind: itemKind, item: clip, start: place.time, end: place.time + length, row }, insertion: null, row, over: target.track === 'overlay' };
}

let drops = 0;

/** performs the drop of a library item; returns the id of what was made */
export function dropPayload(payload: Payload, place: Place, replaceId?: string): string | null {
  const s = useEditor.getState();
  const p = s.project;
  if (!p) return null;
  const magnetic = s.magnetic;
  let id = '';
  if (payload.kind === 'title') {
    if (isLockedKey(p, 'titles')) return s.toast('The title track is locked'), null;
    s.apply('Add title', (d) => {
      id = addTitle(d, payload.title ?? {}, place.time);
    });
  } else if (payload.kind === 'shape') {
    if (isLockedKey(p, 'shapes')) return s.toast('The shape track is locked'), null;
    s.apply('Add shape', (d) => {
      id = addShape(d, payload.shape ?? {}, place.time);
    });
  } else if (payload.kind === 'transition') {
    return null;
  } else {
    const media = s.media[payload.id];
    if (!media || !usable(media)) return s.toast('This file cannot be used', 'error'), null;
    if (replaceId) {
      let done = false;
      s.apply('Replace media', (d) => {
        done = replaceMedia(d, s.media, replaceId, media, magnetic);
      });
      if (!done) return s.toast('That file cannot take this place'), null;
      id = replaceId;
    } else {
      const target = mediaTarget(p, place, media);
      if (target.blocked) return s.toast(target.blocked), null;
      s.apply('Add to timeline', (d) => {
        id = addMedia(d, media, { ...target, time: place.time, magnetic, media: s.media });
      });
    }
    if (id && media.status === 'failed') s.toast(noPreviewNote(media));
    if (id) offerFill(id);
  }
  if (id) s.select([id]);
  return id || null;
}

export function dropTransition(clipId: string, type: TransitionType) {
  const s = useEditor.getState();
  const p = s.project;
  if (!p) return;
  const max = maxTransition(p, clipId);
  if (!max) return;
  const old = p.clips.find((c) => c.id === clipId)?.transition;
  s.apply('Add transition', (d) => setTransition(d, clipId, { type, duration: Math.min(old?.duration ?? DEFAULT_TRANSITION_SECONDS, max) }));
  s.selectTransition(clipId);
}

/** uploads files and puts each one on the timeline as soon as it has arrived */
export async function importAt(files: File[], place: Place, onFirst?: () => void) {
  // the track is decided by the video as it was when the files were dropped
  const before = useEditor.getState().project;
  const projectId = before?.id;
  if (!before || !projectId || !files.length) return;
  const merge = `drop:${++drops}`;
  const made: string[] = [];
  const sounds: string[] = [];
  // sounds and pictures queue up separately, so music dropped with a video lies under it
  const next = { sound: place.time, picture: place.time };
  const onEach = (item: MediaItem) => {
    const s = useEditor.getState();
    if (s.project?.id !== projectId || !usable(item)) return;
    let id = '';
    s.apply(files.length > 1 ? 'Import files' : 'Import file', (d) => {
      const target = mediaTarget(before, place, item);
      const time = target.blocked ? undefined : next[item.type === 'audio' ? 'sound' : 'picture'];
      id = addMedia(d, item, { ...target, time, magnetic: s.magnetic, media: s.media });
      // music is fitted to the picture once every file has arrived
      sounds.push(...takeAddedSounds());
    }, merge, Infinity);
    if (id && item.status === 'failed') s.toast(noPreviewNote(item));
    const added = id ? findItem(useEditor.getState().project!, id) : null;
    if (added) {
      made.push(id);
      next[item.type === 'audio' ? 'sound' : 'picture'] = itemEnd(added);
      s.select([...made]);
      if (made.length === 1) onFirst?.();
    }
  };
  try {
    await importFiles(files, onEach);
  } catch (e) {
    useEditor.getState().toast(`Import failed: ${(e as Error).message}`, 'error');
  }
  if (sounds.length && useEditor.getState().project?.id === projectId) {
    useEditor.getState().settleAdded(sounds, merge);
    offerFill(sounds[sounds.length - 1]);
  }
}
