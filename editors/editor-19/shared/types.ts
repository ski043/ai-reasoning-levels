// The project model. The fields from SPEC.md are required; everything else is
// optional, so a project that only has the base fields renders exactly as specified.

export type MediaType = 'video' | 'audio' | 'image';

export interface MediaInfo {
  id: string;
  name: string;
  type: MediaType;
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  /** Frame rate of the constant-frame-rate preview copy. */
  fps?: number | null;
  status?: 'processing' | 'ready' | 'failed';
  progress?: number;
  size?: number;
  createdAt?: number;
}

export interface Keyframe {
  /** Seconds from the start of the item. */
  t: number;
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
}

export interface Color {
  exposure?: number;
  contrast?: number;
  saturation?: number;
  temperature?: number;
  tint?: number;
  highlights?: number;
  shadows?: number;
  fade?: number;
  vignette?: number;
}

export interface Chroma {
  color: string;
  tolerance: number;
  softness: number;
}

export interface Visual {
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  fit?: 'contain' | 'cover';
  crop?: { l: number; t: number; r: number; b: number };
  flipH?: boolean;
  flipV?: boolean;
  look?: string;
  lookAmount?: number;
  color?: Color;
  blur?: number;
  chroma?: Chroma | null;
  keyframes?: Keyframe[];
}

export interface Item {
  id: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  speed?: number;
  muted?: boolean;
  pan?: number;
}

export type TransitionType =
  | 'crossfade' | 'dipblack' | 'dipwhite' | 'slideleft' | 'slideright' | 'slideup' | 'slidedown'
  | 'wipeleft' | 'wiperight' | 'circle' | 'zoom' | 'blur' | 'spin';

export interface Clip extends Item, Visual {
  mediaId: string;
  /** Transition into this clip from the one before it. */
  transition?: { type: TransitionType; duration: number } | null;
  background?: 'black' | 'blur' | string;
}

export interface AudioItem extends Item {
  mediaId: string;
  track?: number;
  /** 0..1: how much this sound is turned down while clips have speech. */
  duck?: number;
}

export type OverlayKind = 'media' | 'rect' | 'ellipse' | 'arrow' | 'blur' | 'pixelate';

export interface Overlay extends Item, Visual {
  kind?: OverlayKind;
  mediaId?: string;
  track?: number;
  /** Size of shapes and effect regions as a part of the picture. */
  w?: number;
  h?: number;
  fill?: string;
  amount?: number;
  radius?: number;
  borderWidth?: number;
  borderColor?: string;
  shadow?: number;
  blend?: 'normal' | 'screen' | 'multiply' | 'overlay' | 'lighten' | 'add';
}

export type TextAnim = 'none' | 'fade' | 'pop' | 'rise' | 'slide' | 'typewriter' | 'words' | 'zoom' | 'blur';

export interface TextStyle {
  font?: string;
  italic?: boolean;
  uppercase?: boolean;
  align?: 'left' | 'center' | 'right';
  strokeColor?: string;
  strokeWidth?: number;
  shadow?: number;
  bg?: string | null;
  bgOpacity?: number;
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
  animIn?: TextAnim;
  animOut?: TextAnim;
  animDuration?: number;
}

export interface Caption {
  id: string;
  start: number;
  end: number;
  text: string;
  words?: { s: number; e: number; t: string }[];
}

export interface CaptionStyle extends TextStyle {
  size?: number;
  color?: string;
  highlight?: string;
  y?: number;
  mode?: 'line' | 'highlight' | 'word';
}

export interface Marker {
  id: string;
  t: number;
  label: string;
  color?: string;
}

export interface ProjectData {
  name: string;
  width: number;
  height: number;
  fps: number;
  clips: Clip[];
  audio: AudioItem[];
  titles: Title[];
  overlays?: Overlay[];
  captions?: Caption[];
  captionStyle?: CaptionStyle;
  markers?: Marker[];
  background?: string;
  masterVolume?: number;
}

export interface Project extends ProjectData {
  id: string;
  version: number;
  updatedAt?: number;
}

export interface ExportJob {
  id: string;
  projectId: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress: number;
  error: string | null;
  name?: string;
  createdAt?: number;
  size?: number;
}

export type MediaLookup = (id: string) => MediaInfo | undefined;
