// The project format. The fields of SPEC.md come first; everything else is optional,
// so a project that only has the base fields behaves exactly as the spec describes.

export type MediaType = 'video' | 'audio' | 'image';

export interface MediaItem {
  id: string;
  name: string;
  type: MediaType;
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  // Extra fields
  size?: number;
  createdAt?: string;
  status?: 'processing' | 'ready' | 'failed';
  progress?: number;
  error?: string | null;
  /** Frame grid of a video as [numerator, denominator]; preview and export share it. */
  fps?: [number, number] | null;
  /** Number of frames on that grid. */
  frames?: number;
  hdr?: boolean;
}

export type Ease = 'linear' | 'ease' | 'ease-in' | 'ease-out' | 'hold';
export interface Keyframe {
  /** Seconds from the start of the item on the timeline. */
  t: number;
  v: number;
  e?: Ease;
}
export type KeyframeProp = 'x' | 'y' | 'scale' | 'rotation' | 'opacity' | 'volume';
export type Keyframes = Partial<Record<KeyframeProp, Keyframe[]>>;

export interface Transform {
  /** Offset of the centre from the middle of the picture, as a part of width / height. */
  x?: number;
  y?: number;
  scale?: number;
  /** Degrees, clockwise. */
  rotation?: number;
  opacity?: number;
  flipH?: boolean;
  flipV?: boolean;
}

export interface Crop {
  left?: number;
  top?: number;
  right?: number;
  bottom?: number;
}

/** All values range from -1 to 1 (blur, grain, sharpen: 0 to 1). */
export interface ColorAdjust {
  exposure?: number;
  contrast?: number;
  highlights?: number;
  shadows?: number;
  saturation?: number;
  vibrance?: number;
  temperature?: number;
  tint?: number;
  hue?: number;
  fade?: number;
  vignette?: number;
  grain?: number;
  sharpen?: number;
  blur?: number;
}

export interface ChromaKey {
  color: string;
  similarity: number;
  smoothness: number;
  spill: number;
}

export type TransitionType =
  | 'dissolve'
  | 'dip-black'
  | 'dip-white'
  | 'flash'
  | 'wipe-left'
  | 'wipe-right'
  | 'wipe-up'
  | 'wipe-down'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'slide-down'
  | 'zoom-in'
  | 'zoom-out'
  | 'circle'
  | 'blur'
  | 'spin'
  | 'glitch';

export interface Transition {
  type: TransitionType;
  duration: number;
}

export type ClipMotion = 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right' | 'pan-up' | 'pan-down';
export type ClipAnimation = 'fade' | 'zoom' | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down' | 'spin' | 'bounce';
export type EffectType = 'shake' | 'glitch' | 'rgb-split' | 'vhs' | 'pixelate' | 'mirror' | 'zoom-pulse';
export type AudioPreset =
  | 'telephone'
  | 'radio'
  | 'echo'
  | 'reverb'
  | 'deep'
  | 'chipmunk'
  | 'robot'
  | 'bass'
  | 'treble'
  | 'megaphone';

export interface AudioFx {
  /** 0..1 noise reduction strength */
  denoise?: number;
  /** Voice enhancement chain (EQ + compression). */
  voice?: boolean;
  preset?: AudioPreset | null;
}

export interface BaseItem {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
}

export interface Clip extends BaseItem {
  speed?: number;
  reversed?: boolean;
  muted?: boolean;
  preservePitch?: boolean;
  fx?: AudioFx;
  transform?: Transform;
  crop?: Crop;
  fit?: 'contain' | 'cover' | 'stretch';
  /** What fills the area a clip does not cover: black (default), a blurred copy, or a colour. */
  backdrop?: string;
  color?: ColorAdjust;
  look?: { id: string; amount: number } | null;
  chromaKey?: ChromaKey | null;
  cornerRadius?: number;
  border?: { width: number; color: string } | null;
  shadow?: number;
  mask?: { shape: 'ellipse' | 'rect'; feather?: number } | null;
  blend?: 'normal' | 'screen' | 'multiply' | 'add' | 'overlay';
  keyframes?: Keyframes;
  /** Transition into this clip from the clip before it. */
  transition?: Transition | null;
  motion?: { type: ClipMotion; amount: number } | null;
  animIn?: ClipAnimation | null;
  animOut?: ClipAnimation | null;
  animDuration?: number;
  effect?: { type: EffectType; amount: number } | null;
}

export interface OverlayClip extends Clip {
  /** 1 is just above the main track; higher numbers are on top. */
  track: number;
}

export interface AudioClip extends BaseItem {
  speed?: number;
  reversed?: boolean;
  muted?: boolean;
  preservePitch?: boolean;
  fx?: AudioFx;
  track?: number;
  /** Lower this item automatically while someone speaks. */
  duck?: number;
  /** 'voice' items count as speech for ducking and captions. */
  role?: 'music' | 'voice' | 'sfx';
  keyframes?: Keyframes;
  pan?: number;
}

export type TextAnimation =
  | 'fade'
  | 'rise'
  | 'drop'
  | 'pop'
  | 'zoom'
  | 'slide-left'
  | 'slide-right'
  | 'blur'
  | 'typewriter'
  | 'words'
  | 'wipe';

export interface TextStyle {
  font?: string;
  weight?: number;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  /** Extra space between letters, in em. */
  letterSpacing?: number;
  lineHeight?: number;
  uppercase?: boolean;
  stroke?: { color: string; width: number } | null;
  shadow?: { color: string; blur: number; x: number; y: number } | null;
  background?: { color: string; opacity: number; padding: number; radius: number; perLine?: boolean } | null;
  /** Widest line, as a part of the picture width. */
  maxWidth?: number;
}

export interface Title extends TextStyle {
  id: string;
  text: string;
  start: number;
  end: number;
  x: number;
  y: number;
  size: number;
  color: string;
  rotation?: number;
  opacity?: number;
  animIn?: TextAnimation | null;
  animOut?: TextAnimation | null;
  animDuration?: number;
  keyframes?: Keyframes;
  track?: number;
}

export type ShapeType = 'rect' | 'ellipse' | 'arrow' | 'line' | 'blur' | 'pixelate' | 'spotlight' | 'progress';

export interface Shape {
  id: string;
  type: ShapeType;
  start: number;
  end: number;
  /** Centre, width and height as parts of the picture. */
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
  color: string;
  filled?: boolean;
  /** Stroke width as a part of the picture height. */
  stroke?: number;
  radius?: number;
  opacity?: number;
  /** Strength of blur / pixelate / spotlight, 0..1. */
  strength?: number;
  ellipse?: boolean;
  animIn?: 'fade' | 'pop' | 'draw' | null;
  animOut?: 'fade' | 'pop' | null;
}

export interface CaptionWord {
  text: string;
  start: number;
  end: number;
}

export interface Caption {
  id: string;
  start: number;
  end: number;
  text: string;
  words?: CaptionWord[];
}

export interface CaptionStyle extends TextStyle {
  size: number;
  color: string;
  /** Vertical centre as a part of the picture height. */
  y: number;
  highlight?: string;
  /** block: whole line; karaoke: spoken word highlighted; word: one word at a time. */
  mode?: 'block' | 'karaoke' | 'word';
}

export interface Captions {
  style: CaptionStyle;
  items: Caption[];
  hidden?: boolean;
}

export interface Marker {
  id: string;
  t: number;
  label: string;
  color?: string;
}

export interface TrackState {
  muted?: boolean;
  hidden?: boolean;
  locked?: boolean;
  solo?: boolean;
  volume?: number;
}

export interface Project {
  id: string;
  version: number;
  name: string;
  width: number;
  height: number;
  fps: number;
  clips: Clip[];
  audio: AudioClip[];
  titles: Title[];
  overlays?: OverlayClip[];
  shapes?: Shape[];
  captions?: Captions | null;
  markers?: Marker[];
  /** Keys: "main", "overlay1", "audio1", "titles", "shapes", "captions". */
  tracks?: Record<string, TrackState>;
  background?: string;
  masterVolume?: number;
  createdAt?: string;
  updatedAt?: string;
}

export const AUDIO_RATE = 48000;
export const EPS = 1e-6;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function speedOf(c: { speed?: number }): number {
  const s = c.speed ?? 1;
  return Number.isFinite(s) && s > 0 ? clamp(s, 0.1, 16) : 1;
}

/** Length of a clip or audio item on the timeline. */
export function durationOf(c: { in: number; out: number; speed?: number }): number {
  return Math.max(0, (c.out - c.in) / speedOf(c));
}

export function endOf(c: { start: number; in: number; out: number; speed?: number }): number {
  return c.start + durationOf(c);
}

/** Position in the source file that plays at timeline time t. */
export function sourceTimeAt(c: { start: number; in: number; out: number; speed?: number; reversed?: boolean }, t: number): number {
  const dt = (t - c.start) * speedOf(c);
  return c.reversed ? c.out - dt : c.in + dt;
}

export function projectDuration(p: Project): number {
  let end = 0;
  for (const c of p.clips) end = Math.max(end, endOf(c));
  for (const c of p.overlays ?? []) end = Math.max(end, endOf(c));
  for (const a of p.audio) end = Math.max(end, endOf(a));
  for (const t of p.titles) end = Math.max(end, t.end);
  for (const s of p.shapes ?? []) end = Math.max(end, s.end);
  if (p.captions && !p.captions.hidden) for (const c of p.captions.items) end = Math.max(end, c.end);
  return end;
}

/** Number of frames in the exported video. */
export function frameCount(p: Project): number {
  return Math.max(0, Math.ceil(projectDuration(p) * p.fps - 1e-4));
}

/** Linear fade factor, 0 (silent / black) to 1. */
export function fadeFactor(t: number, start: number, end: number, fadeIn: number, fadeOut: number): number {
  let f = 1;
  if (fadeIn > 0 && t < start + fadeIn) f *= clamp((t - start) / fadeIn, 0, 1);
  if (fadeOut > 0 && t > end - fadeOut) f *= clamp((end - t) / fadeOut, 0, 1);
  return f;
}

export function easeValue(e: Ease | undefined, p: number): number {
  switch (e) {
    case 'hold':
      return 0;
    case 'ease':
      return p * p * (3 - 2 * p);
    case 'ease-in':
      return p * p;
    case 'ease-out':
      return 1 - (1 - p) * (1 - p);
    default:
      return p;
  }
}

/** Value of an animated property at time t (seconds from the item start), or the fallback. */
export function keyframeValue(frames: Keyframe[] | undefined, t: number, fallback: number): number {
  if (!frames || frames.length === 0) return fallback;
  if (t <= frames[0]!.t) return frames[0]!.v;
  for (let i = 1; i < frames.length; i++) {
    const b = frames[i]!;
    if (t <= b.t) {
      const a = frames[i - 1]!;
      const p = b.t - a.t <= 0 ? 1 : (t - a.t) / (b.t - a.t);
      if (p >= 1) return b.v;
      return a.v + (b.v - a.v) * easeValue(a.e ?? 'ease', p);
    }
  }
  return frames[frames.length - 1]!.v;
}

export function trackState(p: Project, key: string): TrackState {
  return p.tracks?.[key] ?? {};
}

export function overlayTrackKey(track: number): string {
  return `overlay${track}`;
}
export function audioTrackKey(track: number | undefined): string {
  return `audio${track ?? 1}`;
}

/** True if nothing on this track may be heard because another track is soloed. */
export function anySolo(p: Project): boolean {
  return Object.values(p.tracks ?? {}).some((t) => t.solo);
}

export function emptyProject(name = 'Untitled video', width = 1920, height = 1080, fps = 30): Omit<Project, 'id' | 'version'> {
  return { name, width, height, fps, clips: [], audio: [], titles: [] };
}
