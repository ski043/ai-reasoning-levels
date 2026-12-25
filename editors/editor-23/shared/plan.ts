// The render plan: for one instant of a project, the list of things to draw.
// Both the browser (WebGL2) and the server (CPU) execute this plan, so layout, timing,
// transforms, fades, transitions and animations cannot differ between preview and export.
//
// ---- How a backend must draw a plan -------------------------------------------------
// Coordinates are output pixels, origin top left. Colours are straight sRGB 0..1.
//  1. If `transition` is null: draw `base`. Otherwise draw `transition.from` and
//     `transition.to` into two separate buffers and combine them (see below).
//  2. Draw `layers` in order (bottom to top) over the result. The watermark is the last one.
// A punch-in (Clip.punch) is nothing a backend has to know about: it only narrows `src`.
// Drawing a Group: fill the whole buffer with `fill`, draw its layers in order, then
// multiply the buffer's RGB by `dim` (fade from/to black).
//
// Drawing a MediaLayer. For the centre of output pixel (x+0.5, y+0.5):
//   q = rotate(-rotation) * (pixel - (cx, cy));  lu = q.x / w + 0.5;  lv = q.y / h + 0.5
//   covered when 0 <= lu < 1 and 0 <= lv < 1 (1px antialiasing on rotated edges is optional)
//   if lu > reveal: not drawn
//   flipH: lu = 1 - lu;  flipV: lv = 1 - lv;  mirror: if lu > 0.5: lu = 1 - lu
//   pixelate > 0: lu = (floor(lu*w/pixelate + 0.001)+0.5)*pixelate/w   (same for lv with h)
//   glitch > 0: band = floor(lv*32), step = floor(frame/2);
//       if hash3(band, step, 7) < glitch*0.5: lu += (hash3(band, step, 13) - 0.5)*0.3*glitch
//   source uv = (src.x + lu*src.w, src.y + lv*src.h); sample bilinear, clamped to the crop
//   chromatic c > 0 (px): red is sampled at lu + c/w, blue at lu - c/w
//   sharpen s > 0: col += s*0.8*(4*col - left - right - up - down), neighbours `sharpenStep`
//       output px away (1 project px, so a smaller preview shows what the export will)
//   chroma key: (cb, cr) of BT.709 for pixel and key; d = distance between them;
//       lo = similarity*0.4; hi = lo + smoothness*0.3 + 0.001; alpha *= smoothstep(lo, hi, d)
//       spill: the key's dominant channel (g or b) is mixed towards
//       min(channel, max(other two)) by `spill`
//   grade: 3D LUT from color.ts buildLut(grade), tetrahedral or trilinear interpolation
//   vignette v > 0: d = length((lu-0.5, lv-0.5))*1.41421356;
//       col *= 1 - v*0.85*smoothstep(0.35, 1.05, d)
//   grain g > 0: col += (hash3(x, y, frame) - 0.5) * g * 0.25
//   shape mask: signed distance `sd` (px, negative inside) to the rounded rectangle
//       w x h with `cornerRadius`, or to the ellipse when `ellipse`;
//       coverage = feather > 0 ? smoothstep(0, feather, -sd) : clamp(0.5 - sd, 0, 1)
//       (without radius, ellipse and feather the rectangle is simply fully covered)
//   border: where -sd < border.width the colour is border.color
//   shadow (drawn first, under the layer): sd2 = sd of the pixel moved by (-dx, -dy);
//       a = shadow.opacity * (1 - smoothstep(-blur, blur, sd2)) * opacity, colour shadow.color
//   final alpha = source alpha * coverage * opacity; composite with `blend`.
//   blur > 0: gaussian with sigma `blur` (output px) applied to the SOURCE image with clamped
//       edges before the sampling above (sigma in source px = blur * src.w*sourceWidth / w).
//
// Drawing a RasterLayer: rasterise `raster` into a transparent raster.width x raster.height
// canvas, then draw that bitmap as a rectangle w x h centred on (cx, cy) with rotation,
// flips, reveal, opacity and blend as above. blur > 0 blurs it with transparent edges.
//
// Blend modes follow the W3C compositing formulas; 'add' is min(1, a + b).
//
// ---- Transitions (p = progress 0..1; A = from, B = to; u, v = pixel centre / size) -----
//   dissolve   mix(A, B, p)
//   fadeBlack  p < .5 ? A*(1-2p) : B*(2p-1)
//   fadeWhite  p < .5 ? mix(A, white, 2p) : mix(white, B, 2p-1)
//   wipeLeft   u > 1-p ? B : A          wipeRight  u < p ? B : A
//   wipeUp     v > 1-p ? B : A          wipeDown   v < p ? B : A
//   slideLeft  u < 1-p ? A(u+p, v) : B(u-1+p, v)     slideRight u > p ? A(u-p, v) : B(u+1-p, v)
//   slideUp    v < 1-p ? A(u, v+p) : B(u, v-1+p)     slideDown  v > p ? A(u, v-p) : B(u, v+1-p)
//   zoom       A sampled at (uv-.5)/(1+0.6p)+.5, B at (uv-.5)/(1.6-0.6p)+.5,
//              mix by smoothstep(0.2, 0.8, p)
//   circle     r = p * half diagonal (px); B where distance from centre < r (1px soft edge)
//   blur       A blurred sigma p*0.03*height, B sigma (1-p)*0.03*height, mix by p
//   spin       angle A = p*PI/2, B = (p-1)*PI/2; scale A = 1+p, B = 2-p; samples outside the
//              frame are mirrored back in; rotate in pixel space; mix by smoothstep(0, 1, p)
//   whip       e = easeInOutCubic(p); slideLeft with e, plus horizontal box blur of width
//              (1-|2p-1|)*0.12*width
//   glitch     band = floor(v*24), step = floor(p*12); pick B if hash3(band, step, 3) < p;
//              u += (hash3(band, step, 5)-.5)*0.2*(1-|2p-1|); red sampled at u+0.02*(1-|2p-1|),
//              blue at u-0.02*(1-|2p-1|); u clamped to 0..1
// Samples are taken bilinearly and clamped unless said otherwise.
// ------------------------------------------------------------------------------------
import { gradeParams, readColor, solidColor, toHex } from './color.ts';
import type { GradeParams } from './color.ts';
import { DEFAULT_FONT } from './fonts.ts';
import { joinWords, layoutText, shapeRaster, textRaster } from './raster.ts';
import type { Ctx, Raster, TextDrawState } from './raster.ts';
import { clipDuration, clipEnd, ease, fadeGain, frameAt, isActive, keyframeValue, resolveTransitions, sourceFrameIndex, sourceTime } from './timeline.ts';
import type {
  Anim, AnimType, BlendMode, Caption, CaptionStyle, Clip, MediaInfo, MediaType, OverlayClip,
  ProjectData, Shape, Title, TransitionType,
} from './types.ts';

export type LayerRole = 'main' | 'backdrop' | 'overlay' | 'shape' | 'caption' | 'title' | 'watermark';

/** itemId of the watermark's layer: it is not an item of the timeline */
export const WATERMARK_ID = '@watermark';

export interface LayerBase {
  /** id of the timeline item this layer comes from */
  itemId: string;
  role: LayerRole;
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number; // degrees, clockwise
  flipH: boolean;
  flipV: boolean;
  opacity: number;
  blend: BlendMode;
  blur: number;
  reveal: number; // 1 = whole layer
}

export interface ChromaParams {
  r: number; g: number; b: number;
  similarity: number; smoothness: number; spill: number;
}

export interface MediaLayer extends LayerBase {
  kind: 'media';
  mediaId: string;
  mediaType: MediaType;
  /** index on the media's conform frame grid (0 for images) */
  frameIndex: number;
  sourceTime: number;
  src: { x: number; y: number; w: number; h: number };
  grade: GradeParams | null;
  chroma: ChromaParams | null;
  sharpen: number;
  sharpenStep: number; // distance of the sharpened neighbours in output px
  vignette: number;
  grain: number;
  pixelate: number; // block size in output px, 0 = off
  chromatic: number; // px
  glitch: number;
  mirror: boolean;
  cornerRadius: number; // px
  ellipse: boolean;
  feather: number; // px
  border: { width: number; color: string } | null;
  shadow: { blur: number; dx: number; dy: number; color: string; opacity: number } | null;
}

export interface RasterLayer extends LayerBase {
  kind: 'raster';
  raster: Raster;
}

export type Layer = MediaLayer | RasterLayer;

export interface Group {
  fill: string;
  layers: Layer[];
  dim: number;
}

export interface FramePlan {
  width: number;
  height: number;
  time: number;
  frame: number;
  base: Group;
  transition: { type: TransitionType; progress: number; from: Group; to: Group } | null;
  layers: Layer[];
}

export type MediaMap = Record<string, MediaInfo | undefined> | Map<string, MediaInfo>;

/** deterministic noise, identical on CPU and GPU (GLSL: the same uint arithmetic) */
export function hash3(x: number, y: number, z: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 1440662683)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h & 0xffffff) / 16777216;
}

export function parseHex(color: string): [number, number, number] {
  let h = color.trim().replace('#', '');
  if (h.length <= 4) h = [...h].map((c) => c + c).join('');
  const n = (i: number) => (parseInt(h.slice(i, i + 2), 16) || 0) / 255;
  return [n(0), n(2), n(4)];
}

/** the frame around a clip; a colour that shows nothing means no frame */
function borderOf(clip: Clip, H: number): MediaLayer['border'] {
  const b = clip.border;
  if (!b || !(b.width > 0) || readColor(b.color)?.[3] === 0) return null;
  return { width: b.width * H, color: toHex(readColor(b.color) ?? [1, 1, 1]) };
}

/** the shadow of a clip, the colour's own transparency counted into its strength */
function shadowOf(clip: Clip, H: number): MediaLayer['shadow'] {
  const s = clip.shadow;
  if (!s || !(s.opacity > 0)) return null;
  const c = readColor(s.color) ?? [0, 0, 0, 1];
  return c[3] > 0 ? { blur: s.blur * H, dx: s.dx * H, dy: s.dy * H, color: toHex(c), opacity: s.opacity * c[3] } : null;
}

interface AnimState {
  opacity: number;
  dx: number;
  dy: number;
  scale: number;
  rotation: number;
  blur: number;
  reveal: number;
  chars: number; // fraction of characters shown
}

const restState = (): AnimState => ({ opacity: 1, dx: 0, dy: 0, scale: 1, rotation: 0, blur: 0, reveal: 1, chars: 1 });

function applyAnim(s: AnimState, type: AnimType, p: number, entering: boolean, W: number, H: number) {
  if (p >= 1) return;
  const e = entering ? ease('easeOut', p) : ease('easeOut', p);
  const away = 1 - e;
  const dir = entering ? 1 : -1;
  const soft = Math.min(1, p * 2);
  switch (type) {
    case 'slideLeft': s.dx += dir * away * W * 0.3; s.opacity *= soft; break;
    case 'slideRight': s.dx -= dir * away * W * 0.3; s.opacity *= soft; break;
    case 'slideUp': s.dy += dir * away * H * 0.3; s.opacity *= soft; break;
    case 'slideDown': s.dy -= dir * away * H * 0.3; s.opacity *= soft; break;
    case 'zoomIn': s.scale *= entering ? 1 - away * 0.4 : 1 + away * 0.6; s.opacity *= soft; break;
    case 'zoomOut': s.scale *= entering ? 1 + away * 0.6 : 1 - away * 0.4; s.opacity *= soft; break;
    case 'pop': {
      const back = 1 + 2.70158 * (p - 1) ** 3 + 1.70158 * (p - 1) ** 2;
      s.scale *= Math.max(0.01, 0.4 + 0.6 * back);
      s.opacity *= Math.min(1, p * 3);
      break;
    }
    case 'spin': s.rotation -= dir * away * 180; s.scale *= Math.max(0.01, e); s.opacity *= soft; break;
    case 'blur': s.blur += away * H * 0.03; s.opacity *= p; break;
    case 'wipe': s.reveal = Math.min(s.reveal, e); break;
    case 'rise': s.dy += away * H * 0.06; s.opacity *= p; break;
    case 'typewriter': s.chars = Math.min(s.chars, p); break;
    default: s.opacity *= p;
  }
}

function animState(t: number, start: number, end: number, animIn: Anim | null | undefined, animOut: Anim | null | undefined, W: number, H: number): AnimState {
  const s = restState();
  const len = end - start;
  if (animIn && animIn.duration > 0) {
    const p = Math.min(1, Math.max(0, (t - start) / Math.min(animIn.duration, len)));
    applyAnim(s, animIn.type, p, true, W, H);
  }
  if (animOut && animOut.duration > 0) {
    const p = Math.min(1, Math.max(0, (end - t) / Math.min(animOut.duration, len)));
    applyAnim(s, animOut.type, p, false, W, H);
  }
  return s;
}

function lookup(media: MediaMap, id: string): MediaInfo | undefined {
  return media instanceof Map ? media.get(id) : media[id];
}

export interface GeometryBox {
  cx: number; cy: number; w: number; h: number;
}

/** size of a clip on a W x H canvas, before keyframes and animation */
export function fitSize(clip: Clip, mw: number, mh: number, W: number, H: number): { w: number; h: number; src: { x: number; y: number; w: number; h: number } } {
  const crop = clip.transform?.crop;
  const l = Math.max(0, Math.min(0.99, crop?.left ?? 0));
  const tp = Math.max(0, Math.min(0.99, crop?.top ?? 0));
  const src = {
    x: l,
    y: tp,
    w: Math.max(0.01, 1 - l - Math.max(0, crop?.right ?? 0)),
    h: Math.max(0.01, 1 - tp - Math.max(0, crop?.bottom ?? 0)),
  };
  const cw = mw * src.w, ch = mh * src.h;
  const fit = clip.transform?.fit ?? 'contain';
  if (fit === 'stretch') return { w: W, h: H, src };
  const s = fit === 'cover' ? Math.max(W / cw, H / ch) : Math.min(W / cw, H / ch);
  return { w: cw * s, h: ch * s, src };
}

/**
 * The part of the (cropped) picture a punch-in shows: 1/zoom of it, centred as near as
 * possible to (x, y). It is shown where, and as large as, the whole (cropped) picture was.
 */
export function punchSrc(src: { x: number; y: number; w: number; h: number }, punch: Clip['punch']): { x: number; y: number; w: number; h: number } {
  const zoom = Math.min(8, punch?.zoom ?? 1);
  if (!(zoom > 1)) return src;
  const centre = (v: number) => Math.max(0.5 / zoom, Math.min(1 - 0.5 / zoom, Number.isFinite(v) ? v : 0.5));
  const w = src.w / zoom, h = src.h / zoom;
  return { x: src.x + centre(punch!.x) * src.w - w / 2, y: src.y + centre(punch!.y) * src.h - h / 2, w, h };
}

interface ClipLayers {
  layers: Layer[];
  dim: number;
  fill: string | null;
}

function clipLayers(clip: Clip, media: MediaMap, t: number, W: number, H: number, role: 'main' | 'overlay', frame: number, projectHeight: number): ClipLayers {
  const none: ClipLayers = { layers: [], dim: 1, fill: null };
  const m = lookup(media, clip.mediaId);
  if (!m || m.type === 'audio') return none;
  const end = clipEnd(clip);
  const local = t - clip.start;
  const tr = clip.transform;
  const kf = clip.keyframes;
  const { w: fw, h: fh, src: cropped } = fitSize(clip, m.width ?? W, m.height ?? H, W, H);
  const src = punchSrc(cropped, clip.punch);
  const anim = animState(Math.min(Math.max(t, clip.start), end), clip.start, end, clip.animIn, clip.animOut, W, H);
  const scale = keyframeValue(kf?.scale, local, tr?.scale ?? 1) * anim.scale;
  let w = fw * scale, h = fh * scale;
  let cx = keyframeValue(kf?.x, local, tr?.x ?? 0.5) * W + anim.dx;
  let cy = keyframeValue(kf?.y, local, tr?.y ?? 0.5) * H + anim.dy;
  const rotation = keyframeValue(kf?.rotation, local, tr?.rotation ?? 0) + anim.rotation;
  const moving = !!(kf?.x || kf?.y || kf?.scale) || anim.scale !== 1 || anim.dx !== 0 || anim.dy !== 0;
  if (!rotation && !moving) {
    // whole pixels keep untransformed pictures sharp
    const left = Math.round(cx - w / 2), top = Math.round(cy - h / 2);
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    cx = left + w / 2; cy = top + h / 2;
  }
  const fade = fadeGain(t, clip.start, end, clip.fadeIn ?? 0, clip.fadeOut ?? 0);
  const opacity = Math.max(0, Math.min(1, keyframeValue(kf?.opacity, local, tr?.opacity ?? 1) * anim.opacity * (role === 'overlay' ? fade : 1)));
  const fx = clip.effects ?? {};
  const short = Math.min(w, h);
  const mask = clip.mask;
  const chroma = clip.chroma
    ? (() => {
        const [r, g, b] = readColor(clip.chroma!.color) ?? [0, 1, 0];
        return { r, g, b, similarity: clip.chroma!.similarity, smoothness: clip.chroma!.smoothness, spill: clip.chroma!.spill };
      })()
    : null;
  const base: MediaLayer = {
    kind: 'media', itemId: clip.id, role, mediaId: clip.mediaId, mediaType: m.type,
    frameIndex: sourceFrameIndex(m, sourceTime(clip, t)),
    sourceTime: m.type === 'video' ? Math.max(0, sourceTime(clip, t)) : 0,
    src, cx, cy, w, h, rotation,
    flipH: !!tr?.flipH, flipV: !!tr?.flipV,
    opacity, blend: clip.blend ?? 'normal',
    blur: (fx.blur ?? 0) * H * 0.04 + anim.blur,
    reveal: anim.reveal,
    grade: gradeParams(clip.color, clip.look),
    chroma,
    sharpen: fx.sharpen ?? 0,
    // grain, block and sharpening sizes are those of the project, whatever size is drawn
    sharpenStep: H / projectHeight,
    vignette: fx.vignette ?? 0,
    // drawn smaller, the grain of several project pixels averages out
    grain: (fx.grain ?? 0) * Math.min(1, H / projectHeight),
    pixelate: fx.pixelate ? Math.max(1, Math.round(fx.pixelate * projectHeight * 0.06)) * (H / projectHeight) : 0,
    chromatic: (fx.chromatic ?? 0) * H * 0.012,
    glitch: fx.glitch ?? 0,
    mirror: !!fx.mirror,
    cornerRadius: mask?.type === 'rounded' ? (mask.radius ?? 0.12) * short : 0,
    ellipse: mask?.type === 'ellipse',
    feather: (mask?.feather ?? 0) * short,
    border: borderOf(clip, H),
    shadow: shadowOf(clip, H),
  };
  const layers: Layer[] = [];
  let fill: string | null = null;
  const fills = w >= W - 0.5 && h >= H - 0.5 && !rotation;
  const backdrop = clip.backdrop;
  if (backdrop && role === 'main' && !fills) {
    if (backdrop.type === 'color') fill = solidColor(backdrop.color, '#000000');
    else {
      const bm = fitSize({ ...clip, transform: { ...tr, fit: 'cover' } }, m.width ?? W, m.height ?? H, W, H);
      layers.push({
        ...base, role: 'backdrop', w: Math.ceil(bm.w), h: Math.ceil(bm.h), cx: W / 2, cy: H / 2, rotation: 0,
        opacity: anim.opacity, blend: 'normal', blur: (0.01 + (backdrop.amount ?? 0.5) * 0.05) * H, reveal: 1,
        grade: gradeParams({ ...clip.color, exposure: (clip.color?.exposure ?? 0) - 0.3 }, clip.look),
        chroma: null, sharpen: 0, vignette: 0, grain: 0, pixelate: 0, chromatic: 0, glitch: 0, mirror: false,
        cornerRadius: 0, ellipse: false, feather: 0, border: null, shadow: null,
      });
    }
  }
  void frame;
  layers.push(base);
  return { layers, dim: role === 'main' ? fade : 1, fill };
}

function mainGroup(clip: Clip | undefined, p: ProjectData, media: MediaMap, t: number, W: number, H: number, frame: number): Group {
  const background = solidColor(p.background, '#000000');
  if (!clip) return { fill: background, layers: [], dim: 1 };
  const c = clipLayers(clip, media, t, W, H, 'main', frame, p.height);
  return { fill: c.fill ?? background, layers: c.layers, dim: c.dim };
}

interface PlacedRaster {
  itemId: string;
  role: LayerRole;
  raster: Raster;
  x: number;
  y: number;
  anim: AnimState;
  rotation: number;
  opacity: number;
  scale: number;
}

function placeRaster(o: PlacedRaster): RasterLayer {
  const s = o.scale * o.anim.scale;
  const rotation = o.rotation + o.anim.rotation;
  let w = o.raster.width * s, h = o.raster.height * s;
  let cx = o.x + o.anim.dx, cy = o.y + o.anim.dy;
  if (!rotation && s === 1 && !o.anim.dx && !o.anim.dy) {
    cx = Math.round(cx - w / 2) + w / 2;
    cy = Math.round(cy - h / 2) + h / 2;
  }
  return {
    kind: 'raster', itemId: o.itemId, role: o.role, raster: o.raster, cx, cy, w, h, rotation,
    flipH: false, flipV: false, opacity: Math.max(0, Math.min(1, o.opacity * o.anim.opacity)),
    blend: 'normal', blur: o.anim.blur, reveal: o.anim.reveal,
  };
}

/** reference size of title text in project pixels */
export function titleMetrics(title: Title, p: { width: number; height: number }) {
  return {
    style: { ...title, font: title.font ?? DEFAULT_FONT },
    px: Math.max(1, title.size * p.height),
    maxWidth: (title.maxWidth ?? 0.94) * p.width,
  };
}

export function titleLayer(title: Title, p: ProjectData, t: number, W: number, H: number, measure: Ctx): RasterLayer {
  const { style, px, maxWidth } = titleMetrics(title, p);
  const scale = H / p.height;
  const local = t - title.start;
  const kf = title.keyframes;
  const anim = animState(t, title.start, title.end, title.animIn, title.animOut, W, H);
  const state: TextDrawState = {};
  if (anim.chars < 1) {
    const total = Array.from(style.uppercase ? title.text.toUpperCase() : title.text).length;
    state.visibleChars = Math.floor(anim.chars * total);
  }
  return placeRaster({
    itemId: title.id, role: 'title',
    raster: textRaster(measure, title.text, style, title.color, px, maxWidth, scale, state),
    x: keyframeValue(kf?.x, local, title.x) * W,
    y: keyframeValue(kf?.y, local, title.y) * H,
    anim,
    rotation: keyframeValue(kf?.rotation, local, title.rotation ?? 0),
    opacity: keyframeValue(kf?.opacity, local, title.opacity ?? 1),
    scale: keyframeValue(kf?.scale, local, 1),
  });
}

export const DEFAULT_CAPTION_STYLE: Required<Pick<CaptionStyle, 'font' | 'size' | 'color' | 'highlight' | 'y' | 'mode'>> & CaptionStyle = {
  font: 'Montserrat-800', size: 0.055, color: '#ffffff', highlight: '#ffd83d', y: 0.82, mode: 'highlight',
  stroke: { color: '#000000', width: 0.09 },
  shadow: { color: '#000000', blur: 0.18, x: 0, y: 0.06, opacity: 0.5 },
};

export function captionLayer(caption: Caption, p: ProjectData, t: number, W: number, H: number, measure: Ctx): RasterLayer | null {
  const style = { ...DEFAULT_CAPTION_STYLE, ...p.captionStyle };
  const px = Math.max(1, style.size * p.height * (style.mode === 'word' ? 1.5 : 1));
  const words = caption.words?.length ? caption.words : null;
  const parts = (words ? words.map((w) => w.text) : caption.text.split(/\s+/)).filter(Boolean);
  if (!parts.length) return null;
  let current = 0;
  if (words) {
    for (let i = 0; i < words.length; i++) if (words[i].start <= t + 1e-4) current = i;
  } else {
    const span = (caption.end - caption.start) / parts.length;
    current = Math.min(parts.length - 1, Math.max(0, Math.floor((t - caption.start) / span)));
  }
  // words with inner spaces would shift the highlight index
  const clean = parts.map((w) => w.replace(/\u200b/g, '').trim().replace(/\s+/g, '\u00a0'));
  const text = style.mode === 'word' ? clean[current] : joinWords(clean);
  const state: TextDrawState = {};
  if (style.mode === 'highlight') { state.highlightWord = current; state.highlightColor = style.highlight; }
  if (style.mode === 'build') state.visibleWords = current;
  const raster = textRaster(measure, text, style, style.color, px, 0.9 * p.width, H / p.height, state);
  return placeRaster({
    itemId: caption.id, role: 'caption', raster, x: 0.5 * W, y: style.y * H,
    anim: restState(), rotation: 0, opacity: 1, scale: 1,
  });
}

export function shapeLayer(shape: Shape, t: number, W: number, H: number): RasterLayer {
  const local = t - shape.start;
  const kf = shape.keyframes;
  const progress = Math.min(1, Math.max(0, local / Math.max(1e-6, shape.end - shape.start)));
  return placeRaster({
    itemId: shape.id, role: 'shape',
    raster: shapeRaster(shape, W, H, progress),
    x: keyframeValue(kf?.x, local, shape.x) * W,
    y: keyframeValue(kf?.y, local, shape.y) * H,
    anim: animState(t, shape.start, shape.end, shape.animIn, shape.animOut, W, H),
    rotation: keyframeValue(kf?.rotation, local, shape.rotation ?? 0),
    opacity: keyframeValue(kf?.opacity, local, shape.opacity ?? 1),
    scale: keyframeValue(kf?.scale, local, 1),
  });
}

/** the logo over the whole video: centred on (x, y), `scale` of the picture wide */
export function watermarkLayer(p: ProjectData, media: MediaMap, W: number, H: number): MediaLayer | null {
  const mark = p.watermark;
  if (!mark || !(mark.scale > 0) || !(mark.opacity > 0)) return null;
  const m = lookup(media, mark.mediaId);
  if (!m || m.type !== 'image' || !m.width || !m.height) return null;
  // whole pixels keep the logo sharp
  const w = Math.max(1, Math.round(mark.scale * W));
  const h = Math.max(1, Math.round((mark.scale * W * m.height) / m.width));
  return {
    kind: 'media', itemId: WATERMARK_ID, role: 'watermark', mediaId: mark.mediaId, mediaType: 'image',
    frameIndex: 0, sourceTime: 0, src: { x: 0, y: 0, w: 1, h: 1 },
    cx: Math.round(mark.x * W - w / 2) + w / 2, cy: Math.round(mark.y * H - h / 2) + h / 2, w, h,
    rotation: 0, flipH: false, flipV: false, opacity: Math.min(1, mark.opacity), blend: 'normal', blur: 0, reveal: 1,
    grade: null, chroma: null, sharpen: 0, sharpenStep: H / p.height, vignette: 0, grain: 0, pixelate: 0, chromatic: 0,
    glitch: 0, mirror: false, cornerRadius: 0, ellipse: false, feather: 0, border: null, shadow: null,
  };
}

export function buildFramePlan(p: ProjectData, media: MediaMap, t: number, W: number, H: number, measure: Ctx): FramePlan {
  const frame = frameAt(t, p.fps);
  const flags = p.tracks ?? {};
  const mainClips = flags.main?.hidden ? [] : p.clips;
  let transition: FramePlan['transition'] = null;
  for (const tr of resolveTransitions(mainClips)) {
    const from = tr.at - tr.duration / 2;
    if (isActive(from, from + tr.duration, t)) {
      transition = {
        type: tr.type,
        progress: Math.min(1, Math.max(0, (t - from) / tr.duration)),
        from: mainGroup(tr.a, p, media, t, W, H, frame),
        to: mainGroup(tr.b, p, media, t, W, H, frame),
      };
      break;
    }
  }
  const active = mainClips.find((c) => isActive(c.start, c.start + clipDuration(c), t));
  const base = transition ? transition.from : mainGroup(active, p, media, t, W, H, frame);
  const layers: Layer[] = [];
  const overlays = [...(p.overlays ?? [])].sort((a: OverlayClip, b: OverlayClip) => a.track - b.track || a.start - b.start);
  for (const c of overlays) {
    if (flags[`overlay-${c.track}`]?.hidden || !isActive(c.start, clipEnd(c), t)) continue;
    layers.push(...clipLayers(c, media, t, W, H, 'overlay', frame, p.height).layers);
  }
  if (!flags.shapes?.hidden) {
    for (const s of p.shapes ?? []) if (isActive(s.start, s.end, t)) layers.push(shapeLayer(s, t, W, H));
  }
  if (!flags.captions?.hidden) {
    for (const c of p.captions ?? []) {
      if (!isActive(c.start, c.end, t)) continue;
      const l = captionLayer(c, p, t, W, H, measure);
      if (l) layers.push(l);
    }
  }
  if (!flags.titles?.hidden) {
    for (const title of p.titles) {
      if (isActive(title.start, title.end, t) && title.text !== '') layers.push(titleLayer(title, p, t, W, H, measure));
    }
  }
  const mark = watermarkLayer(p, media, W, H);
  if (mark) layers.push(mark);
  return { width: W, height: H, time: t, frame, base, transition, layers };
}

/** the size of a title's text block in project pixels (for selection handles) */
export function titleBox(title: Title, p: { width: number; height: number }, measure: Ctx): GeometryBox {
  const { style, px, maxWidth } = titleMetrics(title, p);
  const layout = layoutText(measure, title.text, style, px, maxWidth);
  return { cx: title.x * p.width, cy: title.y * p.height, w: layout.width, h: layout.height };
}
