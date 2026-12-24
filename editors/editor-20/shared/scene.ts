/** Decides what is visible at a moment of the timeline. */
import type { Caption, Clip, MediaInfo, Overlay, ProjectData, Shape, Title } from './types.ts';
import { EPS, clamp, endOf, fadeFactor, lengthOf, sourceTime, transitionSpans, type TransitionSpan } from './timeline.ts';

export interface MediaLayer {
  kind: 'media';
  key: string; // identifies the decoder
  item: Clip | Overlay;
  media: MediaInfo;
  srcTime: number;
  local: number;
  length: number;
  alpha: number;
}
export interface TransitionLayer { kind: 'transition'; type: string; p: number; a: MediaLayer | null; b: MediaLayer | null }
export interface ShapeLayer { kind: 'shape'; shape: Shape; local: number; length: number }
export interface TitleLayer { kind: 'title'; title: Title; local: number; length: number }
export interface CaptionLayer { kind: 'caption'; caption: Caption; t: number }
export type Layer = MediaLayer | TransitionLayer | ShapeLayer | TitleLayer | CaptionLayer;

export type MediaLookup = (id: string) => MediaInfo | undefined;

export const within = (t: number, start: number, end: number) => t >= start - EPS && t < end - EPS;

function mediaLayer(kind: 'c' | 'o', item: Clip | Overlay, lookup: MediaLookup, t: number, fps: number, noFadeIn = false, noFadeOut = false): MediaLayer | null {
  const media = lookup(item.mediaId);
  if (!media || media.type === 'audio') return null;
  const local = t - item.start;
  const length = lengthOf(item);
  let srcTime = 0;
  if (media.type === 'video') {
    srcTime = sourceTime(item, t, fps);
    const max = media.duration ?? item.out;
    srcTime = clamp(srcTime, 0, Math.max(0, max - 0.5 / fps));
  }
  const fades = { fadeIn: noFadeIn ? 0 : item.fadeIn, fadeOut: noFadeOut ? 0 : item.fadeOut };
  return { kind: 'media', key: `${kind}:${item.id}`, item, media, srcTime, local, length, alpha: fadeFactor(fades, local, length) };
}

export function planScene(p: ProjectData, lookup: MediaLookup, t: number, spans?: TransitionSpan[]): Layer[] {
  const layers: Layer[] = [];
  const all = spans ?? transitionSpans(p);
  const span = all.find((s) => within(t, s.from, s.to));
  if (span) {
    const a = span.a ? mediaLayer('c', span.a, lookup, t, p.fps, all.some((s) => s.b === span.a), true) : null;
    const b = mediaLayer('c', span.b, lookup, t, p.fps, true, all.some((s) => s.a === span.b));
    layers.push({ kind: 'transition', type: span.type, p: clamp((t - span.from) / (span.to - span.from), 0, 1), a, b });
  }
  for (const clip of p.clips) {
    if (span && (clip === span.a || clip === span.b)) continue;
    if (!within(t, clip.start, endOf(clip))) continue;
    // Where a transition joins two clips, their own fades at that junction are not used.
    const fadedIn = all.some((s) => s.b === clip);
    const fadedOut = all.some((s) => s.a === clip);
    const layer = mediaLayer('c', clip, lookup, t, p.fps, fadedIn, fadedOut);
    if (layer) layers.push(layer);
  }
  const overlays = (p.overlays ?? []).filter((o) => within(t, o.start, endOf(o))).sort((a, b) => (a.track ?? 0) - (b.track ?? 0));
  for (const o of overlays) {
    const layer = mediaLayer('o', o, lookup, t, p.fps);
    if (layer) layers.push(layer);
  }
  const shapes = (p.shapes ?? []).filter((s) => within(t, s.start, s.end)).sort((a, b) => (a.track ?? 0) - (b.track ?? 0));
  for (const shape of shapes) layers.push({ kind: 'shape', shape, local: t - shape.start, length: shape.end - shape.start });
  const titles = p.titles.filter((s) => within(t, s.start, s.end)).sort((a, b) => (a.track ?? 0) - (b.track ?? 0));
  for (const title of titles) layers.push({ kind: 'title', title, local: t - title.start, length: title.end - title.start });
  const caption = (p.captions ?? []).find((c) => within(t, c.start, c.end));
  if (caption) layers.push({ kind: 'caption', caption, t });
  return layers;
}

export function mediaLayersOf(layers: Layer[]): MediaLayer[] {
  const out: MediaLayer[] = [];
  for (const l of layers) {
    if (l.kind === 'media') out.push(l);
    else if (l.kind === 'transition') {
      if (l.a) out.push(l.a);
      if (l.b) out.push(l.b);
    }
  }
  return out;
}
