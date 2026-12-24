// Draws the timeline: ruler, tracks, clips with thumbnails and waveforms.
import type { AudioClip, Clip, MediaItem, ProjectData, Title } from '../../shared/model.ts';
import { expand, type Peaks } from '../../shared/peaks.ts';
import { areAdjacent } from '../../shared/layers.ts';
import { clamp, clipDuration, fadeEnvelope, formatClock, formatTimecode, keyframeValue, sortByStart, sourceTimeAt, speedOf } from '../../shared/time.ts';
import { PAD, RULER, tickStep, type Box, type Layout, type Row } from './layout.ts';
import { poster, sprite, waveform, type Sprite } from './assets.ts';

export interface Ghost {
  row: string;
  start: number;
  end: number;
  /** An insertion line instead of a box. */
  insert?: boolean;
}

export interface View {
  width: number;
  height: number;
  scrollLeft: number;
  scrollTop: number;
  pps: number;
  /** Vertical offset while dragging, so that rows do not jump under the pointer. */
  shift: number;
  selection: Set<string>;
  transition: string | null;
  hover: string | null;
  snap: number | null;
  marquee: { x0: number; y0: number; x1: number; y1: number } | null;
  ghost: Ghost | null;
  markIn: number | null;
  markOut: number | null;
}

export const timeToX = (t: number, v: View) => PAD + t * v.pps - v.scrollLeft;
export const xToTime = (x: number, v: View) => (x + v.scrollLeft - PAD) / v.pps;
export const rowTop = (row: Row, v: View) => RULER + row.y - v.scrollTop + v.shift;

const FONT = '500 11px Inter, system-ui, sans-serif';
const COLORS = {
  ruler: '#13151a',
  rulerLine: '#262a33',
  rulerText: '#7d8494',
  row: '#171a20',
  rowMain: '#1a1d24',
  accent: '#ff7a45',
  snap: '#ffd23f',
};

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(0, w), h, Math.min(r, Math.max(0, w) / 2));
}

/** Where the waveform of an item is drawn inside its box. */
export function waveArea(box: Box, v: View, media: MediaItem | undefined): { y: number; h: number } | null {
  const y = rowTop(box.row, v);
  if (box.row.kind === 'audio') return { y: y + 15, h: box.row.h - 17 };
  if ((box.row.kind === 'main' || box.row.kind === 'overlay') && media?.type === 'video' && media.hasAudio) {
    const h = box.row.kind === 'main' ? 22 : 14;
    return { y: y + box.row.h - h - 1, h };
  }
  return null;
}

/** The y position of the volume line. */
export function volumeY(area: { y: number; h: number }, volume: number): number {
  return area.y + area.h - (clamp(volume, 0, 2) / 2) * area.h;
}

function drawWave(
  ctx: CanvasRenderingContext2D,
  c: Clip | AudioClip,
  peaks: Peaks,
  x: number,
  w: number,
  area: { y: number; h: number },
  v: View,
  color: string,
  centered: boolean,
): void {
  const from = Math.max(0, Math.floor(x));
  const to = Math.min(v.width, Math.ceil(x + w));
  const speed = speedOf(c);
  const duration = clipDuration(c);
  const volume = c.muted ? 0.12 : c.volume;
  ctx.fillStyle = color;
  const { data, rate, count } = peaks;
  for (let px = from; px < to; px++) {
    const local = xToTime(px, v) - c.start;
    if (local < 0 || local > duration) continue;
    const s0 = c.reversed ? c.out - local * speed : c.in + local * speed;
    const step = (speed / v.pps) * (c.reversed ? -1 : 1);
    const lo = Math.min(s0, s0 + step);
    const hi = Math.max(s0, s0 + step);
    const i0 = Math.max(0, Math.floor(lo * rate));
    const i1 = Math.min(count, Math.max(i0 + 1, Math.ceil(hi * rate)));
    let peak = 0;
    for (let i = i0; i < i1; i++) peak = Math.max(peak, data[i * 3], data[i * 3 + 1]);
    if (!peak) continue;
    const gain = keyframeValue(c.keyframes?.volume, local, volume) * fadeEnvelope(local, duration, c.fadeIn, c.fadeOut);
    const h = Math.min(area.h, Math.max(0.6, Math.sqrt(Math.min(1, expand(peak) * gain)) * area.h));
    ctx.fillRect(px, centered ? area.y + (area.h - h) / 2 : area.y + area.h - h, 1, h);
  }
}

function drawFilm(
  ctx: CanvasRenderingContext2D,
  c: Clip,
  media: MediaItem,
  x: number,
  w: number,
  y: number,
  h: number,
  v: View,
): void {
  let strip: Sprite | null = null;
  let still: ImageBitmap | null = null;
  if (media.type === 'video' && media.ready?.thumbs) strip = sprite(media.id);
  if (!strip && (media.ready?.poster || media.type === 'image')) still = poster(media.id);
  if (!strip && !still) return;
  const aspect = strip ? strip.width / strip.height : still!.width / still!.height;
  const tw = Math.max(8, h * aspect);
  const first = Math.max(0, Math.floor((-x) / tw));
  const last = Math.min(Math.ceil(w / tw), Math.ceil((v.width - x) / tw));
  for (let k = first; k < last; k++) {
    const tx = x + k * tw;
    if (strip) {
      const mid = xToTime(tx + Math.min(tw, x + w - tx) / 2, v);
      const src = sourceTimeAt(c, clamp(mid, c.start, c.start + clipDuration(c)));
      const i = clamp(Math.floor(src / strip.interval), 0, strip.count - 1);
      ctx.drawImage(strip.image, (i % strip.columns) * strip.width, Math.floor(i / strip.columns) * strip.height, strip.width, strip.height, tx, y, tw, h);
    } else ctx.drawImage(still!, tx, y, tw, h);
  }
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, color = '#fff', bg = 'rgba(8,9,12,0.62)'): void {
  if (maxWidth < 22 || !text) return;
  ctx.font = FONT;
  let shown = text;
  while (shown.length > 1 && ctx.measureText(shown).width > maxWidth - 10) shown = shown.slice(0, -2);
  if (shown !== text) shown = `${shown.trimEnd()}…`;
  const width = Math.min(maxWidth, ctx.measureText(shown).width + 10);
  if (bg) {
    ctx.fillStyle = bg;
    rounded(ctx, x, y, width, 15, 4);
    ctx.fill();
  }
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(shown, x + 5, y + 8);
}

function badges(c: Clip | AudioClip): string {
  const list: string[] = [];
  if (c.speed && c.speed !== 1) list.push(`${Number(c.speed.toFixed(2))}×`);
  if (c.reversed) list.push('reversed');
  if (c.muted) list.push('muted');
  return list.join(' · ');
}

function drawFades(ctx: CanvasRenderingContext2D, box: Box, x: number, w: number, y: number, v: View): void {
  const item = box.item as Clip | Title;
  const { fadeIn = 0, fadeOut = 0 } = item;
  const h = box.row.h;
  const duration = box.end - box.start;
  for (const [seconds, side] of [
    [fadeIn, 'in'],
    [fadeOut, 'out'],
  ] as const) {
    if (!seconds) continue;
    const fw = Math.min(seconds, duration) * v.pps;
    const corner = side === 'in' ? x : x + w;
    const tip = side === 'in' ? x + fw : x + w - fw;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.moveTo(corner, y);
    ctx.lineTo(tip, y);
    ctx.lineTo(corner, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(corner, y + h);
    ctx.lineTo(tip, y);
    ctx.stroke();
  }
}

export function fadeHandles(box: Box, v: View): { in: { x: number; y: number }; out: { x: number; y: number } } {
  const item = box.item as Clip | Title;
  const y = rowTop(box.row, v) + 4;
  const x = timeToX(box.start, v);
  const w = (box.end - box.start) * v.pps;
  return {
    in: { x: x + Math.max(8, Math.min(w - 8, (item.fadeIn ?? 0) * v.pps)), y },
    out: { x: x + w - Math.max(8, Math.min(w - 8, (item.fadeOut ?? 0) * v.pps)), y },
  };
}

function keyframeTimes(item: Clip | AudioClip | Title): number[] {
  const times = new Set<number>();
  for (const list of Object.values(item.keyframes ?? {})) for (const k of list ?? []) times.add(k.t);
  return [...times].sort((a, b) => a - b);
}

function drawBox(ctx: CanvasRenderingContext2D, box: Box, data: ProjectData, media: Record<string, MediaItem>, v: View): void {
  const x = timeToX(box.start, v);
  const w = Math.max(1, (box.end - box.start) * v.pps - 1);
  if (x > v.width || x + w < 0) return;
  const y = rowTop(box.row, v);
  const h = box.row.h;
  const selected = v.selection.has(box.id);
  const hovered = v.hover === box.id;
  ctx.save();
  rounded(ctx, x, y, w, h, 6);
  ctx.clip();

  if (box.kind === 'title') {
    const t = box.item as Title;
    ctx.fillStyle = t.caption ? '#4b3f8f' : t.shape ? '#7a3d73' : '#5a48c4';
    ctx.fillRect(x, y, w, h);
    const text = t.shape ? `Shape · ${t.shape.type}` : t.text.replace(/\s+/g, ' ');
    label(ctx, text, Math.max(x + 2, 2), y + (h - 15) / 2, x + w - Math.max(x + 2, 2), '#fff', '');
  } else {
    const c = box.item as Clip;
    const m = media[c.mediaId];
    const isAudio = box.kind === 'audio';
    const music = c.tag === 'music';
    ctx.fillStyle = isAudio ? (music ? '#3d3018' : '#123b33') : '#262b35';
    ctx.fillRect(x, y, w, h);
    const area = waveArea(box, v, m);
    if (m && !isAudio) drawFilm(ctx, c, m, x, w, y, h - (area ? area.h + 1 : 0), v);
    if (area && !isAudio) {
      ctx.fillStyle = '#0f2a3a';
      ctx.fillRect(x, area.y, w, area.h + 1);
    }
    if (area && m?.ready?.peaks) {
      const peaks = waveform(m.id);
      if (peaks) drawWave(ctx, c, peaks, x, w, area, v, isAudio ? (music ? '#e7a83f' : '#55d6ae') : '#59b8ee', isAudio);
    }
    const badge = badges(c);
    const name = c.name ?? m?.name ?? 'Missing file';
    const left = Math.max(x + 4, 4);
    label(ctx, badge ? `${name}  ·  ${badge}` : name, left, y + 3, x + w - left - 3);
    if (!m) {
      ctx.fillStyle = 'rgba(255,80,80,0.25)';
      ctx.fillRect(x, y, w, h);
    } else if (m.status === 'processing') {
      label(ctx, `Preparing ${Math.round((m.progress ?? 0) * 100)}%`, left, y + h - 19, x + w - left - 3, '#ffd23f');
    }
    if (area && (isAudio || selected || hovered) && !c.keyframes?.volume) {
      const vy = volumeY(area, c.muted ? 0 : c.volume);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, Math.round(vy) + 0.5);
      ctx.lineTo(x + w, Math.round(vy) + 0.5);
      ctx.stroke();
    }
  }
  drawFades(ctx, box, x, w, y, v);
  if (data.tracks?.[box.row.key]?.hidden) {
    ctx.fillStyle = 'rgba(14,15,18,0.6)';
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();

  ctx.lineWidth = selected ? 2 : 1;
  ctx.strokeStyle = selected ? COLORS.accent : hovered ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.12)';
  rounded(ctx, x + (selected ? 0 : 0.5), y + (selected ? 0 : 0.5), w - (selected ? 0 : 1), h - (selected ? 0 : 1), 6);
  ctx.stroke();

  // Trim grips on the selection.
  if (selected && w > 16) {
    ctx.fillStyle = COLORS.accent;
    for (const gx of [x + 1, x + w - 6]) {
      rounded(ctx, gx, y + 1, 5, h - 2, 3);
      ctx.fill();
    }
    ctx.fillStyle = '#1b0f08';
    for (const gx of [x + 3, x + w - 4]) ctx.fillRect(gx, y + h / 2 - 7, 1, 14);
  }

  for (const t of selected ? keyframeTimes(box.item) : []) {
    const kx = x + t * v.pps;
    if (kx < x - 4 || kx > x + w + 4) continue;
    ctx.save();
    ctx.translate(kx, y + h - 7);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#ffd23f';
    ctx.strokeStyle = '#1a1a1a';
    ctx.fillRect(-3.5, -3.5, 7, 7);
    ctx.strokeRect(-3.5, -3.5, 7, 7);
    ctx.restore();
  }

  if ((selected || hovered) && w > 30) {
    const handles = fadeHandles(box, v);
    for (const p of [handles.in, handles.out]) {
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y + 1, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}

export interface Join {
  id: string;
  /** Time of the cut. */
  at: number;
  duration: number;
}

/** Cuts between touching main clips, with their transition if any. */
export function joins(data: ProjectData): Join[] {
  const clips = sortByStart(data.clips);
  const out: Join[] = [];
  for (let i = 1; i < clips.length; i++) {
    if (areAdjacent(clips[i - 1], clips[i], data.fps)) out.push({ id: clips[i].id, at: clips[i].start, duration: clips[i].transition?.duration ?? 0 });
  }
  return out;
}

function drawTransitions(ctx: CanvasRenderingContext2D, data: ProjectData, layout: Layout, v: View): void {
  const row = layout.rows.find((r) => r.kind === 'main')!;
  const y = rowTop(row, v);
  for (const join of joins(data)) {
    if (!join.duration) continue;
    const cx = timeToX(join.at, v);
    const half = Math.max(9, (join.duration / 2) * v.pps);
    if (cx + half < 0 || cx - half > v.width) continue;
    const selected = v.transition === join.id;
    const mid = y + row.h / 2 - 6;
    ctx.fillStyle = selected ? 'rgba(255,122,69,0.35)' : 'rgba(255,255,255,0.16)';
    rounded(ctx, cx - half, y + 2, half * 2, row.h - 4, 4);
    ctx.fill();
    ctx.fillStyle = selected ? COLORS.accent : '#f4f5f8';
    rounded(ctx, cx - 11, mid - 9, 22, 18, 5);
    ctx.fill();
    ctx.fillStyle = selected ? '#1b0f08' : '#14161b';
    ctx.beginPath();
    ctx.moveTo(cx - 6, mid - 5);
    ctx.lineTo(cx, mid);
    ctx.lineTo(cx - 6, mid + 5);
    ctx.moveTo(cx + 6, mid - 5);
    ctx.lineTo(cx, mid);
    ctx.lineTo(cx + 6, mid + 5);
    ctx.fill();
  }
}

function drawRuler(ctx: CanvasRenderingContext2D, data: ProjectData, v: View): void {
  ctx.fillStyle = COLORS.ruler;
  ctx.fillRect(0, 0, v.width, RULER);
  ctx.fillStyle = COLORS.rulerLine;
  ctx.fillRect(0, RULER - 1, v.width, 1);

  if (v.markIn !== null || v.markOut !== null) {
    const a = timeToX(v.markIn ?? 0, v);
    const b = v.markOut !== null ? timeToX(v.markOut, v) : v.width;
    ctx.fillStyle = 'rgba(255,122,69,0.22)';
    ctx.fillRect(a, 0, Math.max(2, b - a), RULER - 1);
    ctx.fillStyle = COLORS.accent;
    ctx.fillRect(a, 0, 2, RULER - 1);
    if (v.markOut !== null) ctx.fillRect(b - 2, 0, 2, RULER - 1);
  }

  const step = tickStep(v.pps, data.fps);
  const minor = step / (step >= 1 ? 5 : Math.max(1, Math.round(step * data.fps)));
  ctx.font = '500 10.5px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  const first = Math.floor(Math.max(0, xToTime(0, v)) / step) * step;
  for (let t = first; timeToX(t, v) < v.width; t += step) {
    const x = Math.round(timeToX(t, v)) + 0.5;
    ctx.fillStyle = '#4a505e';
    ctx.fillRect(x, RULER - 10, 1, 9);
    for (let k = 1; minor > 0 && k * minor < step - 1e-9; k++) {
      const mx = Math.round(timeToX(t + k * minor, v)) + 0.5;
      ctx.fillStyle = '#2e323c';
      ctx.fillRect(mx, RULER - 5, 1, 4);
    }
    ctx.fillStyle = COLORS.rulerText;
    ctx.fillText(step < 1 ? formatTimecode(t, data.fps) : formatClock(Math.round(t)), x + 4, 10);
  }

  for (const marker of data.markers ?? []) {
    const x = timeToX(marker.time, v);
    if (x < -8 || x > v.width + 8) continue;
    ctx.fillStyle = marker.color ?? '#4fd1a5';
    ctx.beginPath();
    ctx.moveTo(x - 5, RULER - 13);
    ctx.lineTo(x + 5, RULER - 13);
    ctx.lineTo(x + 5, RULER - 7);
    ctx.lineTo(x, RULER - 2);
    ctx.lineTo(x - 5, RULER - 7);
    ctx.fill();
  }
}

export function drawTimeline(
  ctx: CanvasRenderingContext2D,
  data: ProjectData,
  media: Record<string, MediaItem>,
  layout: Layout,
  v: View,
): void {
  ctx.clearRect(0, 0, v.width, v.height);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, RULER, v.width, v.height - RULER);
  ctx.clip();
  for (const row of layout.rows) {
    const y = rowTop(row, v);
    ctx.fillStyle = row.kind === 'main' ? COLORS.rowMain : COLORS.row;
    ctx.fillRect(0, y, v.width, row.h);
    const empty = !layout.boxes.some((b) => b.row === row);
    if (empty) {
      ctx.fillStyle = '#4b5162';
      ctx.font = FONT;
      ctx.textBaseline = 'middle';
      const hint = row.kind === 'main' ? 'Drop videos and pictures here' : row.kind === 'audio' ? 'Drop music or sound here' : row.kind === 'title' ? 'Titles and captions appear here' : '';
      ctx.fillText(hint, Math.max(12, PAD + 4 - v.scrollLeft), y + row.h / 2);
    }
  }
  for (const box of layout.boxes) drawBox(ctx, box, data, media, v);
  drawTransitions(ctx, data, layout, v);

  for (const row of layout.rows) {
    if (!data.tracks?.[row.key]?.locked) continue;
    const y = rowTop(row, v);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y, v.width, row.h);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 3;
    for (let x = -row.h; x < v.width; x += 14) {
      ctx.beginPath();
      ctx.moveTo(x, y + row.h);
      ctx.lineTo(x + row.h, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  const ghost = v.ghost;
  if (ghost) {
    const row = layout.rows.find((r) => r.key === ghost.row) ?? layout.rows.find((r) => r.kind === 'main')!;
    const y = rowTop(row, v);
    const x = timeToX(ghost.start, v);
    if (ghost.insert) {
      ctx.fillStyle = COLORS.accent;
      ctx.fillRect(x - 1.5, y - 2, 3, row.h + 4);
    } else {
      ctx.fillStyle = 'rgba(255,122,69,0.2)';
      ctx.strokeStyle = COLORS.accent;
      ctx.setLineDash([5, 3]);
      ctx.lineWidth = 1.5;
      rounded(ctx, x, y + 1, (ghost.end - ghost.start) * v.pps, row.h - 2, 6);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  ctx.restore();

  drawRuler(ctx, data, v);

  if (v.snap !== null) {
    ctx.fillStyle = COLORS.snap;
    ctx.fillRect(Math.round(timeToX(v.snap, v)), 0, 1, v.height);
  }
  if (v.marquee) {
    const m = v.marquee;
    ctx.fillStyle = 'rgba(255,122,69,0.14)';
    ctx.strokeStyle = 'rgba(255,122,69,0.8)';
    ctx.lineWidth = 1;
    ctx.fillRect(Math.min(m.x0, m.x1), Math.min(m.y0, m.y1), Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0));
    ctx.strokeRect(Math.min(m.x0, m.x1) + 0.5, Math.min(m.y0, m.y1) + 0.5, Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0));
  }
}
