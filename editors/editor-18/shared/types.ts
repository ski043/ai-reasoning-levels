/** Data model shared by the server, the preview and the exporter. */

export type MediaType = 'video' | 'audio' | 'image';

export interface Media {
  id: string;
  name: string;
  type: MediaType;
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  /** Frame rate of the preview proxy; also the grid used to pick source frames. */
  fps: number | null;
  status: 'processing' | 'ready' | 'error';
  progress: number;
  error: string | null;
  createdAt: number;
  size: number;
}

export interface Keyframe { t: number; v: number }
export type Keyframes = Record<string, Keyframe[]>;

export interface ColorSettings {
  brightness?: number; // -1..1
  contrast?: number; // -1..1
  saturation?: number; // -1..1
  temperature?: number; // -1..1
  tint?: number; // -1..1
  hue?: number; // degrees
  fade?: number; // 0..1 lifted blacks
  vignette?: number; // 0..1
  mono?: number; // 0..1
  sepia?: number; // 0..1
  blur?: number; // 0..1
}

export interface Chroma { color: string; similarity: number; smoothness: number }

export type TransitionType =
  | 'dissolve' | 'fade-black' | 'fade-white' | 'wipe-left' | 'wipe-right' | 'wipe-up'
  | 'slide-left' | 'slide-up' | 'push-left' | 'zoom' | 'circle' | 'blur';

export interface Transition { type: TransitionType; duration: number }

export type MotionType = 'none' | 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right' | 'pan-up' | 'pan-down';
export type AnimType = 'none' | 'fade' | 'slide-up' | 'slide-down' | 'slide-left' | 'slide-right' | 'pop' | 'zoom' | 'typewriter' | 'blur';

export interface Clip {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  // --- extensions ---
  speed?: number;
  muted?: boolean;
  lane?: number; // overlay track number (1..)
  freezeAt?: number; // when set, show this source frame for the whole clip
  transition?: Transition; // into this clip from the clip that ends where it starts
  x?: number; // offset of the centre, part of picture width
  y?: number;
  scale?: number;
  rotation?: number; // degrees
  opacity?: number;
  flipH?: boolean;
  flipV?: boolean;
  fit?: 'contain' | 'cover';
  bgBlur?: boolean;
  crop?: { l: number; t: number; r: number; b: number };
  color?: ColorSettings;
  chroma?: Chroma | null;
  motion?: MotionType;
  motionAmount?: number;
  animIn?: AnimType;
  animOut?: AnimType;
  animDur?: number;
  radius?: number; // corner radius, part of the smaller side
  border?: { width: number; color: string };
  shadow?: boolean;
  blend?: 'normal' | 'screen' | 'multiply' | 'overlay' | 'lighten';
  keyframes?: Keyframes;
  denoise?: boolean;
  enhance?: boolean;
  duck?: boolean;
}

export interface AudioItem {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  speed?: number;
  muted?: boolean;
  lane?: number;
  duck?: boolean;
  denoise?: boolean;
  enhance?: boolean;
  keyframes?: Keyframes;
}

export interface TextStyle {
  font?: string;
  weight?: number;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  uppercase?: boolean;
  lineHeight?: number;
  letterSpacing?: number; // part of size
  strokeColor?: string;
  strokeWidth?: number; // part of size
  shadow?: { color: string; blur: number; x: number; y: number } | null; // parts of size
  bg?: { color: string; opacity: number; pad: number; radius: number } | null;
  opacity?: number;
  rotation?: number;
  maxWidth?: number; // part of picture width
  animIn?: AnimType;
  animOut?: AnimType;
  animDur?: number;
  highlightColor?: string | null; // word-by-word highlight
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
  lane?: number;
  keyframes?: Keyframes;
}

export interface Caption { id: string; start: number; end: number; text: string }
export interface CaptionStyle extends TextStyle { x: number; y: number; size: number; color: string }

export type EffectType = 'blur' | 'pixelate' | 'spotlight' | 'zoom' | 'rect' | 'ellipse' | 'arrow' | 'highlight' | 'progress';

export interface Effect {
  id: string;
  type: EffectType;
  start: number;
  end: number;
  x: number; // centre
  y: number;
  w: number;
  h: number;
  amount?: number;
  color?: string;
  rotation?: number;
  ease?: number; // seconds to ease in and out
}

export interface Marker { id: string; t: number; label?: string }

export interface TrackState { muted?: boolean; hidden?: boolean; locked?: boolean }

export interface ProjectData {
  name: string;
  width: number;
  height: number;
  fps: number;
  clips: Clip[];
  audio: AudioItem[];
  titles: Title[];
  overlays?: Clip[];
  captions?: Caption[];
  captionStyle?: CaptionStyle;
  effects?: Effect[];
  markers?: Marker[];
  tracks?: Record<string, TrackState>;
  background?: string;
  masterVolume?: number;
  /** Set once a person picks the size, so that adding the first clip no longer changes it. */
  sizeChosen?: boolean;
}

export interface Project extends ProjectData { id: string; version: number; createdAt?: number; updatedAt?: number }

export interface ExportJob {
  id: string;
  projectId: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress: number;
  error: string | null;
}
