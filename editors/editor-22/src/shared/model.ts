// The data model shared by the browser editor and the server renderer.
// The fields listed in SPEC.md come first in each type; everything after the
// "extensions" comment is optional and defaults to "off".

export type MediaType = 'video' | 'audio' | 'image';

/** Which derived files of a media item are ready. */
export interface MediaArtifacts {
  work?: boolean;
  poster?: boolean;
  audio?: boolean;
  peaks?: boolean;
  proxy?: boolean;
  thumbs?: boolean;
}

export interface MediaItem {
  id: string;
  name: string;
  type: MediaType;
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  // extensions
  createdAt?: string;
  size?: number;
  /** Constant frame rate used to index source frames (video only). */
  fps?: number | null;
  status?: 'processing' | 'ready' | 'error';
  progress?: number;
  error?: string | null;
  /** Integrated loudness in LUFS, used by "match loudness". */
  loudness?: number | null;
  hasAlpha?: boolean;
  ready?: MediaArtifacts;
}

export type Easing = 'linear' | 'in' | 'out' | 'inout' | 'hold';
export interface Keyframe {
  /** Seconds after the start of the item on the timeline. */
  t: number;
  v: number;
  e?: Easing;
}
export type AnimatableProp = 'x' | 'y' | 'scale' | 'rotation' | 'opacity' | 'volume';
export type Keyframes = Partial<Record<AnimatableProp, Keyframe[]>>;

export interface Transform {
  /** Offset of the centre, as a part of the frame width / height. */
  x: number;
  y: number;
  /** 1 = the size given by `fit`. */
  scale: number;
  /** Degrees, clockwise. */
  rotation: number;
  flipH?: boolean;
  flipV?: boolean;
}

export interface Crop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ColorAdjust {
  exposure?: number; // -1..1
  contrast?: number; // -1..1
  saturation?: number; // -1..1
  temperature?: number; // -1..1
  tint?: number; // -1..1
  highlights?: number; // -1..1
  shadows?: number; // -1..1
  hue?: number; // degrees
  vignette?: number; // 0..1
  blur?: number; // 0..1
  sharpen?: number; // 0..1
}

export interface Look {
  id: string;
  amount: number; // 0..1
}

export interface Chroma {
  color: string;
  similarity: number; // 0..1
  smoothness: number; // 0..1
  spill: number; // 0..1
}

export type BlendMode =
  | 'normal'
  | 'screen'
  | 'multiply'
  | 'overlay'
  | 'add'
  | 'lighten'
  | 'darken'
  | 'soft-light'
  | 'difference';

export type TransitionType =
  | 'crossfade'
  | 'dip-black'
  | 'dip-white'
  | 'flash'
  | 'blur'
  | 'zoom-in'
  | 'zoom-out'
  | 'wipe-left'
  | 'wipe-right'
  | 'wipe-up'
  | 'wipe-down'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'push-left'
  | 'push-up'
  | 'circle'
  | 'spin';

export interface Transition {
  type: TransitionType;
  duration: number;
}

export type AnimType =
  | 'none'
  | 'fade'
  | 'slide-up'
  | 'slide-down'
  | 'slide-left'
  | 'slide-right'
  | 'pop'
  | 'zoom'
  | 'blur'
  | 'wipe'
  | 'typewriter'
  | 'bounce';

export interface Anim {
  type: AnimType;
  duration: number;
}

export interface Clip {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  // extensions
  name?: string;
  speed?: number;
  reversed?: boolean;
  preservePitch?: boolean;
  muted?: boolean;
  pan?: number; // -1..1
  normalize?: boolean;
  denoise?: boolean;
  voice?: boolean;
  fit?: 'contain' | 'cover';
  transform?: Transform;
  crop?: Crop;
  opacity?: number;
  radius?: number; // 0..0.5 of the shorter side
  border?: { color: string; width: number }; // width as a part of frame height
  shadow?: number; // 0..1
  blend?: BlendMode;
  backdrop?: 'black' | 'blur';
  color?: ColorAdjust;
  look?: Look;
  chroma?: Chroma;
  /** Transition from the previous clip on the main track into this one. */
  transition?: Transition;
  animIn?: Anim;
  animOut?: Anim;
  keyframes?: Keyframes;
  /** Upper video track, 1 = just above the main track. Only for `overlays`. */
  track?: number;
  tag?: string;
}

export interface AudioClip {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  // extensions
  name?: string;
  speed?: number;
  reversed?: boolean;
  preservePitch?: boolean;
  muted?: boolean;
  pan?: number;
  normalize?: boolean;
  denoise?: boolean;
  voice?: boolean;
  /** Lower this sound automatically while other sounds speak. */
  duck?: boolean;
  keyframes?: Keyframes;
  track?: number; // audio lane, 0-based
  tag?: string;
}

export interface TextStroke {
  color: string;
  width: number; // em
}
export interface TextShadow {
  color: string;
  blur: number; // em
  x: number; // em
  y: number; // em
}
export interface TextBox {
  color: string;
  padding: number; // em
  radius: number; // em
  perLine?: boolean;
}

export interface CaptionWord {
  /** Seconds after the start of the title. */
  t: number;
  d: number;
  text: string;
}

export interface Highlight {
  color: string;
  style: 'color' | 'box' | 'grow' | 'reveal';
}

export type ShapeType = 'rect' | 'ellipse' | 'arrow' | 'line' | 'star' | 'progress';

export interface Shape {
  type: ShapeType;
  width: number; // part of frame width
  height: number; // part of frame height
  fill: string | null;
  stroke: string | null;
  strokeWidth: number; // part of frame height
  radius?: number; // 0..0.5
}

export interface Title {
  id: string;
  text: string;
  start: number;
  end: number;
  x: number;
  y: number;
  size: number;
  color: string;
  // extensions
  track?: number;
  font?: string;
  weight?: number;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  letterSpacing?: number; // em
  lineHeight?: number;
  uppercase?: boolean;
  /** Wrap lines longer than this part of the frame width. */
  maxWidth?: number;
  color2?: string; // vertical gradient towards this color
  stroke?: TextStroke | null;
  shadow?: TextShadow | null;
  box?: TextBox | null;
  opacity?: number;
  rotation?: number;
  fadeIn?: number;
  fadeOut?: number;
  animIn?: Anim;
  animOut?: Anim;
  caption?: boolean;
  words?: CaptionWord[];
  highlight?: Highlight | null;
  shape?: Shape;
  keyframes?: Keyframes;
}

export interface Marker {
  id: string;
  time: number;
  label: string;
  color?: string;
}

export interface TrackState {
  muted?: boolean;
  hidden?: boolean;
  locked?: boolean;
}

export type ExportQuality = 'draft' | 'standard' | 'high' | 'max';

export interface ProjectData {
  name: string;
  width: number;
  height: number;
  fps: number;
  /** Someone picked the frame on purpose; otherwise the first video decides it. */
  formatChosen?: boolean;
  clips: Clip[];
  audio: AudioClip[];
  titles: Title[];
  // extensions
  overlays?: Clip[];
  markers?: Marker[];
  background?: string;
  /** Keys: "main", "v<n>" (overlay tracks), "a<n>" (audio lanes), "t<n>" (title lanes). */
  tracks?: Record<string, TrackState>;
  master?: { volume?: number };
  /** How strongly ducked sounds are lowered, 0..1. */
  duckAmount?: number;
  exportSettings?: { quality?: ExportQuality };
}

export interface Project extends ProjectData {
  id: string;
  version: number;
}

export type ExportStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface ExportInfo {
  id: string;
  projectId: string;
  status: ExportStatus;
  progress: number;
  error: string | null;
  // extensions
  createdAt?: string;
  finishedAt?: string | null;
  size?: number | null;
  name?: string;
  quality?: ExportQuality;
}

export type AnyItem = Clip | AudioClip | Title;
