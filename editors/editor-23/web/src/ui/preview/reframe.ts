// Changing the shape of the picture: footage fills the new frame, keeping the same part of
// it in the middle, and text and graphics stay inside the safe width.
import { DEFAULT_CAPTION_STYLE, fitSize, titleMetrics } from '../../../../shared/plan.ts';
import { fitWords, layoutText } from '../../../../shared/raster.ts';
import type { Ctx } from '../../../../shared/raster.ts';
import type { Clip, Keyframe, MediaItem, OverlayClip, ProjectData, Title } from '../../../../shared/types.ts';
import { api } from '../../api.ts';
import { extractRange } from '../../state/ops.ts';
import type { MediaById } from '../../state/ops.ts';
import { projectData, sendable, useEditor } from '../../state/store.ts';
import { cornerOf, cornerPosition, shapeOf } from '../common/watermark.ts';
import { measureCtx } from '../draw.ts';
import { aspectName, clock } from '../format.ts';
import { savePref } from '../prefs.ts';
import { askPart } from './VersionDialog.tsx';
import type { Part } from './VersionDialog.tsx';

export type Size = { width: number; height: number };
type Media = Record<string, MediaItem | undefined>;

/** text stays within this part of the width */
const SAFE = 0.9;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const round = (v: number) => Math.round(v * 10000) / 10000;

export const sameShape = (a: Size, b: Size) => Math.abs(a.width / a.height - b.width / b.height) < 0.01;

/** footage meant to be seen full frame, as opposed to a small inset or a logo */
function isFullFrame(c: Clip, m: MediaItem, main: boolean): boolean {
  if (main) return true;
  if (m.hasAlpha || c.mask || c.border) return false;
  const keys = c.keyframes?.scale;
  return (keys?.length ? Math.max(...keys.map((k) => k.v)) : (c.transform?.scale ?? 1)) >= 0.95;
}

const smallestScale = (c: Clip) => (c.keyframes?.scale?.length ? Math.min(...c.keyframes.scale.map((k) => k.v)) : (c.transform?.scale ?? 1));

function pictures(p: ProjectData, media: Media): { clip: Clip | OverlayClip; item: MediaItem; main: boolean; track: string }[] {
  const all = [
    ...p.clips.map((clip) => ({ clip: clip as Clip | OverlayClip, main: true, track: 'main' })),
    ...(p.overlays ?? []).map((clip) => ({ clip: clip as Clip | OverlayClip, main: false, track: `overlay-${clip.track}` })),
  ];
  return all.flatMap((x) => {
    const item = media[x.clip.mediaId];
    return item && item.type !== 'audio' && item.width && item.height ? [{ ...x, item }] : [];
  });
}

/** the laid out block of a title in project pixels, plate included */
function block(t: Title, p: ProjectData, measure: Ctx, limit: number) {
  const { style, px, maxWidth } = titleMetrics(t, p);
  const pad = t.box && t.box.opacity > 0 ? t.box.padding * px * 1.35 : 0;
  const layout = layoutText(measure, t.text || ' ', style, px, Math.min(maxWidth, limit - 2 * pad));
  return { style, px, pad, width: layout.width + 2 * pad };
}

function sticksOut(t: Title, p: ProjectData, measure: Ctx): boolean {
  const { width } = block(t, p, measure, Infinity);
  const half = width / 2 / p.width;
  return t.x - half < -0.005 || t.x + half > 1.005;
}

/** true when the footage leaves bars, or text reaches past the edges */
export function needsReframe(p: ProjectData, media: Media): boolean {
  const bars = pictures(p, media).some(({ clip, item, main }) => {
    if (!isFullFrame(clip, item, main)) return false;
    const { w, h } = fitSize(clip, item.width!, item.height!, p.width, p.height);
    const s = smallestScale(clip);
    return w * s < p.width - 2 || h * s < p.height - 2;
  });
  return bars || p.titles.some((t) => sticksOut(t, p, measureCtx()));
}

/** moves keyframes and the base value of one property */
function remap(c: Clip, prop: 'x' | 'y', base: number, move: (v: number) => number): number {
  const keys = c.keyframes?.[prop];
  if (keys?.length) c.keyframes![prop] = keys.map((k: Keyframe) => ({ ...k, v: move(k.v) }));
  return move(base);
}

/** fill the frame, keeping what was in the middle of the old one in the middle */
function fill(c: Clip, m: MediaItem, from: Size, p: ProjectData) {
  const t = c.transform ?? {};
  const before = fitSize(c, m.width!, m.height!, from.width, from.height);
  const after = fitSize({ ...c, transform: { ...t, fit: 'cover' } }, m.width!, m.height!, p.width, p.height);
  const lowest = smallestScale(c);
  const scale = lowest < 1 ? (t.scale ?? 1) / lowest : (t.scale ?? 1);
  if (lowest < 1 && c.keyframes?.scale) c.keyframes.scale = c.keyframes.scale.map((k) => ({ ...k, v: round(k.v / lowest) }));
  const oldScale = t.scale ?? 1;
  const axis = (v: number, oldCanvas: number, newCanvas: number, oldPicture: number, newPicture: number) => {
    const offset = ((v - 0.5) * oldCanvas * (newPicture * scale)) / (oldPicture * oldScale) / newCanvas;
    // the edge of the picture never comes into the frame
    const room = Math.max(0, ((newPicture * Math.max(1, lowest)) / newCanvas - 1) / 2);
    return round(0.5 + clamp(offset, -room, room));
  };
  const x = remap(c, 'x', t.x ?? 0.5, (v) => axis(v, from.width, p.width, before.w, after.w));
  const y = remap(c, 'y', t.y ?? 0.5, (v) => axis(v, from.height, p.height, before.h, after.h));
  c.transform = { ...t, fit: 'cover', scale: round(scale), x, y };
  if (c.transform.scale === 1) delete c.transform.scale;
  if (x === 0.5) delete c.transform.x;
  if (y === 0.5) delete c.transform.y;
}

/** a small picture or a logo keeps its size and the side it sits on */
function inset(c: Clip, m: MediaItem, from: Size, p: ProjectData) {
  const t = c.transform ?? {};
  const before = fitSize(c, m.width!, m.height!, from.width, from.height);
  const after = fitSize(c, m.width!, m.height!, p.width, p.height);
  const oldScale = t.scale ?? 1;
  const wanted = (oldScale * (before.w / Math.min(from.width, from.height))) / (after.w / Math.min(p.width, p.height));
  const scale = Math.min(wanted, (0.9 * p.width) / after.w, (0.9 * p.height) / after.h);
  const k = scale / oldScale;
  if (c.keyframes?.scale) c.keyframes.scale = c.keyframes.scale.map((key) => ({ ...key, v: round(key.v * k) }));
  const axis = (v: number, oldCanvas: number, newCanvas: number, oldSize: number, newSize: number) => {
    const oldHalf = (oldSize * oldScale) / 2 / oldCanvas, half = (newSize * scale) / 2 / newCanvas;
    if (Math.abs(v - 0.5) < 0.02) return v;
    // the same distance in pixels from the side it is nearer to
    const gap = ((v < 0.5 ? v - oldHalf : 1 - v - oldHalf) * oldCanvas) / newCanvas;
    return round(clamp(v < 0.5 ? gap + half : 1 - gap - half, Math.min(half, 0.5), Math.max(1 - half, 0.5)));
  };
  const x = remap(c, 'x', t.x ?? 0.5, (v) => axis(v, from.width, p.width, before.w, after.w));
  const y = remap(c, 'y', t.y ?? 0.5, (v) => axis(v, from.height, p.height, before.h, after.h));
  c.transform = { ...t, scale: round(scale), x, y };
}

/** shrink and move a title until its whole block is inside the safe width */
function keepInside(t: Title, p: ProjectData, measure: Ctx) {
  const safe = SAFE * p.width;
  if ((t.maxWidth ?? 0.94) > SAFE) t.maxWidth = SAFE;
  // the longest word fits the line, instead of being cut in two
  const first = block(t, p, measure, safe);
  const words = t.text.split(/\s+/).filter(Boolean);
  const room = Math.min((t.maxWidth ?? SAFE) * p.width, safe - 2 * first.pad);
  const fitted = fitWords(measure, words, first.style, first.px, room);
  if (fitted < first.px) t.size = round(t.size * (fitted / first.px));
  const { width, pad } = block(t, p, measure, safe);
  if (pad) t.maxWidth = round(Math.min(t.maxWidth ?? SAFE, (safe - 2 * pad) / p.width));
  const half = width / 2 / p.width;
  const low = (1 - SAFE) / 2 + half;
  const place = (x: number) => (low <= 1 - low ? round(clamp(x, low, 1 - low)) : 0.5);
  t.x = place(t.x);
  if (t.keyframes?.x) t.keyframes.x = t.keyframes.x.map((k) => ({ ...k, v: place(k.v) }));
}

/**
 * Makes a project that already has its new width and height look right. `from` is the size
 * it had. With `respectLocks` items on locked tracks stay as they are.
 */
export function reframe(p: ProjectData, media: Media, from: Size, respectLocks = true): void {
  const locked = (track: string) => respectLocks && !!p.tracks?.[track]?.locked;
  const ratio = p.width / p.height / (from.width / from.height);
  const reshaped = !sameShape(from, p);
  const measure = measureCtx();
  for (const { clip, item, main, track } of pictures(p, media)) {
    if (locked(track)) continue;
    if (isFullFrame(clip, item, main)) fill(clip, item, from, p);
    else if (reshaped) inset(clip, item, from, p);
  }
  if (!locked('titles')) {
    for (const t of p.titles) {
      if (reshaped) t.size = round(clamp(t.size * clamp(Math.sqrt(ratio), 0.55, 1.8), 0.012, 1.2));
      keepInside(t, p, measure);
    }
  }
  if (!reshaped) return;
  const gentle = clamp(ratio ** 0.25, 0.75, 1.34);
  // captions wrap to the width by themselves; only their size follows the shape
  if (p.captions?.length && !locked('captions')) {
    const size = p.captionStyle?.size ?? DEFAULT_CAPTION_STYLE.size;
    p.captionStyle = { ...p.captionStyle, size: round(size * gentle) };
  }
  if (!locked('shapes')) {
    for (const s of p.shapes ?? []) {
      // bars and backgrounds that span the width stay as they are
      if (s.type === 'progress' || s.w >= 0.9) continue;
      const aspect = (s.w * from.width) / (s.h * from.height);
      s.w = round(clamp(s.w / gentle, 0.004, 0.9));
      s.h = round(clamp((s.w * p.width) / (aspect * p.height), 0.004, 3));
      s.x = round(clamp(s.x, Math.min(s.w / 2, 0.5), Math.max(1 - s.w / 2, 0.5)));
    }
  }
  const mark = p.watermark;
  if (mark) {
    const shape = shapeOf(media[mark.mediaId]);
    const corner = cornerOf(mark, shape, from);
    const scale = round(clamp(mark.scale / gentle, 0.02, 0.6));
    p.watermark = { ...mark, scale, ...(corner ? cornerPosition(corner, scale, shape, p) : {}) };
  }
}

/**
 * A copy of the open project in another shape, reframed, and opened: all of it, or one part
 * (asked for when something is marked or selected). The original is not touched. Returns
 * false when nothing was made.
 */
export async function makeVersion(width: number, height: number, part?: Part | 'whole'): Promise<boolean> {
  part ??= (await askPart(width, height)) ?? undefined;
  const { project, media, flush, toast } = useEditor.getState();
  if (!project || !part) return false;
  try {
    await flush();
    const source = useEditor.getState().project!;
    const data = part === 'whole' ? structuredClone(projectData(source)) : extractRange(projectData(source), media as MediaById, part.start, part.end);
    Object.assign(data, { width, height });
    reframe(data, media, source, false);
    const taken = new Set((await api.listProjects()).map((p) => p.name));
    const kind = height > width ? 'vertical' : aspectName(width, height);
    const base = `${source.name} (${part === 'whole' ? kind : height > width ? 'vertical short' : `${kind} part`})`;
    let name = base;
    for (let i = 2; taken.has(name); i++) name = `${base} ${i}`;
    const { playhead, inPoint, outPoint } = useEditor.getState();
    // a file deleted meanwhile must not stop the copy from being made
    const created = await api.createProject({ ...(await sendable(data)), name });
    savePref(`format:${created.id}`, true);
    await useEditor.getState().openProject(created.id);
    useEditor.getState().seek(part === 'whole' ? playhead : Math.max(0, playhead - part.start));
    // the copy is the same video, so what was marked in it still is
    if (part === 'whole') useEditor.getState().set({ inPoint, outPoint });
    const what = part === 'whole' ? '' : ` from ${clock(part.start)} to ${clock(part.end)}`;
    toast(`Made “${name}”${what}. Your original is unchanged. Drag the picture sideways to frame each clip.`, 'success');
    return true;
  } catch (e) {
    toast(e instanceof Error ? e.message : 'The copy could not be made.', 'error');
    return false;
  }
}
