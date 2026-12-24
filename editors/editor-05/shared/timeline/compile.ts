import type {
  Adjustment, AudioItem, Clip, Cue, MediaItem, Project, Shape, Title, TrackState,
} from '../model/types.ts';
import { clipLength, heardOf } from './clip.ts';
import { exactFps } from './time.ts';

/**
 * Turns the saved project into sorted, frame-aligned lists the renderer and the
 * sound mixer can read quickly. Both the preview and the export start here, so
 * they agree on what is visible and audible at any moment.
 */

export type MediaLookup = (id: string) => MediaItem | undefined;

export interface TransitionWindow {
  type: string;
  t0: number;
  t1: number;
  f0: number;
  f1: number;
  /** The clip that leaves. Missing when the clip simply appears. */
  from: PlacedClip | null;
}

export interface PlacedClip {
  item: Clip;
  media: MediaItem;
  /** Where its sound comes from. */
  heard: { item: Clip; media: MediaItem };
  start: number;
  end: number;
  length: number;
  f0: number;
  f1: number;
  /** Transition into this clip, and the one out of it (owned by the next clip). */
  enter: TransitionWindow | null;
  leave: TransitionWindow | null;
  track: string;
  level: number;
}

export interface PlacedItem<T> {
  item: T;
  start: number;
  end: number;
  f0: number;
  f1: number;
  track: string;
  /** Counts from the bottom to the top. The main track is -1. */
  level: number;
}

/**
 * A movement of the camera. Zooms that touch each other on a track are one movement, from one view to the next.
 * Only where another scene begins between them, the camera starts anew.
 */
export interface PlacedZoom {
  placed: PlacedItem<Adjustment>;
  before: PlacedZoom | null;
  goesOn: boolean;
}

export type UpperLayer =
  | { kind: 'clips'; lane: number; order: number; clips: PlacedClip[] }
  | { kind: 'title'; lane: number; order: number; placed: PlacedItem<Title> }
  | { kind: 'shape'; lane: number; order: number; placed: PlacedItem<Shape> }
  | { kind: 'adjust'; lane: number; order: number; placed: PlacedItem<Adjustment> };

export interface PlacedAudio {
  item: AudioItem;
  media: MediaItem;
  start: number;
  end: number;
  length: number;
  track: string;
}

export interface CompiledProject {
  project: Project;
  fps: number;
  duration: number;
  /** Number of pictures in the finished video. */
  frames: number;
  main: PlacedClip[];
  mainVisible: boolean;
  upper: UpperLayer[];
  /** From the lowest to the highest. */
  zooms: PlacedZoom[];
  overlays: PlacedClip[];
  audio: PlacedAudio[];
  cues: PlacedItem<Cue>[];
}

export const TITLE_LANE = 1_000_000;

export const trackOf = (project: Pick<Project, 'tracks'>, key: string): TrackState => project.tracks?.[key] ?? {};
export const upperTrack = (lane: number | undefined): string => `v${lane ?? 1}`;
export const audioTrack = (lane: number | undefined): string => `a${lane ?? 1}`;

export const clipEnd = (item: Clip | AudioItem): number => item.start + clipLength(item);

/** The video ends where the last clip, sound, title or shape ends. */
export function projectDuration(project: Pick<Project, 'clips' | 'audio' | 'titles' | 'overlays' | 'shapes'>): number {
  let end = 0;
  for (const c of project.clips) end = Math.max(end, clipEnd(c));
  for (const c of project.overlays ?? []) end = Math.max(end, clipEnd(c));
  for (const a of project.audio) end = Math.max(end, clipEnd(a));
  for (const t of project.titles) end = Math.max(end, t.end);
  for (const s of project.shapes ?? []) end = Math.max(end, s.end);
  return end;
}

/** Longest transition that fits between two neighbours without using a clip twice. */
export function placeSequence(items: Clip[], fps: number, media: MediaLookup, track: string): PlacedClip[] {
  const placed: PlacedClip[] = [];
  for (const item of items) {
    if (item.disabled) continue;
    const source = media(item.mediaId);
    if (!source) continue;
    const length = clipLength(item);
    if (!(length > 0)) continue;
    const start = item.start;
    const end = start + length;
    const sound = heardOf(item);
    const other = sound === item ? undefined : media(sound.mediaId);
    placed.push({
      item, media: source, heard: other ? { item: sound, media: other } : { item, media: source }, start, end, length, track, level: -1,
      f0: Math.round(start * fps), f1: Math.round(end * fps), enter: null, leave: null,
    });
  }
  placed.sort((a, b) => a.start - b.start);
  for (let i = 0; i < placed.length; i++) {
    const clip = placed[i];
    const wanted = clip.item.transition;
    if (!wanted || !(wanted.duration > 0)) continue;
    const before = placed[i - 1];
    const touching = before && Math.abs(before.end - clip.start) < 0.75 / fps;
    let t0: number;
    let t1: number;
    if (touching) {
      const room = before.enter ? before.end - before.enter.t1 : before.length;
      const half = Math.min(wanted.duration / 2, room, clip.length);
      t0 = clip.start - half;
      t1 = clip.start + half;
    } else {
      t0 = clip.start;
      t1 = clip.start + Math.min(wanted.duration, clip.length);
    }
    const window: TransitionWindow = {
      type: wanted.type, t0, t1, f0: Math.round(t0 * fps), f1: Math.round(t1 * fps), from: touching ? before : null,
    };
    if (window.f1 <= window.f0) continue;
    clip.enter = window;
    if (touching) before.leave = window;
  }
  return placed;
}

function placeZooms(upper: readonly UpperLayer[], main: readonly PlacedClip[], fps: number): PlacedZoom[] {
  const zooms: PlacedZoom[] = [];
  for (const layer of upper) if (layer.kind === 'adjust' && layer.placed.item.zoom) zooms.push({ placed: layer.placed, before: null, goesOn: false });
  for (const zoom of zooms) {
    const { track, start } = zoom.placed;
    const next = main.findIndex((c) => Math.abs(c.start - start) < 0.75 / fps);
    if (next > 0 && main[next].media.id !== main[next - 1].media.id) continue;
    zoom.before = zooms.find((o) => o !== zoom && o.placed.track === track && Math.abs(o.placed.end - start) < 0.75 / fps) ?? null;
    if (zoom.before) zoom.before.goesOn = true;
  }
  return zooms;
}

export function compileProject(project: Project, media: MediaLookup): CompiledProject {
  const fps = exactFps(project.fps);
  const frame = (t: number) => Math.round(t * fps);
  const visible = (key: string) => !trackOf(project, key).hidden;

  const upper: UpperLayer[] = [];
  let order = 0;

  const lanes = new Map<number, Clip[]>();
  for (const clip of project.overlays ?? []) {
    const lane = clip.lane ?? 1;
    const list = lanes.get(lane);
    if (list) list.push(clip);
    else lanes.set(lane, [clip]);
  }
  const overlays: PlacedClip[] = [];
  for (const [lane, clips] of lanes) {
    const placed = placeSequence(clips, fps, media, upperTrack(lane));
    overlays.push(...placed);
    if (visible(upperTrack(lane))) upper.push({ kind: 'clips', lane, order: order++, clips: placed });
  }

  const place = <T extends { start: number; end: number; lane?: number }>(item: T, lane: number): PlacedItem<T> => ({
    item, start: item.start, end: item.end, f0: frame(item.start), f1: frame(item.end), track: upperTrack(lane), level: -1,
  });
  for (const item of project.adjustments ?? []) {
    const lane = item.lane ?? 1;
    if (!item.disabled && visible(upperTrack(lane))) upper.push({ kind: 'adjust', lane, order: order++, placed: place(item, lane) });
  }
  for (const item of project.shapes ?? []) {
    const lane = item.lane ?? TITLE_LANE;
    if (!item.disabled && visible(upperTrack(lane))) upper.push({ kind: 'shape', lane, order: order++, placed: place(item, lane) });
  }
  for (const item of project.titles) {
    const lane = item.lane ?? TITLE_LANE;
    if (!item.disabled && visible(upperTrack(lane))) upper.push({ kind: 'title', lane, order: order++, placed: place(item, lane) });
  }
  upper.sort((a, b) => a.lane - b.lane || a.order - b.order);
  upper.forEach((layer, level) => { for (const one of layer.kind === 'clips' ? layer.clips : [layer.placed]) one.level = level; });

  const audio: PlacedAudio[] = [];
  for (const item of project.audio) {
    const source = media(item.mediaId);
    if (item.disabled || !source) continue;
    const length = clipLength(item);
    if (length > 0) audio.push({ item, media: source, start: item.start, end: item.start + length, length, track: audioTrack(item.lane) });
  }

  const cues: PlacedItem<Cue>[] = [];
  if (project.captions && !project.captions.hidden) {
    for (const cue of project.captions.cues) {
      cues.push({ item: cue, start: cue.start, end: cue.end, f0: frame(cue.start), f1: frame(cue.end), track: 'captions', level: upper.length });
    }
    cues.sort((a, b) => a.start - b.start);
  }

  const duration = projectDuration(project);
  const main = placeSequence(project.clips, fps, media, 'main');
  return {
    project,
    fps,
    duration,
    frames: duration > 0 ? Math.max(1, Math.round(duration * fps)) : 0,
    main,
    mainVisible: visible('main'),
    upper,
    zooms: placeZooms(upper, main, fps),
    overlays,
    audio,
    cues,
  };
}

/** Items are sorted by time, so the one at a frame is found by halving. */
export function clipAtFrame(clips: PlacedClip[], frame: number): PlacedClip | null {
  let lo = 0;
  let hi = clips.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const clip = clips[mid];
    if (frame < clip.f0) hi = mid - 1;
    else if (frame >= clip.f1) lo = mid + 1;
    else return clip;
  }
  return null;
}

/** The transition running at a frame, if any, with the clip that enters. */
export function transitionAtFrame(clips: PlacedClip[], frame: number): { into: PlacedClip; window: TransitionWindow } | null {
  const current = clipAtFrame(clips, frame);
  if (!current) return null;
  if (current.enter && frame >= current.enter.f0 && frame < current.enter.f1) return { into: current, window: current.enter };
  if (current.leave && frame >= current.leave.f0 && frame < current.leave.f1) {
    const next = clips[clips.indexOf(current) + 1];
    if (next) return { into: next, window: current.leave };
  }
  return null;
}
