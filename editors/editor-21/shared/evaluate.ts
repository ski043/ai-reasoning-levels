// Turns (project, time) into a list of things to draw. Preview and export both call this,
// so what you see and what you get cannot drift apart.

import {
  type CaptionStyle,
  type ChromaKey,
  type Clip,
  type ColorAdjust,
  type OverlayClip,
  type Project,
  type Shape,
  type TextStyle,
  type Title,
  type TransitionType,
  EPS,
  clamp,
  durationOf,
  easeValue,
  endOf,
  fadeFactor,
  keyframeValue,
  overlayTrackKey,
  sourceTimeAt,
  speedOf,
  trackState,
} from './model.ts';
import { type RGBA, parseColor } from './color.ts';

export interface MediaInfo {
  id: string;
  type: 'video' | 'audio' | 'image';
  width: number | null;
  height: number | null;
  duration: number | null;
  hasAudio: boolean;
  fps?: [number, number] | null;
  frames?: number;
}
export type MediaMap = Map<string, MediaInfo>;

export interface MediaLayer {
  kind: 'media';
  /** One per thing on screen; decoders are kept per key. */
  key: string;
  mediaId: string;
  isVideo: boolean;
  /** Frame on the media's own grid. */
  frame: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  /** Part of the source to show: left, top, right, bottom in 0..1 */
  uv: [number, number, number, number];
  opacity: number;
  /** Multiplies the colour; 0 is black. */
  dim: number;
  color?: ColorAdjust;
  look?: { id: string; amount: number };
  chroma?: ChromaKey;
  cornerRadius: number;
  border?: { width: number; color: RGBA };
  shadow: number;
  mask?: { ellipse: boolean; feather: number };
  blend: 'normal' | 'screen' | 'multiply' | 'add' | 'overlay';
  /** Painted over the whole picture behind the layer (main track only). */
  backdrop?: { type: 'blur' } | { type: 'color'; color: RGBA };
  effect?: { type: string; amount: number; time: number };
  /** Largest size (in output pixels) the whole source is ever shown at; used to pick decode size. */
  fullW: number;
  fullH: number;
}

export interface TextSpec extends TextStyle {
  text: string;
  /** Font size in output pixels. */
  px: number;
  color: string;
  highlightColor?: string;
}

export interface TextLayer {
  kind: 'text';
  key: string;
  spec: TextSpec;
  /** Picture size the text is laid out for. */
  canvasW: number;
  cx: number;
  cy: number;
  scale: number;
  rotation: number;
  opacity: number;
  /** Characters or words to show (typewriter effects). */
  revealChars?: number;
  revealWords?: number;
  highlightWord?: number;
  /** 0..1 left-to-right reveal. */
  wipe?: number;
  blur?: number;
}

export interface ShapeLayer {
  kind: 'shape';
  key: string;
  type: Shape['type'];
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number;
  color: RGBA;
  filled: boolean;
  stroke: number;
  radius: number;
  opacity: number;
  progress: number;
  strength: number;
  ellipse: boolean;
}

export interface TransitionLayer {
  kind: 'transition';
  type: TransitionType;
  progress: number;
  from: MediaLayer | null;
  to: MediaLayer | null;
}

export type Layer = MediaLayer | TextLayer | ShapeLayer | TransitionLayer;

export interface FrameDescription {
  background: RGBA;
  layers: Layer[];
}

const RAD = Math.PI / 180;

export function mediaFps(m: MediaInfo): number {
  return m.fps ? m.fps[0] / m.fps[1] : 30;
}

/** The frame of a source shown when playing at source time st. */
export function sourceFrameAt(m: MediaInfo, st: number, reversed: boolean): number {
  const rate = mediaFps(m);
  const n = reversed ? Math.ceil(st * rate - 1e-3) - 1 : Math.floor(st * rate + 1e-3);
  const last = (m.frames ?? Math.max(1, Math.round((m.duration ?? 0) * rate))) - 1;
  return clamp(n, 0, Math.max(0, last));
}

function easeOutBack(p: number): number {
  const c = 1.70158;
  return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2);
}

interface Pose {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
}

function applyClipAnimation(pose: Pose, type: string, p: number): void {
  const e = easeValue('ease-out', p);
  switch (type) {
    case 'fade':
      pose.opacity *= p;
      break;
    case 'zoom':
      pose.scale *= 0.6 + 0.4 * e;
      pose.opacity *= Math.min(1, p * 1.6);
      break;
    case 'slide-left':
      pose.x += 1 - e;
      break;
    case 'slide-right':
      pose.x -= 1 - e;
      break;
    case 'slide-up':
      pose.y += 1 - e;
      break;
    case 'slide-down':
      pose.y -= 1 - e;
      break;
    case 'spin':
      pose.rotation -= (1 - e) * 180;
      pose.scale *= 0.2 + 0.8 * e;
      pose.opacity *= Math.min(1, p * 2);
      break;
    case 'bounce':
      pose.scale *= Math.max(0, easeOutBack(p));
      pose.opacity *= Math.min(1, p * 3);
      break;
  }
}

function mediaLayer(p: Project, clip: Clip, media: MediaInfo, t: number, isOverlay: boolean): MediaLayer | null {
  if (!media.width || !media.height) return null;
  const W = p.width;
  const H = p.height;
  const start = clip.start;
  const end = endOf(clip);
  const dur = end - start;
  const rel = clamp(t - start, 0, dur);
  const tr = clip.transform ?? {};
  const kf = clip.keyframes;
  const pose: Pose = {
    x: keyframeValue(kf?.x, rel, tr.x ?? 0),
    y: keyframeValue(kf?.y, rel, tr.y ?? 0),
    scale: keyframeValue(kf?.scale, rel, tr.scale ?? 1),
    rotation: keyframeValue(kf?.rotation, rel, tr.rotation ?? 0),
    opacity: keyframeValue(kf?.opacity, rel, tr.opacity ?? 1),
  };
  const fit = clip.fit ?? 'contain';
  let fw: number;
  let fh: number;
  if (fit === 'stretch') {
    fw = W;
    fh = H;
  } else {
    const s = fit === 'cover' ? Math.max(W / media.width, H / media.height) : Math.min(W / media.width, H / media.height);
    fw = media.width * s;
    fh = media.height * s;
  }
  let maxScale = tr.scale ?? 1;
  for (const k of kf?.scale ?? []) maxScale = Math.max(maxScale, k.v);
  if (clip.motion) maxScale *= 1 + clip.motion.amount;

  const q = dur > 0 ? rel / dur : 0;
  const m = clip.motion;
  if (m && m.amount > 0) {
    const a = m.amount;
    if (m.type === 'zoom-in') pose.scale *= 1 + a * q;
    else if (m.type === 'zoom-out') pose.scale *= 1 + a * (1 - q);
    else {
      pose.scale *= 1 + a;
      const shift = a * (q - 0.5) * 0.9;
      if (m.type === 'pan-left') pose.x -= (shift * fw) / W;
      if (m.type === 'pan-right') pose.x += (shift * fw) / W;
      if (m.type === 'pan-up') pose.y -= (shift * fh) / H;
      if (m.type === 'pan-down') pose.y += (shift * fh) / H;
    }
  }
  const animDur = Math.min(clip.animDuration ?? 0.5, dur / 2);
  if (animDur > 0) {
    if (clip.animIn && t - start < animDur) applyClipAnimation(pose, clip.animIn, clamp((t - start) / animDur, 0, 1));
    if (clip.animOut && end - t < animDur) applyClipAnimation(pose, clip.animOut, clamp((end - t) / animDur, 0, 1));
  }
  const fx = clip.effect;
  if (fx) {
    if (fx.type === 'shake') {
      pose.x += fx.amount * 0.025 * Math.sin(rel * 47) * Math.cos(rel * 13);
      pose.y += fx.amount * 0.025 * Math.cos(rel * 53) * Math.sin(rel * 17 + 1);
      pose.scale *= 1 + fx.amount * 0.06;
    } else if (fx.type === 'zoom-pulse') {
      pose.scale *= 1 + fx.amount * 0.12 * Math.pow(Math.max(0, Math.cos(rel * Math.PI * 4)), 6);
    }
  }

  const c = clip.crop ?? {};
  const l = clamp(c.left ?? 0, 0, 0.95);
  const tp = clamp(c.top ?? 0, 0, 0.95);
  const r = clamp(c.right ?? 0, 0, 0.95 - l);
  const b = clamp(c.bottom ?? 0, 0, 0.95 - tp);

  const sw = fw * pose.scale;
  const sh = fh * pose.scale;
  const rot = pose.rotation * RAD;
  // Cropping keeps what remains where it was; rotate the offset of its centre with the picture.
  let ox = ((l - r) * sw) / 2;
  let oy = ((tp - b) * sh) / 2;
  if (tr.flipH) ox = -ox;
  if (tr.flipV) oy = -oy;
  const cx = W / 2 + pose.x * W + ox * Math.cos(rot) - oy * Math.sin(rot);
  const cy = H / 2 + pose.y * H + ox * Math.sin(rot) + oy * Math.cos(rot);

  const fade = fadeFactor(t, start, end, clip.fadeIn, clip.fadeOut);
  const isVideo = media.type === 'video';
  const st = sourceTimeAt(clip, t);
  const layer: MediaLayer = {
    kind: 'media',
    key: clip.id,
    mediaId: clip.mediaId,
    isVideo,
    frame: isVideo ? sourceFrameAt(media, st, !!clip.reversed) : 0,
    cx,
    cy,
    w: sw * (1 - l - r),
    h: sh * (1 - tp - b),
    rotation: rot,
    flipH: !!tr.flipH,
    flipV: !!tr.flipV,
    uv: [l, tp, 1 - r, 1 - b],
    // Main clips fade through black; overlays fade to reveal what is under them.
    opacity: clamp(pose.opacity, 0, 1) * (isOverlay ? fade : 1),
    dim: isOverlay ? 1 : fade,
    color: clip.color,
    look: clip.look && clip.look.amount > 0 ? clip.look : undefined,
    chroma: clip.chromaKey ?? undefined,
    cornerRadius: (clip.cornerRadius ?? 0) * Math.min(sw * (1 - l - r), sh * (1 - tp - b)),
    border: clip.border && clip.border.width > 0 ? { width: clip.border.width * H, color: parseColor(clip.border.color) } : undefined,
    shadow: clip.shadow ?? 0,
    mask: clip.mask ? { ellipse: clip.mask.shape === 'ellipse', feather: clip.mask.feather ?? 0 } : undefined,
    blend: clip.blend ?? 'normal',
    effect: fx && fx.amount > 0 ? { type: fx.type, amount: fx.amount, time: rel } : undefined,
    fullW: fw * maxScale,
    fullH: fh * maxScale,
  };
  if (!isOverlay) {
    if (clip.backdrop === 'blur') layer.backdrop = { type: 'blur' };
    else if (clip.backdrop && clip.backdrop !== 'black') layer.backdrop = { type: 'color', color: parseColor(clip.backdrop, [0, 0, 0, 1]) };
  }
  return layer;
}

export interface TransitionWindow {
  clip: Clip;
  prev: Clip | null;
  from: number;
  to: number;
}

/** When each transition on the main track is running. Shared with the audio mixer. */
export function transitionWindows(clips: Clip[]): TransitionWindow[] {
  const sorted = [...clips].sort((a, b) => a.start - b.start);
  const out: TransitionWindow[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const clip = sorted[i]!;
    const tr = clip.transition;
    if (!tr || !(tr.duration > 0)) continue;
    const before = i > 0 ? sorted[i - 1]! : null;
    const prev = before && Math.abs(endOf(before) - clip.start) < 0.002 ? before : null;
    const d = Math.min(tr.duration, durationOf(clip), prev ? durationOf(prev) : Infinity);
    if (d <= 0) continue;
    if (prev) out.push({ clip, prev, from: clip.start - d / 2, to: clip.start + d / 2 });
    else out.push({ clip, prev: null, from: clip.start, to: clip.start + d });
  }
  return out;
}

interface Anim {
  opacity: number;
  dx: number;
  dy: number;
  scale: number;
  blur: number;
  wipe?: number;
  revealChars?: number;
  revealWords?: number;
}

function textAnimation(a: Anim, type: string, p: number, title: Title, sincePhaseStart: number, typing: number): void {
  const e = easeValue('ease-out', p);
  switch (type) {
    case 'fade':
      a.opacity *= p;
      break;
    case 'rise':
      a.opacity *= Math.min(1, p * 1.5);
      a.dy += (1 - e) * 0.07;
      break;
    case 'drop':
      a.opacity *= Math.min(1, p * 1.5);
      a.dy -= (1 - e) * 0.07;
      break;
    case 'pop':
      a.opacity *= Math.min(1, p * 2.5);
      a.scale *= Math.max(0.01, easeOutBack(p));
      break;
    case 'zoom':
      a.opacity *= p;
      a.scale *= 1 + (1 - e) * 0.6;
      break;
    case 'slide-left':
      a.opacity *= p;
      a.dx += (1 - e) * 0.25;
      break;
    case 'slide-right':
      a.opacity *= p;
      a.dx -= (1 - e) * 0.25;
      break;
    case 'blur':
      a.opacity *= p;
      a.blur = Math.max(a.blur, (1 - e) * 0.45);
      break;
    case 'wipe':
      a.wipe = e;
      break;
    case 'typewriter': {
      const n = [...title.text].length;
      a.revealChars = Math.floor(clamp(sincePhaseStart / typing, 0, 1) * n + 1e-6);
      break;
    }
    case 'words': {
      const n = title.text.split(/\s+/).filter(Boolean).length;
      a.revealWords = Math.min(n, Math.floor(clamp(sincePhaseStart / typing, 0, 1) * n) + 1);
      break;
    }
  }
}

function titleLayer(p: Project, title: Title, t: number): TextLayer | null {
  const { start, end } = title;
  const dur = end - start;
  const rel = t - start;
  const animDur = Math.max(0.001, Math.min(title.animDuration ?? 0.45, dur / 2));
  const units = title.animIn === 'words' ? title.text.split(/\s+/).filter(Boolean).length * 0.22 : [...title.text].length * 0.055;
  const typing = Math.max(0.001, Math.min(title.animDuration ?? units, dur * 0.8));
  const a: Anim = { opacity: 1, dx: 0, dy: 0, scale: 1, blur: 0 };
  if (title.animIn) {
    const typed = title.animIn === 'typewriter' || title.animIn === 'words';
    if (typed || rel < animDur) textAnimation(a, title.animIn, clamp(rel / animDur, 0, 1), title, rel, typing);
  }
  if (title.animOut && end - t < animDur) {
    textAnimation(a, title.animOut, clamp((end - t) / animDur, 0, 1), title, end - t, animDur);
  }
  const kf = title.keyframes;
  const x = keyframeValue(kf?.x, rel, title.x);
  const y = keyframeValue(kf?.y, rel, title.y);
  const scale = keyframeValue(kf?.scale, rel, 1) * a.scale;
  const rotation = keyframeValue(kf?.rotation, rel, title.rotation ?? 0);
  const opacity = clamp(keyframeValue(kf?.opacity, rel, title.opacity ?? 1) * a.opacity, 0, 1);
  const px = title.size * p.height;
  if (!title.text || px <= 0) return null;
  return {
    kind: 'text',
    key: title.id,
    spec: titleSpec(title, px),
    canvasW: p.width,
    cx: (x + a.dx) * p.width,
    cy: (y + a.dy) * p.height,
    scale,
    rotation: rotation * RAD,
    opacity,
    revealChars: a.revealChars,
    revealWords: a.revealWords,
    wipe: a.wipe,
    blur: a.blur > 0 ? a.blur * px : undefined,
  };
}

export function titleSpec(title: Title, px: number): TextSpec {
  return {
    text: title.text,
    px,
    color: title.color,
    font: title.font,
    weight: title.weight,
    italic: title.italic,
    align: title.align,
    letterSpacing: title.letterSpacing,
    lineHeight: title.lineHeight,
    uppercase: title.uppercase,
    stroke: title.stroke,
    shadow: title.shadow,
    background: title.background,
    maxWidth: title.maxWidth,
  };
}

function captionLayer(p: Project, t: number): TextLayer | null {
  const cap = p.captions;
  if (!cap || cap.hidden || trackState(p, 'captions').hidden) return null;
  const item = cap.items.find((c) => t >= c.start - EPS && t < c.end - EPS);
  if (!item) return null;
  const style: CaptionStyle = cap.style;
  const mode = style.mode ?? 'block';
  let text = item.text;
  let highlightWord: number | undefined;
  if (mode !== 'block') {
    const words = wordTimes(item);
    let index = 0;
    for (let i = 0; i < words.length; i++) if (t >= words[i]!.start - EPS) index = i;
    if (mode === 'karaoke') highlightWord = index;
    else text = words[index]?.text ?? item.text;
  }
  const px = style.size * p.height;
  return {
    kind: 'text',
    key: `caption:${item.id}`,
    spec: {
      text,
      px,
      color: style.color,
      highlightColor: style.highlight ?? '#ffd23f',
      font: style.font,
      weight: style.weight,
      italic: style.italic,
      align: style.align,
      letterSpacing: style.letterSpacing,
      lineHeight: style.lineHeight,
      uppercase: style.uppercase,
      stroke: style.stroke,
      shadow: style.shadow,
      background: style.background,
      maxWidth: style.maxWidth ?? 0.86,
    },
    canvasW: p.width,
    cx: p.width / 2,
    cy: style.y * p.height,
    scale: 1,
    rotation: 0,
    opacity: 1,
    highlightWord,
  };
}

/** Word timings of a caption; spread evenly by length if it has none (or its text was edited). */
export function wordTimes(c: { start: number; end: number; text: string; words?: { text: string; start: number; end: number }[] }) {
  const tokens = c.text.split(/\s+/).filter(Boolean);
  if (c.words && c.words.length === tokens.length) {
    return tokens.map((text, i) => ({ text, start: c.words![i]!.start, end: c.words![i]!.end }));
  }
  const total = tokens.reduce((n, w) => n + w.length + 1, 0) || 1;
  let at = c.start;
  return tokens.map((text) => {
    const len = ((text.length + 1) / total) * (c.end - c.start);
    const w = { text, start: at, end: at + len };
    at += len;
    return w;
  });
}

function shapeLayer(p: Project, s: Shape, t: number): ShapeLayer {
  const dur = s.end - s.start;
  const rel = t - s.start;
  const animDur = Math.max(0.001, Math.min(0.4, dur / 2));
  let opacity = s.opacity ?? 1;
  let scale = 1;
  let progress = 1;
  if (s.animIn && rel < animDur) {
    const q = clamp(rel / animDur, 0, 1);
    if (s.animIn === 'fade') opacity *= q;
    if (s.animIn === 'pop') {
      scale *= Math.max(0.01, easeOutBack(q));
      opacity *= Math.min(1, q * 2);
    }
    if (s.animIn === 'draw') progress = easeValue('ease', q);
  }
  if (s.animOut && s.end - t < animDur) {
    const q = clamp((s.end - t) / animDur, 0, 1);
    if (s.animOut === 'fade') opacity *= q;
    if (s.animOut === 'pop') {
      scale *= Math.max(0.01, easeOutBack(q));
      opacity *= Math.min(1, q * 2);
    }
  }
  if (s.type === 'progress') progress = clamp(rel / Math.max(dur, 0.001), 0, 1);
  return {
    kind: 'shape',
    key: s.id,
    type: s.type,
    cx: s.x * p.width,
    cy: s.y * p.height,
    w: s.w * p.width * scale,
    h: s.h * p.height * scale,
    rotation: (s.rotation ?? 0) * RAD,
    color: parseColor(s.color),
    filled: s.filled ?? (s.type === 'progress'),
    stroke: (s.stroke ?? 0.008) * p.height,
    radius: (s.radius ?? 0) * p.height,
    opacity: clamp(opacity, 0, 1),
    progress,
    strength: s.strength ?? 0.5,
    ellipse: s.ellipse ?? s.type === 'ellipse',
  };
}

const active = (start: number, end: number, t: number) => t >= start - EPS && t < end - EPS;

export function describeFrame(p: Project, t: number, media: MediaMap): FrameDescription {
  const layers: Layer[] = [];
  const background = parseColor(p.background, [0, 0, 0, 1]);

  if (!trackState(p, 'main').hidden) {
    const build = (clip: Clip): MediaLayer | null => {
      const m = media.get(clip.mediaId);
      return m ? mediaLayer(p, clip, m, t, false) : null;
    };
    const win = transitionWindows(p.clips).find((w) => t >= w.from - EPS && t < w.to - EPS);
    if (win) {
      layers.push({
        kind: 'transition',
        type: win.clip.transition!.type,
        progress: clamp((t - win.from) / (win.to - win.from), 0, 1),
        from: win.prev ? build(win.prev) : null,
        to: build(win.clip),
      });
    } else {
      const clip = p.clips.find((c) => active(c.start, endOf(c), t));
      const layer = clip && build(clip);
      if (layer) layers.push(layer);
    }
  }

  const overlays = (p.overlays ?? [])
    .filter((c) => active(c.start, endOf(c), t) && !trackState(p, overlayTrackKey(c.track)).hidden)
    .sort((a: OverlayClip, b: OverlayClip) => a.track - b.track || a.start - b.start);
  for (const clip of overlays) {
    const m = media.get(clip.mediaId);
    const layer = m && mediaLayer(p, clip, m, t, true);
    if (layer) layers.push(layer);
  }

  if (!trackState(p, 'shapes').hidden) {
    for (const s of p.shapes ?? []) if (active(s.start, s.end, t)) layers.push(shapeLayer(p, s, t));
  }

  if (!trackState(p, 'titles').hidden) {
    const titles = p.titles.filter((x) => active(x.start, x.end, t)).sort((a, b) => (a.track ?? 0) - (b.track ?? 0));
    for (const title of titles) {
      const layer = titleLayer(p, title, t);
      if (layer) layers.push(layer);
    }
  }

  const cap = captionLayer(p, t);
  if (cap) layers.push(cap);

  return { background, layers };
}

/** Speed is needed by callers that plan decoding ahead. */
export { speedOf };
