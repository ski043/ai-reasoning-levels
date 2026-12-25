// Draws the timeline: rows, clips with their filmstrips and waveforms, the ruler, and on a
// second canvas the things that move all the time (playhead, guides, tooltips).
import { api } from '../api.ts';
import { duckLevel } from '../../../shared/audio/duck.ts';
import { clipDuration, fadeGain, keyframeValue, resolveTransitions, speedOf } from '../../../shared/timeline.ts';
import type { AudioClip, Caption, Clip, MediaItem, ProjectData, Shape, Title } from '../../../shared/types.ts';
import { fadeTargets } from '../state/ops.ts';
import type { AnyItem, ItemKind } from '../state/ops.ts';
import { rulerLabel, rulerSteps, shortDuration, timecode } from './format.ts';
import { RULER_H, boxRect, clipAreas, fadeHandle, rowY, timeX, transitionButton, transitionSize, volumeY, xTime } from './geometry.ts';
import type { Rect, View } from './geometry.ts';
import type { Box, Layout, Row } from './layout.ts';
import { peakGain, peakMax } from './media.ts';
import type { MediaCache } from './media.ts';
import type { Theme } from './theme.ts';

export interface Ghost {
  kind: ItemKind;
  item: AnyItem;
  start: number;
  end: number;
  /** where it would land; `y`/`h` in row coordinates */
  row: Row;
  /** why it cannot go there */
  blocked?: string;
}

export interface Hover {
  id?: string;
  part?: string;
  /** a cut without transition under the pointer */
  cut?: string;
  marker?: string;
}

export interface Scene {
  view: View;
  theme: Theme;
  project: ProjectData;
  media: Record<string, MediaItem>;
  layout: Layout;
  cache: MediaCache;
  selection: ReadonlySet<string>;
  selectedTransition: string | null;
  hover: Hover;
  duration: number;
  inPoint: number | null;
  outPoint: number | null;
  /** items being dragged: drawn faded at their old place */
  dim: ReadonlySet<string>;
  /** seconds to draw an item away from its real start (feedback while trimming) */
  offset: ReadonlyMap<string, number>;
  ghosts: Ghost[];
  /** time of the line showing where a main clip would be inserted */
  insertion: number | null;
  /** clip whose incoming cut a dragged transition would go to */
  dropCut: string | null;
  /** something is being dragged: show the places for new tracks */
  dragging: boolean;
  dropRow: Row | null;
  marquee: Rect | null;
  /** something is held over the area above the main track */
  over?: boolean;
  /** what "Tidy up" would cut, while its dialog is open */
  tidy?: { start: number; end: number }[];
}

export function font(t: Theme, size: number, kind: 'font' | 'fontSemi' | 'mono' = 'font'): string {
  return `${size}px ${t[kind]}`;
}

function roundRect(c: CanvasRenderingContext2D, r: Rect, radius: number) {
  c.beginPath();
  c.roundRect(r.x, r.y, r.w, r.h, Math.max(0, Math.min(radius, r.w / 2, r.h / 2)));
}

/** text cut off with an ellipsis; returns the width used */
function fitText(c: CanvasRenderingContext2D, text: string, x: number, y: number, max: number): number {
  if (max < 8) return 0;
  let width = c.measureText(text).width;
  if (width <= max) {
    c.fillText(text, x, y);
    return width;
  }
  let lo = 0, hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (c.measureText(`${text.slice(0, mid)}…`).width <= max) lo = mid;
    else hi = mid - 1;
  }
  if (!lo) return 0;
  const cut = `${text.slice(0, lo)}…`;
  width = c.measureText(cut).width;
  c.fillText(cut, x, y);
  return width;
}

const KIND_COLOR: Record<ItemKind, keyof Theme> = { clip: 'video', overlay: 'overlay', audio: 'audio', title: 'title', caption: 'caption', shape: 'shape' };

// ------------------------------------------------------------------ pictures

function drawFilm(c: CanvasRenderingContext2D, s: Scene, clip: Clip, m: MediaItem, area: Rect) {
  const { width } = s.view;
  const from = Math.max(area.x, 0), to = Math.min(area.x + area.w, width);
  if (to <= from) return;
  const strip = m.type === 'video' ? m.filmstrip : null;
  const aspect = strip ? strip.tileW / strip.tileH : m.width && m.height ? m.width / m.height : 16 / 9;
  const tile = Math.max(8, area.h * aspect);
  const speed = speedOf(clip);
  const length = clipDuration(clip);
  // asked for before the server has made it, the picture would only be a 404
  const poster = m.status === 'ready' || m.proxy ? api.mediaUrl(m.id, 'thumbnail') : null;
  // tiles start at the clip's start, so they stay put while scrolling
  for (let i = Math.floor((from - area.x) / tile); area.x + i * tile < to; i++) {
    const x = area.x + i * tile;
    let drawn = false;
    if (strip && strip.count > 0) {
      const local = Math.min(length, ((i + 0.5) * tile) / s.view.zoom);
      const n = Math.max(0, Math.min(strip.count - 1, Math.round((clip.in + local * speed) / strip.interval)));
      const per = strip.cols * strip.rows;
      const img = s.cache.picture(api.stripUrl(m.id, Math.floor(n / per)));
      if (img) {
        const k = n % per;
        c.drawImage(img, (k % strip.cols) * strip.tileW, Math.floor(k / strip.cols) * strip.tileH, strip.tileW, strip.tileH, x, area.y, tile + 0.5, area.h);
        drawn = true;
      }
    }
    if (!drawn && poster) {
      const img = s.cache.picture(poster);
      if (img) c.drawImage(img, x, area.y, tile + 0.5, area.h);
    }
  }
}

function volumeAt(clip: Clip | AudioClip, local: number): number {
  return keyframeValue(clip.keyframes?.volume, local, clip.volume);
}

/** `lower` is how much of the level ducking leaves at a moment of the item (1 = all) */
function drawWave(c: CanvasRenderingContext2D, s: Scene, clip: Clip | AudioClip, m: MediaItem, area: Rect, centred: boolean, silent: boolean, lower?: (local: number) => number) {
  const peaks = s.cache.peaks(m);
  if (!peaks) return;
  // quiet recordings are enlarged, so that speech can be seen whatever its level
  const show = peakGain(peaks);
  const offset = clip.soundFrom?.offset ?? 0;
  const from = Math.max(area.x, 0), to = Math.min(area.x + area.w, s.view.width);
  if (to <= from) return;
  const speed = speedOf(clip);
  const length = clipDuration(clip);
  const zoom = s.view.zoom;
  const step = 2;
  const loud = new Path2D(), soft = new Path2D();
  for (let x = area.x + Math.floor((from - area.x) / step) * step; x < to; x += step) {
    const local = (x - area.x) / zoom;
    const next = (x + step - area.x) / zoom;
    const to100 = (clip.in + offset + next * speed) * 100;
    if (to100 <= 0) continue;
    const v = peakMax(peaks, (clip.in + offset + local * speed) * 100, to100) / 255;
    if (v <= 0) continue;
    const gain = volumeAt(clip, local) * fadeGain(local, 0, length, clip.fadeIn, clip.fadeOut) * (lower ? lower(local) : 1);
    if (gain <= 0.004) continue;
    const h = Math.max(1, Math.pow(Math.min(1, v * show * gain), 0.8) * (area.h - 2));
    (v * gain > 1.02 ? loud : soft).rect(x, centred ? area.y + (area.h - h) / 2 : area.y + area.h - h, 1.4, h);
  }
  c.fillStyle = silent ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.62)';
  c.fill(soft);
  c.fillStyle = s.theme.warn;
  c.fill(loud);
}

// ------------------------------------------------------------------ items

function pill(c: CanvasRenderingContext2D, s: Scene, x: number, y: number, text: string, color: string, background = 'rgba(0,0,0,0.62)'): number {
  c.font = font(s.theme, 10, 'fontSemi');
  const w = c.measureText(text).width + 8;
  c.fillStyle = background;
  roundRect(c, { x, y, w, h: 13 }, 3);
  c.fill();
  c.fillStyle = color;
  c.fillText(text, x + 4, y + 10);
  return w + 3;
}

function speaker(c: CanvasRenderingContext2D, x: number, y: number, color: string) {
  c.fillStyle = 'rgba(0,0,0,0.62)';
  roundRect(c, { x, y, w: 17, h: 13 }, 3);
  c.fill();
  c.strokeStyle = color;
  c.fillStyle = color;
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(x + 3, y + 4.5);
  c.lineTo(x + 5.5, y + 4.5);
  c.lineTo(x + 8, y + 2.5);
  c.lineTo(x + 8, y + 10.5);
  c.lineTo(x + 5.5, y + 8.5);
  c.lineTo(x + 3, y + 8.5);
  c.closePath();
  c.fill();
  c.beginPath();
  c.moveTo(x + 10, y + 4.5);
  c.lineTo(x + 14, y + 8.5);
  c.moveTo(x + 14, y + 4.5);
  c.lineTo(x + 10, y + 8.5);
  c.stroke();
}

/** times (from the item's start) that carry a keyframe */
export function keyTimes(item: { keyframes?: Record<string, { t: number }[] | undefined> }): number[] {
  const out: number[] = [];
  for (const list of Object.values(item.keyframes ?? {})) for (const k of list ?? []) if (!out.some((t) => Math.abs(t - k.t) < 1e-3)) out.push(k.t);
  return out.sort((a, b) => a - b);
}

function diamond(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.beginPath();
  c.moveTo(x, y - r);
  c.lineTo(x + r, y);
  c.lineTo(x, y + r);
  c.lineTo(x - r, y);
  c.closePath();
}

function drawKeyframes(c: CanvasRenderingContext2D, s: Scene, box: Box, item: { keyframes?: Clip['keyframes'] }, r: Rect) {
  const length = box.end - box.start;
  for (const t of keyTimes(item)) {
    if (t < -1e-3 || t > length + 1e-3) continue;
    const x = r.x + t * s.view.zoom;
    if (x < -6 || x > s.view.width + 6) continue;
    diamond(c, x, r.y + r.h - 6, 4.5);
    c.fillStyle = s.theme.select;
    c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.7)';
    c.lineWidth = 1;
    c.stroke();
  }
}

function drawFades(c: CanvasRenderingContext2D, clip: Clip | AudioClip, r: Rect, zoom: number) {
  for (const edge of ['in', 'out'] as const) {
    const seconds = edge === 'in' ? clip.fadeIn : clip.fadeOut;
    if (!(seconds > 0)) continue;
    const w = Math.min(r.w, seconds * zoom);
    const x = edge === 'in' ? r.x : r.x + r.w;
    const dir = edge === 'in' ? 1 : -1;
    c.fillStyle = 'rgba(0,0,0,0.55)';
    c.beginPath();
    c.moveTo(x, r.y);
    c.lineTo(x + dir * w, r.y);
    c.quadraticCurveTo(x + dir * w * 0.3, r.y + r.h * 0.3, x, r.y + r.h);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.75)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(x + dir * w, r.y);
    c.quadraticCurveTo(x + dir * w * 0.3, r.y + r.h * 0.3, x, r.y + r.h);
    c.stroke();
  }
}

function drawVolume(c: CanvasRenderingContext2D, s: Scene, clip: Clip | AudioClip, area: Rect, active: boolean) {
  const kf = clip.keyframes?.volume;
  if (!active && !kf?.length) return;
  const length = clipDuration(clip);
  c.strokeStyle = s.theme.select;
  c.globalAlpha = active ? 0.95 : 0.6;
  c.lineWidth = 1.2;
  c.beginPath();
  if (kf?.length) {
    const sorted = [...kf].sort((a, b) => a.t - b.t);
    c.moveTo(area.x, volumeY(area, volumeAt(clip, 0)));
    // sample the curve so that eased segments look right
    for (const t of sorted) {
      if (t.t <= 0 || t.t >= length) continue;
      c.lineTo(area.x + t.t * s.view.zoom, volumeY(area, t.v));
    }
    c.lineTo(area.x + area.w, volumeY(area, volumeAt(clip, length)));
  } else {
    c.moveTo(area.x, volumeY(area, clip.volume));
    c.lineTo(area.x + area.w, volumeY(area, clip.volume));
  }
  c.stroke();
  if (kf?.length && active) {
    for (const k of kf) {
      if (k.t < -1e-3 || k.t > length + 1e-3) continue;
      c.beginPath();
      c.arc(area.x + k.t * s.view.zoom, volumeY(area, k.v), 3.5, 0, Math.PI * 2);
      c.fillStyle = s.theme.select;
      c.fill();
      c.strokeStyle = 'rgba(0,0,0,0.6)';
      c.stroke();
    }
  }
  c.globalAlpha = 1;
}

function status(m: MediaItem | undefined): { text: string; bad: boolean; still?: boolean } | null {
  if (!m) return { text: 'Missing file', bad: true };
  // only the previews are missing: the export reads the original
  if (m.status === 'failed') return { text: 'No preview', bad: false, still: true };
  if (m.status === 'processing') return { text: `Preparing ${Math.round((m.progress || 0) * 100)}%`, bad: false };
  return null;
}

function hatch(c: CanvasRenderingContext2D, r: Rect, width: number, color: string, gap = 9) {
  const from = Math.max(r.x, 0), to = Math.min(r.x + r.w, width);
  c.save();
  c.beginPath();
  c.rect(from, r.y, Math.max(0, to - from), r.h);
  c.clip();
  c.strokeStyle = color;
  c.lineWidth = 2;
  c.beginPath();
  for (let x = r.x + Math.floor((from - r.x - r.h) / gap) * gap; x < to + r.h; x += gap) {
    c.moveTo(x, r.y + r.h);
    c.lineTo(x + r.h, r.y);
  }
  c.stroke();
  c.restore();
}

function drawTimed(c: CanvasRenderingContext2D, s: Scene, box: Box, clip: Clip | AudioClip, r: Rect, active: boolean, named = true) {
  const m = s.media[clip.mediaId];
  const { theme } = s;
  // synced footage is heard, and drawn, from the other recording
  const heard = clip.soundFrom ? s.media[clip.soundFrom.mediaId] : m;
  const sound = !!clip.soundFrom || (!!m?.hasAudio && m.type !== 'image');
  const areas = clipAreas(r, box.row.type, sound);
  // silenced by its own mute button or by the track's
  const silent = !!clip.muted || !!s.project.tracks?.[box.row.key]?.muted;
  const vis = { x: Math.max(r.x, -4), y: r.y, w: 0, h: r.h };
  vis.w = Math.min(r.x + r.w, s.view.width + 4) - vis.x;
  c.fillStyle = theme[KIND_COLOR[box.kind]];
  roundRect(c, vis, 5);
  c.fill();
  if (areas.film && m && m.type !== 'audio') drawFilm(c, s, clip as Clip, m, areas.film);
  const music = box.kind === 'audio' && (clip as AudioClip).role === 'music' && !silent && box.id !== '__drop';
  const spans = music ? s.cache.ducking(s.project, s.media) : [];
  const amount = Math.min(1, s.project.ducking?.amount ?? 0);
  const lower = spans.length ? (local: number) => 1 - amount * duckLevel(spans, clip.start + local) : undefined;
  if (areas.wave && heard && sound) {
    if (box.row.type !== 'audio') {
      c.fillStyle = box.row.type === 'main' ? 'rgba(0,0,0,0.42)' : 'rgba(0,0,0,0.55)';
      c.fillRect(vis.x, areas.wave.y, vis.w, areas.wave.h);
    }
    drawWave(c, s, clip, heard, areas.wave, box.row.type === 'audio', silent, lower);
  }
  // the outline of something still to be dropped has no file to report on
  const state = box.id === '__drop' ? null : status(m);
  if (state && !state.still) {
    c.fillStyle = state.bad ? 'rgba(255,77,94,0.28)' : 'rgba(0,0,0,0.3)';
    c.fillRect(vis.x, r.y, vis.w, r.h);
    if (!state.bad) hatch(c, r, s.view.width, 'rgba(255,255,255,0.12)');
  }
  drawFades(c, clip, r, s.view.zoom);
  if (areas.wave && lower) drawDucked(c, s, clip, areas.wave, lower);
  if (areas.wave && sound && !silent) drawVolume(c, s, clip, areas.wave, active);

  // name, badges and length; the label stays in view while the clip scrolls past
  // the corners belong to the fade handles: the text keeps clear of them
  const corner = r.w > 90 ? 16 : 5;
  const left = Math.max(r.x + corner, 5);
  const right = r.x + r.w - corner;
  if (right - left > 14) {
    let x = left;
    // below the fade handles, which sit on the top edge
    const y = r.y + 6;
    const name = clip.label || m?.name || 'Clip';
    c.font = font(theme, 11, 'fontSemi');
    const max = right - left;
    const length = shortDuration(clipDuration(clip));
    const speed = speedOf(clip);
    const punched = !!(clip as Clip).punch;
    const more = (clip as Clip).extraSound?.length ?? 0;
    const extras = (speed !== 1 ? 30 : 0) + (clip.muted ? 20 : 0) + (state ? 70 : 0) + (punched ? 40 : 0) + (clip.soundFrom ? 30 : 0) + (more ? 50 : 0);
    const nameWidth = named || active ? Math.min(c.measureText(name).width, Math.max(0, max - extras - 8)) : 0;
    if (nameWidth > 10) {
      c.fillStyle = 'rgba(0,0,0,0.52)';
      roundRect(c, { x: x - 3, y: y - 1, w: nameWidth + 7, h: 13 }, 3);
      c.fill();
      c.fillStyle = '#ffffff';
      fitText(c, name, x, y + 9, nameWidth + 0.5);
      x += nameWidth + 7;
    }
    if (speed !== 1 && right - x > 24) x += pill(c, s, x, y - 1, `${+speed.toFixed(2)}×`, theme.select);
    if (clip.muted && right - x > 18) {
      speaker(c, x, y - 1, theme.text1);
      x += 20;
    }
    if (state && right - x > 40) x += pill(c, s, x, y - 1, state.text, state.bad ? theme.danger : theme.text1);
    if (punched && right - x > 34) x += pill(c, s, x, y - 1, 'Punch', theme.select);
    if (clip.soundFrom && right - x > 24) x += pill(c, s, x, y - 1, 'Mic', theme.text1);
    if (more && right - x > 46) x += pill(c, s, x, y - 1, `+${more} sound`, theme.text1);
    const fx = clip as Clip;
    if ((fx.color || fx.look || (fx.effects && Object.values(fx.effects).some(Boolean)) || fx.chroma) && right - x > 24) x += pill(c, s, x, y - 1, 'FX', theme.text1);
    c.font = font(theme, 10, 'mono');
    const lw = c.measureText(length).width;
    if (right - lw > x + 8 && r.w > 70) {
      const lx = Math.min(right, s.view.width - 5) - lw - 3;
      if (lx > x + 4) {
        c.fillStyle = 'rgba(0,0,0,0.52)';
        roundRect(c, { x: lx - 3, y: y - 1, w: lw + 6, h: 13 }, 3);
        c.fill();
        c.fillStyle = theme.text1;
        c.fillText(length, lx, y + 9);
      }
    }
  }
}

/** the level the music really plays at, dipping wherever someone speaks */
function drawDucked(c: CanvasRenderingContext2D, s: Scene, clip: Clip | AudioClip, area: Rect, lower: (local: number) => number) {
  const from = Math.max(area.x, 0), to = Math.min(area.x + area.w, s.view.width);
  if (to <= from) return;
  c.strokeStyle = s.theme.accent;
  c.lineWidth = 1.5;
  c.beginPath();
  for (let x = from; ; x += 3) {
    const at = Math.min(x, to);
    const local = (at - area.x) / s.view.zoom;
    const y = volumeY(area, volumeAt(clip, local) * lower(local));
    if (at === from) c.moveTo(at, y);
    else c.lineTo(at, y);
    if (at >= to) break;
  }
  c.stroke();
}

function itemText(box: Box, item: AnyItem): string {
  if (box.kind === 'title') return (item as Title).text.replace(/\s+/g, ' ').trim() || 'Empty title';
  if (box.kind === 'caption') return (item as Caption).text || 'Empty caption';
  const type = (item as Shape).type;
  return type === 'rect' ? 'Rectangle' : type === 'progress' ? 'Progress bar' : type[0].toUpperCase() + type.slice(1);
}

function drawBar(c: CanvasRenderingContext2D, s: Scene, box: Box, item: Title | Caption | Shape, r: Rect) {
  const { theme } = s;
  const vis = { x: Math.max(r.x, -4), y: r.y, w: 0, h: r.h };
  vis.w = Math.min(r.x + r.w, s.view.width + 4) - vis.x;
  c.fillStyle = theme[KIND_COLOR[box.kind]];
  roundRect(c, vis, 4);
  c.fill();
  // entrance and exit animations show as ramps
  const anim = item as Title;
  c.fillStyle = 'rgba(255,255,255,0.2)';
  for (const [a, x, dir] of [[anim.animIn, r.x, 1], [anim.animOut, r.x + r.w, -1]] as const) {
    if (!a || !(a.duration > 0)) continue;
    const w = Math.min(r.w, a.duration * s.view.zoom);
    c.beginPath();
    c.moveTo(x, r.y + r.h);
    c.lineTo(x + dir * w, r.y + r.h);
    c.lineTo(x + dir * w, r.y + r.h - 6);
    c.closePath();
    c.fill();
  }
  const left = Math.max(r.x, 0) + 6;
  c.fillStyle = '#ffffff';
  c.font = font(theme, 11);
  fitText(c, itemText(box, item), left, r.y + r.h / 2 + 4, r.x + r.w - 6 - left);
}

export function itemOf(p: ProjectData, box: { id: string; kind: ItemKind }): AnyItem | undefined {
  const list = box.kind === 'clip' ? p.clips : box.kind === 'overlay' ? p.overlays : box.kind === 'audio' ? p.audio : box.kind === 'title' ? p.titles : box.kind === 'caption' ? p.captions : p.shapes;
  return (list as AnyItem[] | undefined)?.find((x) => x.id === box.id);
}

/** fast lookup for one draw pass */
/**
 * Pieces cut from one file that follow each other are named once, on the first piece that
 * has room for it on screen.
 */
function repeatedNames(s: Scene, items: Map<string, AnyItem>): Set<string> {
  const quiet = new Set<string>();
  const runs = new Map<Row, { end: number; media: string; named: boolean }>();
  for (const box of s.layout.boxes) {
    if (box.kind !== 'clip' && box.kind !== 'overlay' && box.kind !== 'audio') continue;
    const item = items.get(box.id) as Clip | undefined;
    if (!item) continue;
    let run = runs.get(box.row);
    if (!run || Math.abs(run.end - box.start) > 1e-3 || run.media !== item.mediaId || item.label) {
      runs.set(box.row, (run = { end: box.end, media: item.mediaId, named: false }));
    }
    run.end = box.end;
    if (run.named) quiet.add(box.id);
    else {
      const r = boxRect(s.view, box);
      run.named = Math.min(r.x + r.w, s.view.width) - Math.max(r.x, 0) > 70;
    }
  }
  return quiet;
}

function itemMap(p: ProjectData): Map<string, AnyItem> {
  const map = new Map<string, AnyItem>();
  for (const list of [p.clips, p.overlays, p.audio, p.titles, p.captions, p.shapes]) for (const x of (list ?? []) as AnyItem[]) map.set(x.id, x);
  return map;
}

export function drawItem(c: CanvasRenderingContext2D, s: Scene, box: Box, item: AnyItem, r: Rect, active: boolean, named = true) {
  c.save();
  roundRect(c, { x: Math.max(r.x, -6), y: r.y, w: Math.min(r.x + r.w, s.view.width + 6) - Math.max(r.x, -6), h: r.h }, 5);
  c.clip();
  if (box.kind === 'clip' || box.kind === 'overlay' || box.kind === 'audio') drawTimed(c, s, box, item as Clip, r, active, named);
  else drawBar(c, s, box, item as Title, r);
  drawKeyframes(c, s, box, item as Clip, r);
  c.restore();
}

/** selection frame, trim handles and fade handles */
function drawChrome(c: CanvasRenderingContext2D, s: Scene, box: Box, item: AnyItem, r: Rect, picked: boolean, hovered: boolean) {
  const { theme } = s;
  const color = picked ? theme.select : 'rgba(255,255,255,0.55)';
  c.strokeStyle = color;
  c.lineWidth = picked ? 2 : 1;
  const inset = picked ? 1 : 0.5;
  roundRect(c, { x: r.x + inset, y: r.y + inset, w: Math.max(1, r.w - inset * 2), h: r.h - inset * 2 }, 4);
  c.stroke();
  if (r.w > 16) {
    for (const x of [r.x, r.x + r.w - 6]) {
      c.fillStyle = picked ? theme.select : 'rgba(255,255,255,0.75)';
      roundRect(c, { x, y: r.y, w: 6, h: r.h }, 3);
      c.fill();
      c.fillStyle = 'rgba(0,0,0,0.55)';
      c.fillRect(x + 2.5, r.y + r.h / 2 - 5, 1, 10);
    }
  }
  if ((box.kind === 'clip' || box.kind === 'overlay' || box.kind === 'audio') && r.w > 34) {
    const clip = item as Clip;
    for (const edge of ['in', 'out'] as const) {
      // none where one repeat of looped music goes on into the next
      if (fadeTargets(s.project, [box.id], edge)[0] !== box.id) continue;
      const h = fadeHandle(r, edge, edge === 'in' ? clip.fadeIn : clip.fadeOut, s.view.zoom);
      const hot = hovered && s.hover.part === `fade-${edge}`;
      c.beginPath();
      c.arc(h.x, h.y, hot ? 5.5 : 4.2, 0, Math.PI * 2);
      c.fillStyle = hot ? theme.select : '#ffffff';
      c.fill();
      c.strokeStyle = 'rgba(0,0,0,0.65)';
      c.lineWidth = 1.2;
      c.stroke();
    }
  }
}

// ------------------------------------------------------------------ transitions

function drawTransitions(c: CanvasRenderingContext2D, s: Scene, row: Row) {
  const { theme, view } = s;
  const y = rowY(view, row);
  for (const tr of resolveTransitions(s.project.clips)) {
    if (s.dim.has(tr.b.id)) continue;
    const off = s.offset.get(tr.b.id) ?? 0;
    const x = timeX(view, tr.at + off);
    const half = (tr.duration / 2) * view.zoom;
    if (x + half < 0 || x - half > view.width) continue;
    const picked = s.selectedTransition === tr.b.id;
    c.fillStyle = picked ? 'rgba(255,197,61,0.28)' : 'rgba(255,255,255,0.16)';
    c.beginPath();
    c.moveTo(x - half, y);
    c.lineTo(x + half, y + row.h);
    c.lineTo(x + half, y);
    c.lineTo(x - half, y + row.h);
    c.closePath();
    c.fill();
    c.strokeStyle = picked ? theme.select : 'rgba(255,255,255,0.5)';
    c.lineWidth = 1;
    c.strokeRect(x - half + 0.5, y + 0.5, half * 2 - 1, row.h - 1);
    const size = picked ? 18 : transitionSize(view, clipDuration(tr.a), clipDuration(tr.b));
    const b = transitionButton(view, tr.at + off, row, size);
    c.fillStyle = picked ? theme.select : '#ffffff';
    roundRect(c, b, Math.min(4, size / 3));
    c.fill();
    if (size < 18) continue;
    c.fillStyle = picked ? '#000000' : '#14161b';
    c.beginPath();
    c.moveTo(b.x + 4, b.y + 4);
    c.lineTo(b.x + 9, b.y + 9);
    c.lineTo(b.x + 4, b.y + 14);
    c.moveTo(b.x + 14, b.y + 4);
    c.lineTo(b.x + 9, b.y + 9);
    c.lineTo(b.x + 14, b.y + 14);
    c.fill();
  }
  const cut = s.dropCut ?? s.hover.cut;
  const clip = cut ? s.project.clips.find((x) => x.id === cut) : undefined;
  if (clip) {
    const b = transitionButton(view, clip.start, row);
    if (s.dropCut) {
      c.strokeStyle = theme.accent;
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(b.x + 9, y - 3);
      c.lineTo(b.x + 9, y + row.h + 3);
      c.stroke();
    }
    c.beginPath();
    c.arc(b.x + 9, b.y + 9, 9, 0, Math.PI * 2);
    c.fillStyle = s.hover.part === 'add-transition' || s.dropCut ? theme.accent : 'rgba(20,22,27,0.92)';
    c.fill();
    c.strokeStyle = '#ffffff';
    c.lineWidth = 1.5;
    c.stroke();
    c.beginPath();
    c.moveTo(b.x + 5, b.y + 9);
    c.lineTo(b.x + 13, b.y + 9);
    c.moveTo(b.x + 9, b.y + 5);
    c.lineTo(b.x + 9, b.y + 13);
    c.stroke();
  }
}

// ------------------------------------------------------------------ the whole picture

function drawGrid(c: CanvasRenderingContext2D, s: Scene) {
  const { view } = s;
  const { major } = rulerSteps(view.zoom, s.project.fps);
  c.fillStyle = 'rgba(255,255,255,0.035)';
  for (let i = Math.max(0, Math.floor(xTime(view, 0) / major)); ; i++) {
    const x = timeX(view, i * major);
    if (x > view.width) break;
    c.fillRect(Math.round(x), RULER_H, 1, view.height - RULER_H);
  }
}

function drawRows(c: CanvasRenderingContext2D, s: Scene) {
  const { view, theme, layout } = s;
  for (const row of layout.rows) {
    const y = rowY(view, row);
    if (y > view.height || y + row.h < RULER_H) continue;
    if (row.type === 'new-overlay' || row.type === 'new-audio') {
      const zone = row.type === 'new-audio' || s.dragging;
      if (!zone) continue;
      const hot = s.dropRow?.type === row.type;
      if (s.dragging) {
        c.fillStyle = hot ? 'rgba(255,106,77,0.16)' : 'rgba(255,255,255,0.025)';
        c.fillRect(0, y, view.width, row.h);
        c.setLineDash([5, 4]);
        c.strokeStyle = hot ? theme.accent : theme.line2;
        c.lineWidth = 1;
        c.strokeRect(-1, y + 0.5, view.width + 2, row.h - 1);
        c.setLineDash([]);
      }
      c.fillStyle = hot ? theme.accent : theme.text3;
      c.font = font(theme, 10.5);
      if (row.type === 'new-audio') {
        const empty = !s.project.audio.length;
        c.fillText(s.dragging ? 'Drop here for a new sound track' : empty ? 'Drop music or sound here' : '', 14, y + row.h / 2 + 4);
      } else c.fillText('New track above', 14, y + row.h - 3);
      continue;
    }
    c.fillStyle = row.type === 'main' ? theme.bg2 : 'rgba(255,255,255,0.028)';
    c.fillRect(0, y, view.width, row.h);
    if (s.dropRow === row) {
      c.fillStyle = 'rgba(255,106,77,0.09)';
      c.fillRect(0, y, view.width, row.h);
    }
  }
}

function drawRange(c: CanvasRenderingContext2D, s: Scene, top: number, height: number, strong: boolean) {
  const { view, inPoint, outPoint, theme } = s;
  if (inPoint === null && outPoint === null) return;
  const a = timeX(view, inPoint ?? 0);
  const b = timeX(view, outPoint ?? Math.max(s.duration, inPoint ?? 0));
  c.fillStyle = strong ? 'rgba(255,106,77,0.35)' : 'rgba(255,106,77,0.07)';
  c.fillRect(a, top, Math.max(0, b - a), height);
  c.fillStyle = theme.accent;
  if (inPoint !== null) {
    c.fillRect(Math.round(a), top, 1.5, height);
    if (strong) c.fillRect(a, top, 6, 3);
  }
  if (outPoint !== null) {
    c.fillRect(Math.round(b) - 1, top, 1.5, height);
    if (strong) c.fillRect(b - 6, top, 6, 3);
  }
}

function drawRuler(c: CanvasRenderingContext2D, s: Scene) {
  const { view, theme, project } = s;
  c.fillStyle = theme.bg1;
  c.fillRect(0, 0, view.width, RULER_H);
  drawRange(c, s, 0, RULER_H, true);
  const { major, minor } = rulerSteps(view.zoom, project.fps);
  c.font = font(theme, 10, 'mono');
  const first = Math.max(0, Math.floor(xTime(view, -100) / minor));
  for (let i = first; ; i++) {
    const t = i * minor;
    const x = timeX(view, t);
    if (x > view.width + 4) break;
    const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
    c.fillStyle = isMajor ? theme.text3 : theme.line2;
    c.fillRect(Math.round(x), isMajor ? RULER_H - 9 : RULER_H - 5, 1, isMajor ? 9 : 5);
    if (isMajor) {
      c.fillStyle = theme.text2;
      c.fillText(rulerLabel(t, major, project.fps), Math.round(x) + 4, 13);
    }
  }
  c.fillStyle = theme.line;
  c.fillRect(0, RULER_H - 1, view.width, 1);
  for (const m of project.markers ?? []) {
    const x = timeX(view, m.t);
    if (x < -80 || x > view.width + 8) continue;
    const hot = s.hover.marker === m.id;
    c.fillStyle = m.color ?? theme.ok;
    c.beginPath();
    c.moveTo(x - 5, RULER_H - 12);
    c.lineTo(x + 5, RULER_H - 12);
    c.lineTo(x + 5, RULER_H - 5);
    c.lineTo(x, RULER_H - 0.5);
    c.lineTo(x - 5, RULER_H - 5);
    c.closePath();
    c.fill();
    if (hot) {
      c.strokeStyle = '#ffffff';
      c.lineWidth = 1.5;
      c.stroke();
    }
    if (m.label) {
      c.font = font(theme, 10, 'fontSemi');
      const w = Math.min(90, c.measureText(m.label).width);
      c.fillStyle = theme.bg1;
      c.fillRect(x + 6, RULER_H - 13, w + 4, 11);
      c.fillStyle = m.color ?? theme.ok;
      fitText(c, m.label, x + 8, RULER_H - 4, 90);
    }
  }
}

export function drawScene(c: CanvasRenderingContext2D, s: Scene) {
  const { view, theme, layout, project } = s;
  c.fillStyle = theme.bg1;
  c.fillRect(0, 0, view.width, view.height);
  c.textBaseline = 'alphabetic';
  c.textAlign = 'left';

  c.save();
  c.beginPath();
  c.rect(0, RULER_H, view.width, view.height - RULER_H);
  c.clip();
  drawRows(c, s);
  drawGrid(c, s);
  const top = layout.rows.find((r) => r.type === 'main');
  if (s.over && top) {
    // everything above the main track takes B-roll: show that whole area as one target
    const h = rowY(view, top) - RULER_H - 2;
    c.fillStyle = 'rgba(255,255,255,0.045)';
    c.fillRect(0, RULER_H, view.width, h);
    c.fillStyle = theme.text3;
    c.font = font(theme, 11);
    c.textAlign = 'right';
    c.fillText('Drop here to lay it over the video (B-roll)', view.width - 10, RULER_H + 14);
    c.textAlign = 'left';
  }
  drawRange(c, s, RULER_H, view.height - RULER_H, false);

  const items = itemMap(project);
  const flags = project.tracks ?? {};
  const later: (() => void)[] = [];
  let mainRow: Row | undefined;
  const quiet = repeatedNames(s, items);
  for (const box of layout.boxes) {
    const item = items.get(box.id);
    if (!item) continue;
    const off = s.offset.get(box.id) ?? 0;
    const r = boxRect(view, box, off);
    if (r.x > view.width || r.x + r.w < 0 || r.y > view.height || r.y + r.h < RULER_H) continue;
    const picked = s.selection.has(box.id);
    const hovered = s.hover.id === box.id;
    const hidden = !!flags[box.row.key]?.hidden || (box.row.type === 'audio' && !!flags[box.row.key]?.muted);
    const paint = () => {
      c.globalAlpha = s.dim.has(box.id) ? 0.3 : hidden ? 0.4 : off < 0 ? 0.85 : 1;
      drawItem(c, s, box, item, r, picked || hovered, !quiet.has(box.id));
      c.globalAlpha = 1;
    };
    // a clip being pulled over its neighbour is drawn on top
    if (off < 0) later.push(paint);
    else paint();
    if (picked || hovered) later.push(() => drawChrome(c, s, box, item, r, picked, hovered));
    else if (r.w > 3) {
      // a hairline between neighbours
      c.fillStyle = theme.bg0;
      c.fillRect(r.x + r.w - 1, r.y, 1, r.h);
    }
  }
  for (const paint of later) paint();

  mainRow = layout.rows.find((r) => r.type === 'main');
  if (mainRow) drawTransitions(c, s, mainRow);

  if (!project.clips.length && !project.audio.length && !project.overlays?.length && mainRow && !s.ghosts.length) {
    const y = rowY(view, mainRow);
    c.fillStyle = theme.text2;
    c.textAlign = 'center';
    c.font = font(theme, 13, 'fontSemi');
    c.fillText('Drag videos, photos or music here', view.width / 2, y + mainRow.h / 2 - 2);
    c.fillStyle = theme.text3;
    c.font = font(theme, 11.5);
    c.fillText('from the library or straight from your computer', view.width / 2, y + mainRow.h / 2 + 16);
    c.textAlign = 'left';
  }

  for (const row of layout.rows) {
    const f = flags[row.key];
    if (!f?.locked) continue;
    hatch(c, { x: 0, y: rowY(view, row), w: view.width, h: row.h }, view.width, 'rgba(0,0,0,0.35)', 11);
  }

  for (const g of s.ghosts) {
    const box: Box = { id: g.item.id, kind: g.kind, row: g.row, start: g.start, end: g.end };
    const r = boxRect(view, box);
    c.globalAlpha = g.blocked ? 0.35 : 0.78;
    drawItem(c, s, box, g.item, r, false);
    c.globalAlpha = 1;
    c.setLineDash([4, 3]);
    c.strokeStyle = g.blocked ? theme.danger : theme.select;
    c.lineWidth = 1.5;
    roundRect(c, { x: r.x + 0.75, y: r.y + 0.75, w: Math.max(1, r.w - 1.5), h: r.h - 1.5 }, 4);
    c.stroke();
    c.setLineDash([]);
  }

  if (s.insertion !== null && mainRow) {
    const x = timeX(view, s.insertion);
    const y = rowY(view, mainRow);
    c.fillStyle = theme.accent;
    c.fillRect(x - 1.5, y - 6, 3, mainRow.h + 12);
    for (const [ty, d] of [[y - 7, 1], [y + mainRow.h + 7, -1]]) {
      c.beginPath();
      c.moveTo(x - 6, ty);
      c.lineTo(x + 6, ty);
      c.lineTo(x, ty + d * 7);
      c.closePath();
      c.fill();
    }
  }

  // where the video ends
  if (s.duration > 0) {
    const x = Math.round(timeX(view, s.duration)) + 0.5;
    if (x > 0 && x < view.width) {
      c.setLineDash([2, 5]);
      c.strokeStyle = theme.text3;
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x, RULER_H);
      c.lineTo(x, view.height);
      c.stroke();
      c.setLineDash([]);
    }
  }

  // what "Tidy up" is about to cut
  for (const range of s.tidy ?? []) {
    const x = timeX(view, range.start), w = Math.max(1.5, (range.end - range.start) * view.zoom);
    if (x > view.width || x + w < 0) continue;
    c.fillStyle = 'rgba(255,77,94,0.34)';
    c.fillRect(x, RULER_H, w, view.height - RULER_H);
  }

  if (s.marquee) {
    const m = s.marquee;
    c.fillStyle = 'rgba(255,197,61,0.12)';
    c.fillRect(m.x, m.y, m.w, m.h);
    c.strokeStyle = theme.select;
    c.lineWidth = 1;
    c.strokeRect(m.x + 0.5, m.y + 0.5, m.w, m.h);
  }
  c.restore();
  drawRuler(c, s);
}

export interface Cursorline {
  playhead: number;
  /** where the pointer hovers */
  skim: number | null;
  snapLine: number | null;
  blade: { time: number; y: number; h: number; all: boolean } | null;
  tooltip: { x: number; y: number; lines: string[] } | null;
}

export function drawOverlay(c: CanvasRenderingContext2D, view: View, theme: Theme, fps: number, o: Cursorline) {
  c.clearRect(0, 0, view.width, view.height);
  c.textBaseline = 'alphabetic';
  c.textAlign = 'left';
  if (o.skim !== null) {
    const x = Math.round(timeX(view, o.skim)) + 0.5;
    c.strokeStyle = 'rgba(255,255,255,0.32)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x, view.height);
    c.stroke();
    const text = timecode(o.skim, fps);
    c.font = font(theme, 10, 'mono');
    const w = c.measureText(text).width + 8;
    const tx = Math.min(view.width - w, Math.max(0, x - w / 2));
    c.fillStyle = theme.bg4;
    roundRect(c, { x: tx, y: 2, w, h: 14 }, 3);
    c.fill();
    c.fillStyle = theme.text1;
    c.fillText(text, tx + 4, 12.5);
  }
  if (o.blade) {
    const x = Math.round(timeX(view, o.blade.time)) + 0.5;
    c.strokeStyle = theme.accent;
    c.lineWidth = 1.5;
    c.setLineDash(o.blade.all ? [] : [4, 2]);
    c.beginPath();
    c.moveTo(x, o.blade.all ? RULER_H : o.blade.y - 4);
    c.lineTo(x, o.blade.all ? view.height : o.blade.y + o.blade.h + 4);
    c.stroke();
    c.setLineDash([]);
  }
  if (o.snapLine !== null) {
    const x = Math.round(timeX(view, o.snapLine)) + 0.5;
    c.strokeStyle = theme.select;
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x, view.height);
    c.stroke();
  }
  const x = Math.round(timeX(view, o.playhead)) + 0.5;
  if (x >= -8 && x <= view.width + 8) {
    c.strokeStyle = 'rgba(0,0,0,0.5)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(x, 8);
    c.lineTo(x, view.height);
    c.stroke();
    c.strokeStyle = theme.accent;
    c.lineWidth = 1.5;
    c.stroke();
    c.fillStyle = theme.accent;
    c.beginPath();
    c.moveTo(x - 6.5, 1);
    c.lineTo(x + 6.5, 1);
    c.lineTo(x + 6.5, 9);
    c.lineTo(x, 16);
    c.lineTo(x - 6.5, 9);
    c.closePath();
    c.fill();
  }
  if (o.tooltip) {
    const { lines } = o.tooltip;
    c.font = font(theme, 11, 'mono');
    const w = Math.max(...lines.map((l) => c.measureText(l).width)) + 14;
    const h = lines.length * 15 + 7;
    const tx = Math.max(2, Math.min(view.width - w - 2, o.tooltip.x + 12));
    let ty = o.tooltip.y - h - 10;
    if (ty < 2) ty = o.tooltip.y + 18;
    c.fillStyle = 'rgba(12,13,16,0.95)';
    roundRect(c, { x: tx, y: ty, w, h }, 5);
    c.fill();
    c.strokeStyle = theme.line2;
    c.lineWidth = 1;
    c.stroke();
    c.fillStyle = theme.text1;
    lines.forEach((l, i) => c.fillText(l, tx + 7, ty + 15 + i * 15));
  }
}
