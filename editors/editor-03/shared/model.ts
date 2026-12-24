// The project document. The first group of fields in every type is the shared
// base from SPEC.md; everything after it is optional and has a neutral default.

export type Ease = 'linear' | 'in' | 'out' | 'inout' | 'hold';
/** `t` is in seconds from the start of the item on the timeline. */
export interface Key { t: number; v: number; e?: Ease }
export type Keys = Record<string, Key[]>;

export interface Anim { type: string; duration: number }

export interface ColorAdjust {
  exposure?: number; contrast?: number; highlights?: number; shadows?: number; blacks?: number;
  temperature?: number; tint?: number; saturation?: number; vibrance?: number; hue?: number; fade?: number;
}
export interface Fx { blur?: number; vignette?: number; grain?: number; pixelate?: number; glow?: number; rgb?: number }
export interface ChromaKey { color: string; tolerance: number; softness: number; spill: number }
export interface AudioFx { low?: number; mid?: number; high?: number; leveler?: number; pan?: number; denoise?: boolean; echo?: number }
export interface Crop { l: number; t: number; r: number; b: number }

export interface Clip {
  id: string; mediaId: string; start: number; in: number; out: number;
  volume: number; fadeIn: number; fadeOut: number;
  // extensions
  track?: number;
  speed?: number; reverse?: boolean; keepPitch?: boolean;
  fit?: 'fit' | 'fill' | 'blur';
  x?: number; y?: number; scale?: number; rotation?: number; opacity?: number;
  flipX?: boolean; flipY?: boolean; crop?: Crop;
  mask?: 'none' | 'rounded' | 'circle'; radius?: number; border?: { width: number; color: string }; shadow?: number;
  blend?: string;
  color?: ColorAdjust; look?: { id: string; amount: number };
  fx?: Fx; key?: ChromaKey;
  transition?: { type: string; duration: number };
  animIn?: Anim; animOut?: Anim;
  audioFx?: AudioFx; muted?: boolean; hidden?: boolean;
  kf?: Keys; label?: string;
}

export interface AudioItem {
  id: string; mediaId: string; start: number; in: number; out: number;
  volume: number; fadeIn: number; fadeOut: number;
  track?: number; speed?: number; reverse?: boolean; keepPitch?: boolean;
  audioFx?: AudioFx; duck?: number; muted?: boolean; kf?: Keys; label?: string;
}

export interface Title {
  id: string; text: string; start: number; end: number; x: number; y: number; size: number; color: string;
  track?: number;
  font?: string; weight?: number; italic?: boolean; align?: 'left' | 'center' | 'right'; upper?: boolean;
  spacing?: number; leading?: number; width?: number; color2?: string;
  /** Which edge of the text sits at x; without it x is the centre. */
  anchor?: 'left' | 'right';
  stroke?: { width: number; color: string }; shadow?: { blur: number; dist: number; color: string; opacity: number };
  bg?: { color: string; opacity: number; pad: number; radius: number; full?: boolean };
  opacity?: number; rotation?: number; scale?: number;
  animIn?: Anim; animOut?: Anim; hidden?: boolean; kf?: Keys;
}

export type GraphicKind = 'rect' | 'ellipse' | 'arrow' | 'line' | 'star' | 'heart' | 'bubble' | 'check' | 'cross' | 'emoji' | 'blur' | 'mosaic' | 'spotlight' | 'progress';
export interface Graphic {
  id: string; kind: GraphicKind; start: number; end: number; x: number; y: number; w: number; h: number;
  color: string; track?: number; filled?: boolean; stroke?: number; radius?: number; text?: string; amount?: number;
  opacity?: number; rotation?: number; scale?: number; shadow?: number;
  animIn?: Anim; animOut?: Anim; hidden?: boolean; kf?: Keys;
}

export interface Caption { id: string; start: number; end: number; text: string }
export interface CaptionStyle {
  font: string; weight: number; size: number; color: string; highlight: string; y: number; upper: boolean;
  mode: 'plain' | 'highlight' | 'karaoke' | 'pop' | 'box' | 'word'; bg: string; bgOpacity: number; stroke: number; strokeColor: string; width: number;
}
export interface Captions { items: Caption[]; style: CaptionStyle; hidden?: boolean }
export interface Marker { id: string; t: number; name: string; color: string }
export interface TrackState { muted?: boolean; solo?: boolean; hidden?: boolean; locked?: boolean }

export interface Project {
  id: string; version: number; name: string; width: number; height: number; fps: number;
  clips: Clip[]; audio: AudioItem[]; titles: Title[];
  overlays?: Clip[]; graphics?: Graphic[]; captions?: Captions; markers?: Marker[];
  background?: string; masterVolume?: number;
  /** keys: v0 main storyline, v1.. upper video tracks, t0.. titles, a0.. audio, cap captions */
  tracks?: Record<string, TrackState>;
  bin?: string[];
  [extra: string]: unknown;
}

export interface MediaInfo {
  id: string; name: string; type: 'video' | 'audio' | 'image'; duration: number | null;
  width: number | null; height: number | null; hasAudio: boolean;
  // extensions
  fps?: number | null; size?: number; createdAt?: number; hasAlpha?: boolean; hdr?: boolean; codec?: string;
  loudness?: number | null;
  proxy?: { state: 'pending' | 'running' | 'ready' | 'failed' | 'none'; progress: number };
  sound?: 'pending' | 'ready' | 'none' | 'failed';
  thumbs?: { interval: number; count: number; cols: number; w: number; h: number; rev: number } | null;
  /** Can common browsers play the original while the preview copy is being made? */
  playable?: boolean;
}

export const DEFAULT_CAPTION_STYLE: CaptionStyle = {
  font: 'montserrat', weight: 900, size: 0.062, color: '#ffffff', highlight: '#ffd23f', y: 0.84, upper: false,
  mode: 'highlight', bg: '#000000', bgOpacity: 0, stroke: 0.12, strokeColor: '#000000', width: 0.8,
};

export const speedOf = (c: { speed?: number }) => { const s = c.speed ?? 1; return s > 0 ? s : 1; };
export const durOf = (c: { in: number; out: number; speed?: number }) => (c.out - c.in) / speedOf(c);
export const endOf = (c: { start: number; in: number; out: number; speed?: number }) => c.start + durOf(c);

export function projectDuration(p: Project): number {
  let d = 0;
  for (const c of p.clips) d = Math.max(d, endOf(c));
  for (const c of p.overlays ?? []) d = Math.max(d, endOf(c));
  for (const c of p.audio) d = Math.max(d, endOf(c));
  for (const t of p.titles) d = Math.max(d, t.end);
  for (const t of p.graphics ?? []) d = Math.max(d, t.end);
  for (const t of p.captions?.items ?? []) d = Math.max(d, t.end);
  return d;
}

/** 29.97 and friends mean the NTSC rates. */
export function fpsRational(fps: number): [number, number] {
  for (const b of [24, 30, 48, 60, 120]) {
    const n = (b * 1000) / 1001;
    if (Math.abs(fps - n) < 0.006 && Math.abs(fps - b) > 0.001) return [b * 1000, 1001];
  }
  if (Number.isInteger(fps)) return [fps, 1];
  return [Math.round(fps * 1000), 1000];
}
export const exactFps = (fps: number) => { const [n, d] = fpsRational(fps); return n / d; };

export const toFrame = (t: number, fps: number) => Math.round(t * fps + 1e-6);
/** The frame that is on screen at time t. */
export const frameAt = (t: number, fps: number) => Math.floor(t * fps + 1e-3);
export const totalFrames = (p: Project) => Math.max(0, toFrame(projectDuration(p), exactFps(p.fps)));

export function ease(p: number, e: Ease | undefined): number {
  switch (e) {
    case 'in': return p * p * p;
    case 'out': return 1 - (1 - p) ** 3;
    case 'inout': return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
    case 'hold': return p >= 1 ? 1 : 0;
    default: return p;
  }
}

/** Value of an animatable property at local time t. The easing of a key shapes the way to the next key. */
export function valueAt(item: { kf?: Keys }, prop: string, t: number, base: number): number {
  const ks = item.kf?.[prop];
  if (!ks || ks.length === 0) return base;
  if (t <= ks[0].t) return ks[0].v;
  for (let i = 1; i < ks.length; i++) {
    if (t < ks[i].t) {
      const a = ks[i - 1], b = ks[i];
      const d = b.t - a.t;
      return d <= 0 ? b.v : a.v + (b.v - a.v) * ease((t - a.t) / d, a.e ?? 'inout');
    }
  }
  return ks[ks.length - 1].v;
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export function usedMedia(p: Project): Set<string> {
  const s = new Set<string>();
  for (const c of p.clips) s.add(c.mediaId);
  for (const c of p.overlays ?? []) s.add(c.mediaId);
  for (const c of p.audio) s.add(c.mediaId);
  return s;
}
