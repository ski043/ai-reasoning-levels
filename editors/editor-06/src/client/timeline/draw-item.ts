// The inside of an item on a canvas: filmstrip, waveform, fades and the volume line. Only for the part in sight.
import { evalKeyframes, fadeAt, hasCurve, legsIn, localOf, sourceAt, speedAt, speedRange } from '@shared/timing';
import type { AnyItem, Clip, MediaItem } from '@shared/types';
import { beatTimes, lengthOf } from './facts';
import { gainToHeight } from './gain';
import type { Parts } from './layout';
import { levelBetween, waveformOf } from './peaks';
import { posterOf, thumbAt, type Thumb } from './thumbs';

export interface Drawing {
  c: CanvasRenderingContext2D;
  item: AnyItem;
  media: MediaItem | undefined;
  parts: Parts;
  height: number;
  /** Drawn part: seconds from the start of the item. */
  from: number; to: number;
  pps: number;
  /** An edge with a transition ignores its fade. */
  joinedIn: boolean; joinedOut: boolean;
  colors: ItemColors;
}
export interface ItemColors { wave: string; line: string; shade: string }

export function drawItem(d: Drawing): void {
  if (d.parts.film && d.media) drawFilm(d, d.parts.film);
  if (d.parts.wave && d.media) drawWave(d, d.parts.wave);
  if (d.parts.film && d.parts.film[1] >= ROOM_FOR_SPEED && hasCurve(d.item as Clip)) drawSpeed(d, d.parts.film);
  drawFades(d);
  if (d.parts.wave) drawVolume(d, d.parts.wave);
}

// ---------------------------------------------------------------- pictures

function drawFilm(d: Drawing, [top, height]: [number, number]): void {
  const { c, media, from, to, pps } = d, it = d.item as Clip;
  const aspect = media!.width && media!.height ? Math.min(3, Math.max(0.4, media!.width / media!.height)) : 16 / 9;
  const w = Math.max(12, height * aspect), still = media!.type === 'image';
  // Pictures keep their place in the file, so trimming the start uncovers them instead of moving them along.
  // With a speed curve they keep their place at its second point.
  const origin = still ? 0 : hasCurve(it) ? legsIn(it)[1].local : localOf(it, 0);
  const shift = ((origin * pps) % w + w) % w;
  const x0 = from * pps, x1 = to * pps;
  for (let x = shift + Math.floor((x0 - shift) / w) * w; x < x1; x += w) {
    const middle = Math.min(lengthOf(it), Math.max(0, (x + w / 2) / pps));
    const t = still ? posterOf(media!.id) : thumbAt(media!, nearestSecond(it, sourceAt(it, middle)));
    if (t) cover(c, t, x - x0, top, w, height);
  }
}

/** There is one picture per second. The one next to the middle of the tile, if possible one that is really used. */
function nearestSecond(it: Clip, source: number): number {
  const second = Math.round(source), first = Math.ceil(it.in - 1e-6), last = Math.floor(it.out - 1e-6);
  return first <= last ? Math.min(last, Math.max(first, second)) : Math.round(it.in);
}

function cover(c: CanvasRenderingContext2D, t: Thumb, x: number, y: number, w: number, h: number): void {
  const s = Math.max(w / t.w, h / t.h), sw = w / s, sh = h / s;
  // A hair wider, so no gap shows between two pictures.
  c.drawImage(t.image, t.x + (t.w - sw) / 2, t.y + (t.h - sh) / 2, sw, sh, x, y, w + 0.5, h);
}

/** Height of pictures from which on a line over them can be read. */
const ROOM_FOR_SPEED = 22;

/** How fast the item runs, over its pictures. Twice as fast is always the same step up. */
function drawSpeed(d: Drawing, [top, height]: [number, number]): void {
  const { c, from, to, pps } = d, it = d.item as Clip, width = (to - from) * pps;
  const [slowest, fastest] = speedRange(it), low = Math.log(slowest) - 0.2, range = Math.log(fastest) + 0.2 - low;
  const y = (local: number) => top + 3 + (1 - (Math.log(speedAt(it, local)) - low) / range) * (height - 6);
  const line = new Path2D(), corners = legsIn(it).map((l) => (l.local - from) * pps).filter((x) => x > 0 && x < width);
  line.moveTo(0, y(from));
  for (const x of [...Array.from({ length: Math.floor(width / 3) }, (_, i) => 3 * (i + 1)), ...corners, width].sort((a, b) => a - b)) line.lineTo(x, y(from + x / pps));
  c.lineJoin = 'round';
  // The dark line below it keeps it apart from bright pictures.
  c.strokeStyle = d.colors.shade; c.lineWidth = 3.5; c.stroke(line);
  c.strokeStyle = d.colors.line; c.lineWidth = 1; c.stroke(line);
}

// ---------------------------------------------------------------- sound

const volumeAt = (it: Clip, local: number): number => { const k = it.keyframes?.volume; return k?.length ? evalKeyframes(k, local) : it.volume; };

function drawWave(d: Drawing, [top, height]: [number, number]): void {
  const { c, from, to, pps } = d, it = d.item as Clip, data = waveformOf(d.media!.id), bottom = top + height;
  if (!data) { c.fillStyle = d.colors.wave; c.globalAlpha = 0.5; c.fillRect(0, bottom - 1, (to - from) * pps, 1); c.globalAlpha = 1; return; }
  const scale = c.getTransform().a, step = 1 / scale, n = Math.ceil((to - from) * pps * scale), len = lengthOf(it);
  const fadeIn = d.joinedIn ? 0 : it.fadeIn, fadeOut = d.joinedOut ? 0 : it.fadeOut;
  const peaks = new Float32Array(n), means = new Float32Array(n), level: [number, number] = [0, 0];
  for (let i = 0; i < n; i++) {
    const t0 = from + (i * step) / pps, t1 = t0 + step / pps;
    const a = sourceAt(it, t0), b = sourceAt(it, t1), gain = volumeAt(it, t0) * fadeAt(t0, len, fadeIn, fadeOut);
    levelBetween(data, Math.min(a, b), Math.max(a, b), level);
    // Quiet speech has to be visible next to loud music.
    peaks[i] = Math.min(1, level[0] * gain) ** 0.65 * (height - 1);
    means[i] = Math.min(1, level[1] * gain) ** 0.65 * (height - 1);
  }
  c.fillStyle = d.colors.wave;
  for (const [values, alpha] of [[peaks, 0.5], [means, 1]] as const) {
    c.globalAlpha = alpha;
    c.beginPath();
    c.moveTo(0, bottom);
    for (let i = 0; i < n; i++) { const y = bottom - Math.max(0.5, values[i]); c.lineTo(i * step, y); c.lineTo((i + 1) * step, y); }
    c.lineTo(n * step, bottom);
    c.fill();
  }
  c.globalAlpha = 1;
  drawBeats(d, top);
}

function drawBeats(d: Drawing, top: number): void {
  const beats = beatTimes(d.item);
  if (beats.length < 2 || ((beats[beats.length - 1] - beats[0]) / (beats.length - 1)) * d.pps < 5) return;
  d.c.fillStyle = d.colors.line;
  d.c.globalAlpha = 0.55;
  for (const t of beats) { const local = t - d.item.start; if (local >= d.from && local <= d.to) d.c.fillRect((local - d.from) * d.pps, top, 1, 4); }
  d.c.globalAlpha = 1;
}

function drawVolume(d: Drawing, zone: [number, number]): void {
  const { c, from, to, pps } = d, it = d.item as Clip, list = it.keyframes?.volume ?? [];
  const y = (v: number) => volumeY(zone, v), x = (t: number) => (t - from) * pps;
  c.strokeStyle = d.colors.line;
  c.lineWidth = 1;
  c.beginPath();
  if (!list.length) { c.moveTo(0, y(it.volume)); c.lineTo(x(to), y(it.volume)); }
  else {
    // Curves between keyframes get a point every few pixels.
    const width = x(to);
    c.moveTo(0, y(volumeAt(it, from)));
    for (let px = 3; px < width; px += 3) c.lineTo(px, y(volumeAt(it, from + px / pps)));
    c.lineTo(width, y(volumeAt(it, to)));
  }
  c.stroke();
  c.fillStyle = d.colors.line;
  let last = -Infinity;
  for (const k of list) {
    const at = x(k.t);
    if (at < -4 || at > x(to) + 4 || at - last < 5) continue;
    last = at;
    c.beginPath();
    c.arc(at, y(k.v), 2.5, 0, 2 * Math.PI);
    c.fill();
  }
}
/** Height of the volume line, on half pixels so it stays sharp. */
export const volumeY = ([top, height]: [number, number], v: number): number => Math.round(top + 2 + (1 - gainToHeight(v)) * (height - 4)) + 0.5;
export const volumeNow = volumeAt;

// ---------------------------------------------------------------- fades

function drawFades(d: Drawing): void {
  const { c, from, pps, parts, height } = d, it = d.item as Clip, len = lengthOf(it);
  const [top, h] = parts.film ?? parts.wave ?? [0, height], bottom = top + h;
  const shade = (edge: number, inner: number) => {
    c.beginPath();
    c.moveTo(edge, bottom);
    c.lineTo(edge, top);
    c.lineTo(inner, top);
    c.closePath();
    c.fillStyle = d.colors.shade;
    c.fill();
    c.beginPath();
    c.moveTo(edge, bottom);
    c.lineTo(inner, top);
    c.strokeStyle = d.colors.line;
    c.lineWidth = 1;
    c.stroke();
  };
  if (it.fadeIn > 0 && !d.joinedIn) shade(-from * pps, (it.fadeIn - from) * pps);
  if (it.fadeOut > 0 && !d.joinedOut) shade((len - from) * pps, (len - it.fadeOut - from) * pps);
}
